"""Raw text per page from PDF, DOCX, XLSX and images. Scanned pages are OCR'd (Arabic and English).

Limits keep one hostile or oversized file from exhausting the worker: page counts, OCR page counts,
rendered pixel counts and zip expansion (sniff.py) are all bounded.

Text a person reading the file cannot see never reaches storage or a model (AI review M1, rule 3.5): PDF text in
the invisible render mode (except the OCR layer a scanner puts over its own page image), white or fully
transparent text and text under 1 pt; DOCX runs and paragraphs marked hidden, directly or by their style; XLSX
sheets that are hidden and rows or columns that are hidden. Hidden text is the classic carrier for instructions
aimed at a model, and a quote taken from it would point the reviewer at words they cannot find on the page.

A scanned page with a short typed line on it (a stamp, a header, a page label) is OCR'd as well (AI review M5):
the typed line alone used to make the page count as text, and the scanned body was never read.
"""

import ctypes
import io
import math
import zipfile
from dataclasses import dataclass
from typing import Any, NamedTuple
from xml.etree import ElementTree

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from PIL import Image, ImageSequence, ImageStat

from worker.parsing import ocr
from worker.parsing.errors import ParseError
from worker.parsing.sniff import FileKind, detect

MAX_PAGES = 300
MAX_OCR_PAGES = 60
MAX_SHEET_ROWS = 20_000
# A PDF page with fewer characters than this in its text layer is treated as a scan and OCR'd.
MIN_TEXT_LAYER_CHARS = 25
MAX_RENDER_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = 60_000_000
# A page whose images cover this share of it is a scan.
SCAN_COVERAGE = 0.6
# A scan whose visible text layer is shorter than this (a stamp, a header) is OCR'd as well, best effort: such
# pages never count against MAX_OCR_PAGES, and after MAX_TYPED_ON_SCAN_OCR of them the text layer alone is kept.
# A slide deck with a picture behind every title looks the same, so it must never fail on the scan limit.
MAX_TYPED_ON_SCAN_CHARS = 200
MAX_TYPED_ON_SCAN_OCR = 20
# One image over this share of the page under nothing but small type (a Bates number, a stamp, "page x of N") is
# a scan: it is OCR'd and counts against MAX_OCR_PAGES. Slide titles are larger than STAMP_MAX_FONT_SIZE points.
STAMP_SCAN_COVERAGE = 0.9
STAMP_MAX_FONT_SIZE = 12.0
# Text smaller than this (points) or this close to white is taken as hidden.
MIN_VISIBLE_FONT_SIZE = 1.0
NEAR_WHITE = 250
# White text counts as hidden only when the page behind it is near-white too (white on navy is a header).
NEAR_WHITE_BACKGROUND = 235


@dataclass(frozen=True)
class Page:
    number: int | None  # 1-based page (PDF, image frame) or sheet; None when the format has no pages (DOCX)
    text: str
    ocr: bool
    # A typed-on-picture page left with its text layer alone because the best-effort OCR budget was spent: the
    # picture may hold text nobody read. Summed into document_versions.ocr_skipped_pages.
    ocr_skipped: bool = False


class _Images(NamedTuple):
    coverage: float  # summed share of the page under images
    covering: Any | None  # the single image covering most of the page, if any
    covering_share: float  # its share of the page
    boxes: list[tuple[float, float, float, float]]  # every image's bounds (left, bottom, right, top)


class _Layer(NamedTuple):
    text: str
    ocr_layer: bool  # an invisible OCR layer over the images was kept
    max_font: float  # largest visible font size on the page, in points


def extract_pages(data: bytes) -> tuple[FileKind, list[Page]]:
    kind = detect(data)
    if kind is None:
        raise ParseError("unsupported_file")
    try:
        if kind == "pdf":
            return kind, _pdf(data)
        if kind == "docx":
            return kind, _docx(data)
        if kind == "xlsx":
            return kind, _xlsx(data)
        return kind, _image(data)
    except ParseError:
        raise
    except Image.DecompressionBombError:
        raise ParseError("file_too_complex") from None
    except Exception:
        # Corrupt, encrypted or malformed files. The exception may quote content, so only a code survives.
        raise ParseError("file_unreadable") from None


