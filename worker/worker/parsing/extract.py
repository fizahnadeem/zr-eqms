"""Raw text per page from PDF, DOCX, XLSX and images. Scanned pages are OCR'd (Arabic and English).

Limits keep one hostile or oversized file from exhausting the worker: page counts, OCR page counts,
rendered pixel counts and zip expansion (sniff.py) are all bounded.
"""

import io
import math
from dataclasses import dataclass

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from PIL import Image, ImageSequence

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


@dataclass(frozen=True)
class Page:
    number: int | None  # 1-based page (PDF, image frame) or sheet; None when the format has no pages (DOCX)
    text: str
    ocr: bool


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
        ocr_pages = 0
        for index in range(len(pdf)):
            page = pdf[index]
            try:
                textpage = page.get_textpage()
                text = textpage.get_text_bounded()
                textpage.close()
                if len(text.strip()) >= MIN_TEXT_LAYER_CHARS:
                    pages.append(Page(index + 1, text, ocr=False))
                    continue
                ocr_pages += 1
                if ocr_pages > MAX_OCR_PAGES:
                    raise ParseError("too_many_scanned_pages")
                pages.append(Page(index + 1, ocr.ocr_image(_scan_image(page)), ocr=True))
            finally:
                page.close()
        return pages
    finally:
        pdf.close()


def _scan_image(page: pdfium.PdfPage) -> Image.Image:
    """The page as an image for OCR. A scanner's PDF holds one full-page image: OCR it at its own resolution,
    because resampling a 200 dpi scan to 300 dpi measurably hurts Arabic recognition. Anything else is rendered."""
    width, height = page.get_size()
    for obj in page.get_objects(filter=(pdfium_c.FPDF_PAGEOBJ_IMAGE,), max_depth=1):
        left, bottom, right, top = obj.get_bounds()
        px_width, px_height = obj.get_px_size()
        covers_page = (right - left) * (top - bottom) >= 0.6 * width * height
        if covers_page and 0 < px_width * px_height <= MAX_RENDER_PIXELS:
            bitmap = obj.get_bitmap(render=False)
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
                cells = [cell.text.strip() for cell in row.cells]
                lines.append(" | ".join(cell for cell in cells if cell))
        else:
            lines.append(block.text)
    return [Page(None, "\n".join(lines), ocr=False)]


def _xlsx(data: bytes) -> list[Page]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        pages: list[Page] = []
        rows_read = 0
        for index, sheet in enumerate(workbook.worksheets):
            lines = [f"{sheet.title}"]
            for row in sheet.iter_rows(values_only=True):
                rows_read += 1
                if rows_read > MAX_SHEET_ROWS:
                    raise ParseError("too_many_rows")
                cells = [str(value).strip() for value in row if value is not None and str(value).strip()]
                if cells:
                    lines.append(" | ".join(cells))
            pages.append(Page(index + 1, "\n".join(lines), ocr=False))
        return pages
    finally:
        workbook.close()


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