def _pdf(data: bytes) -> list[Page]:
    pdf = pdfium.PdfDocument(data)
    try:
        if len(pdf) > MAX_PAGES:
            raise ParseError("too_many_pages")
        pages: list[Page] = []
        ocr_pages = typed_ocr = 0
        for index in range(len(pdf)):
            page = pdf[index]
            try:
                images = _image_coverage(page)
                scan = images.coverage >= SCAN_COVERAGE
                layer = _visible_text(page, scan=scan, image_boxes=images.boxes)
                visible = layer.text.strip()
                typed_on_picture = scan and not layer.ocr_layer and len(visible) < MAX_TYPED_ON_SCAN_CHARS
                stamped_scan = (
                    typed_on_picture
                    and images.covering_share >= STAMP_SCAN_COVERAGE
                    and layer.max_font <= STAMP_MAX_FONT_SIZE
                )
                if len(visible) < MIN_TEXT_LAYER_CHARS or stamped_scan:
                    # A scan (bare, or with a stamp or Bates number typed on it), or a page with (almost) no
                    # text: OCR it, within the scanned-page limit.
                    ocr_pages += 1
                    if ocr_pages > MAX_OCR_PAGES:
                        raise ParseError("too_many_scanned_pages")
                    scanned = ocr.ocr_image(_scan_image(page, images.covering))
                    pages.append(Page(index + 1, f"{visible}\n{scanned}" if visible else scanned, ocr=True))
                elif typed_on_picture and typed_ocr < MAX_TYPED_ON_SCAN_OCR:
                    # A short typed line over a picture, such as a slide title. Best effort.
                    typed_ocr += 1
                    scanned = ocr.ocr_image(_scan_image(page, images.covering))
                    pages.append(Page(index + 1, f"{visible}\n{scanned}", ocr=True))
                else:
                    pages.append(Page(index + 1, layer.text, ocr=False, ocr_skipped=typed_on_picture))
            finally:
                page.close()
        return pages
    finally:
        pdf.close()


def _image_coverage(page: pdfium.PdfPage) -> _Images:
    """The share of the page covered by images (summed, so a scan stored in tiles or MRC layers counts), the
    single image covering most of the page when there is one (OCR'd at its own resolution), and every image's
    bounds."""
    width, height = page.get_size()
    area = max(width * height, 1.0)
    covered, covering, share = 0.0, None, 0.0
    boxes: list[tuple[float, float, float, float]] = []
    for obj in page.get_objects(filter=(pdfium_c.FPDF_PAGEOBJ_IMAGE,), max_depth=2):
        left, bottom, right, top = obj.get_bounds()
        boxes.append((left, bottom, right, top))
        part = max(0.0, min(right, width) - max(left, 0.0)) * max(0.0, min(top, height) - max(bottom, 0.0))
        covered += part
        if covering is None and part >= SCAN_COVERAGE * area:
            covering, share = obj, part / area
    return _Images(min(covered / area, 1.0), covering, share, boxes)


def _over_images(obj: Any, boxes: list[tuple[float, float, float, float]]) -> bool:
    """Whether a text object's centre lies on one of the page's images."""
    left, bottom, right, top = obj.get_bounds()
    x, y = (left + right) / 2, (bottom + top) / 2
    return any(b_left <= x <= b_right and b_bottom <= y <= b_top for b_left, b_bottom, b_right, b_top in boxes)


def _address(handle: Any) -> int:
    return int(ctypes.cast(handle, ctypes.c_void_p).value or 0)


def _hidden_text_objects(
    page: pdfium.PdfPage, *, scan: bool, image_boxes: list[tuple[float, float, float, float]]
) -> tuple[set[int], bool, float]:
    """Addresses of text objects a reader cannot see; whether the page carries an invisible OCR layer over a
    scan (kept where it lies on the images: it is the text of the picture the reader does see; invisible text
    anywhere else is hidden); and the largest font size, in points, among the visible objects."""
    hidden: set[int] = set()
    white: list[Any] = []
    fonts: dict[int, float] = {}
    ocr_layer = False
    r, g, b, a = (ctypes.c_uint() for _ in range(4))
    size = ctypes.c_float()
    for obj in page.get_objects(filter=(pdfium_c.FPDF_PAGEOBJ_TEXT,)):
        raw = obj.raw
        if pdfium_c.FPDFTextObj_GetTextRenderMode(raw) == pdfium_c.FPDF_TEXTRENDERMODE_INVISIBLE:
            if scan and _over_images(obj, image_boxes):
                ocr_layer = True
            else:
                hidden.add(_address(raw))
            continue
        if pdfium_c.FPDFPageObj_GetFillColor(raw, r, g, b, a):
            if a.value == 0:
                hidden.add(_address(raw))
                continue
            if min(r.value, g.value, b.value) >= NEAR_WHITE:
                white.append(obj)
                continue
        # Under 1 pt on the page: the font size times the object's matrix, or the glyph box itself (which also
        # carries any "cm" scaling around the text).
        matrix = obj.get_matrix()
        scale = math.sqrt(abs(matrix.a * matrix.d - matrix.b * matrix.c)) or 1.0
        _, bottom, _, top = obj.get_bounds()
        font = size.value * scale if pdfium_c.FPDFTextObj_GetFontSize(raw, size) else top - bottom
        if font < MIN_VISIBLE_FONT_SIZE or 0 < top - bottom < MIN_VISIBLE_FONT_SIZE:
            hidden.add(_address(raw))
        else:
            fonts[_address(raw)] = font
    if white:
        hidden.update(_address(obj.raw) for obj in _on_white(page, white))
    return hidden, ocr_layer, max((font for key, font in fonts.items() if key not in hidden), default=0.0)


def _on_white(page: pdfium.PdfPage, objects: list[Any]) -> list[Any]:
    """The white text objects drawn on a near-white part of the page (hidden); white text on a dark cell or a
    photo is a header or a cover title and stays. The page is rendered once, at 1 pixel per point at most and
    within MAX_RENDER_PIXELS (a huge page box would otherwise allocate gigabytes)."""
    width, height = page.get_size()
    scale = min(1.0, math.sqrt(MAX_RENDER_PIXELS / max(width * height, 1.0)))
    bitmap = page.render(scale=scale, grayscale=True)
    try:
        image = bitmap.to_pil().convert("L")
    finally:
        bitmap.close()
    hidden = []
    for obj in objects:
        left, bottom, right, top = obj.get_bounds()
        box = (
            max(int(left * scale), 0),
            max(int((height - top) * scale), 0),
            min(math.ceil(right * scale), image.width),
            min(math.ceil((height - bottom) * scale), image.height),
        )
        if box[2] <= box[0] or box[3] <= box[1]:
            hidden.append(obj)
            continue
        if ImageStat.Stat(image.crop(box)).mean[0] >= NEAR_WHITE_BACKGROUND:
            hidden.append(obj)
    return hidden


def _decode(codes: list[int]) -> str:
    """pdfium's per-character code points to text. Characters outside the basic plane come either whole or as a
    surrogate pair; both are kept (review round 2: they used to be cut to 16 bits)."""
    text = "".join(chr(code) for code in codes if 0 <= code <= 0x10FFFF)
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", errors="replace")


def _visible_text(page: pdfium.PdfPage, *, scan: bool, image_boxes: list[tuple[float, float, float, float]]) -> _Layer:
    """The page's text layer without hidden text, whether it holds an OCR layer over a scan, and its largest
    visible font size."""
    hidden, ocr_layer, max_font = _hidden_text_objects(page, scan=scan, image_boxes=image_boxes)
    textpage = page.get_textpage()
    try:
        if not hidden:
            return _Layer(textpage.get_text_bounded(), ocr_layer, max_font)
        codes: list[int] = []
        for index in range(pdfium_c.FPDFText_CountChars(textpage.raw)):
            owner = pdfium_c.FPDFText_GetTextObject(textpage.raw, index)
            if owner and _address(owner) in hidden:
                continue
            codes.append(int(pdfium_c.FPDFText_GetUnicode(textpage.raw, index)))
        return _Layer(_decode(codes), ocr_layer, max_font)
    finally:
        textpage.close()


def _scan_image(page: pdfium.PdfPage, covering: Any | None = None) -> Image.Image:
    """The page as an image for OCR. A scanner's PDF holds one full-page image: OCR it at its own resolution,
    because resampling a 200 dpi scan to 300 dpi measurably hurts Arabic recognition. Anything else is rendered."""
    width, height = page.get_size()
    if covering is not None:
        px_width, px_height = covering.get_px_size()
        if 0 < px_width * px_height <= MAX_RENDER_PIXELS:
            bitmap = covering.get_bitmap(render=False)
            # The bitmap belongs to the page object and is freed with it: closing it here would be unsafe.
            image: Image.Image = bitmap.to_pil().convert("L")
            return image
    scale = min(ocr.DPI / 72, math.sqrt(MAX_RENDER_PIXELS / max(width * height, 1.0)))
    bitmap = page.render(scale=scale, grayscale=True)
    rendered: Image.Image = bitmap.to_pil()
    bitmap.close()
    return rendered


def _docx(data: bytes) -> list[Page]:
    from docx import Document  # imported lazily: python-docx pulls in lxml
    from docx.table import Table

    document = Document(io.BytesIO(data))
    lines: list[str] = []
    for block in document.iter_inner_content():
        if isinstance(block, Table):
            for row in block.rows:
                cells = ["\n".join(_paragraph_text(p) for p in cell.paragraphs).strip() for cell in row.cells]
                lines.append(" | ".join(cell for cell in cells if cell))
        else:
            lines.append(_paragraph_text(block))
    return [Page(None, "\n".join(lines), ocr=False)]


def _style_hidden(style: Any) -> bool | None:
    """The first explicit hidden setting along a style's chain (w:vanish, or w:vanish w:val="0"), or None."""
    while style is not None:
        if style.font.hidden is not None:
            return bool(style.font.hidden)
        style = style.base_style
    return None


def _paragraph_text(paragraph: Any) -> str:
    """The paragraph's visible text: runs marked hidden (w:vanish), directly or through their character or
    paragraph style, are left out. The most specific setting wins, so a run with w:vanish w:val="0" shows even in
    a hidden paragraph style. Hyperlink text is kept."""
    paragraph_hidden = _style_hidden(paragraph.style)
    parts: list[str] = []
    for item in paragraph.iter_inner_content():
        for run in getattr(item, "runs", None) or [item]:
            hidden = run.font.hidden
            if hidden is None:
                hidden = _style_hidden(run.style)
            if hidden is None:
                hidden = paragraph_hidden
            if not hidden:
                parts.append(run.text)
    return "".join(parts)


def _xlsx(data: bytes) -> list[Page]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        pages: list[Page] = []
        rows_read = 0
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for index, sheet in enumerate(workbook.worksheets):
                if sheet.sheet_state != "visible":
                    continue  # hidden and very hidden sheets
                hidden_rows, hidden_columns = _hidden_rows_columns(archive, getattr(sheet, "_worksheet_path", ""))
                lines = [f"{sheet.title}"]
                for row in sheet.iter_rows():
                    rows_read += 1
                    if rows_read > MAX_SHEET_ROWS:
                        raise ParseError("too_many_rows")
                    if next((cell.row for cell in row if getattr(cell, "row", None)), None) in hidden_rows:
                        continue
                    cells = [
                        str(cell.value).strip()
                        for cell in row
                        if cell.value is not None
                        and str(cell.value).strip()
                        and getattr(cell, "column", None) not in hidden_columns
                    ]
                    if cells:
                        lines.append(" | ".join(cells))
                pages.append(Page(index + 1, "\n".join(lines), ocr=False))
        return pages
    finally:
        workbook.close()


_SHEET_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _hidden_rows_columns(archive: zipfile.ZipFile, path: str) -> tuple[set[int], set[int]]:
    """Row numbers and column numbers marked hidden in one worksheet's XML (read-only mode does not expose them).
    The archive was size-checked before parsing (sniff.py)."""
    rows: set[int] = set()
    columns: set[int] = set()
    if not path:
        return rows, columns
    try:
        with archive.open(path.lstrip("/")) as stream:
            for _, element in ElementTree.iterparse(stream, events=("end",)):  # noqa: S314 - size-checked archive
                if element.tag == f"{_SHEET_NS}col" and element.get("hidden") in ("1", "true"):
                    columns.update(range(int(element.get("min", "0")), int(element.get("max", "0")) + 1))
                elif element.tag == f"{_SHEET_NS}row":
                    if element.get("hidden") in ("1", "true"):
                        rows.add(int(element.get("r", "0")))
                    element.clear()  # rows hold the cells: keep memory flat
    except KeyError:
        pass
    return rows, columns


def _image(data: bytes) -> list[Page]:
    with Image.open(io.BytesIO(data)) as image:
        pages: list[Page] = []
        for index, frame in enumerate(ImageSequence.Iterator(image)):
            if index >= MAX_OCR_PAGES:
                raise ParseError("too_many_scanned_pages")
            pages.append(Page(index + 1, ocr.ocr_image(_for_ocr(frame)), ocr=True))
        return pages


def _for_ocr(frame: Image.Image) -> Image.Image:
    """Very small images (thumbnails, cropped photos) read better at twice the size. Real scans are left alone."""
    gray = frame.convert("L")
    if max(gray.size) < 1000 and gray.width * gray.height * 4 <= MAX_RENDER_PIXELS:
        return gray.resize((gray.width * 2, gray.height * 2), Image.Resampling.LANCZOS)
    return gray
