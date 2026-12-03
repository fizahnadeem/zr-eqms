"""Synthetic evidence files in English and Arabic (rule 3.2.1: no real data).

Used by the parsing tests, and to refresh the committed demo files in samples/evidence/:
    docker run --rm -v "<repo>/samples/evidence:/out" eqms-worker-dev python -m tests.make_samples /out
Needs the dev image (Amiri and DejaVu fonts, fribidi, fpdf2 with HarfBuzz shaping).
"""

import glob
import io
import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

UNIVERSITY_EN = "Al Noor University (sample)"
UNIVERSITY_AR = "جامعة النور (عينة)"

EN_POLICY = [
    f"{UNIVERSITY_EN}: Quality Assurance Policy",
    "Section 1. The Board of Governors approved the vision, mission and strategic plan on 18 September 2025.",
    "Section 2. The Quality Enhancement Cell reviews every program annually and tracks corrective actions "
    "until they are closed.",
    "Section 3. Course learning outcomes are mapped to program learning outcomes for all core courses.",
    "Contact: qec.office@alnoor.example or +92 300 1234567. Registrar CNIC on file: 35202-1234567-1.",
]
AR_MINUTES = [
    f"{UNIVERSITY_AR}: محضر اجتماع لجنة ضمان الجودة",
    "اجتمعت لجنة ضمان الجودة يوم ١٥ أكتوبر ٢٠٢٥ برئاسة عميد الكلية.",
    "وافقت اللجنة على مصفوفة ربط مخرجات التعلم للمقررات الأساسية.",
    "تقرر متابعة الإجراءات التصحيحية المتأخرة في الاجتماع القادم.",
    "للتواصل: quality@alnoor.example",
]
EN_SCAN = [
    "Annual Program Review 2025",
    "The graduate exit survey response rate was 64 percent.",
    "Employer satisfaction improved to 4.1 out of 5.",
    "Action: revise the capstone rubric before Spring 2026.",
]
AR_SCAN = [
    "خطة التحسين السنوية للبرنامج",
    "بلغت نسبة تحقيق مخرجات التعلم اثنين وسبعين بالمئة",
    "والهدف المعتمد سبعون بالمئة",
    "تمت مراجعة الخطة من قبل مجلس الكلية",
]
DOCX_EN = "CS 210 Data Structures syllabus. Assessment: two quizzes, a project and a final examination."
DOCX_AR = "يهدف المقرر إلى تنمية مهارات حل المشكلات لدى الطلاب."


@dataclass(frozen=True)
class Sample:
    name: str
    language: str  # expected detection
    scanned: bool
    phrases: tuple[str, ...]  # must appear in the extracted text (OCR samples: most of them)


SAMPLES = (
    Sample("en-policy.pdf", "en", False, ("Board of Governors approved the vision", "Quality Enhancement Cell")),
    Sample("ar-minutes.pdf", "ar", False, ("لجنة ضمان الجودة", "مصفوفة ربط مخرجات التعلم", "الإجراءات التصحيحية")),
    Sample("en-scan.png", "en", True, ("Annual Program Review", "exit survey", "capstone rubric")),
    Sample("ar-scan.pdf", "ar", True, ("خطة التحسين", "مخرجات التعلم", "مجلس الكلية")),
    Sample("mixed-syllabus.docx", "mixed", False, ("Data Structures", "حل المشكلات")),
    Sample("kpi-dataset.xlsx", "mixed", False, ("Retention", "علوم الحاسب")),
)


def _font(pattern: str) -> str:
    matches = sorted(glob.glob(f"/usr/share/fonts/**/{pattern}", recursive=True))
    if not matches:
        raise RuntimeError(f"font {pattern} missing: run in the worker dev image")
    return matches[0]


def _text_pdf(lines: list[str], *, arabic: bool) -> bytes:
    from fpdf import FPDF

    pdf = FPDF()
    pdf.add_page()
    pdf.add_font("body", fname=_font("Amiri-Regular.ttf" if arabic else "DejaVuSans.ttf"))
    pdf.set_font("body", size=13)
    if arabic:
        pdf.set_text_shaping(use_shaping_engine=True, direction="rtl", script="arab", language="ara")
    for line in lines:
        pdf.multi_cell(0, 10, line, align="R" if arabic else "L", new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2)
    return bytes(pdf.output())


def _scan(lines: list[str], *, arabic: bool) -> Image.Image:
    """A page as a 200 dpi scanner would see it: slight blur, slight tilt, off-white paper."""
    width, height = 1654, 1100
    image = Image.new("L", (width, height), 245)
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(
        _font("Amiri-Regular.ttf" if arabic else "DejaVuSans.ttf"), 46, layout_engine=ImageFont.Layout.RAQM
    )
    y = 120
    for line in lines:
        if arabic:
            draw.text((width - 120, y), line, font=font, fill=20, anchor="ra", direction="rtl", language="ar")
        else:
            draw.text((120, y), line, font=font, fill=20)
        y += 110
    return image.rotate(0.6, fillcolor=245).filter(ImageFilter.GaussianBlur(0.6))


def _docx() -> bytes:
    from docx import Document

    document = Document()
    document.add_heading(f"{UNIVERSITY_EN}: CS 210", level=1)
    document.add_paragraph(DOCX_EN)
    document.add_paragraph(DOCX_AR)
    table = document.add_table(rows=3, cols=2)
    for row, (clo, plo) in zip(table.rows, (("CLO", "PLO"), ("CLO 1", "PLO 2"), ("CLO 2", "PLO 3")), strict=True):
        row.cells[0].text, row.cells[1].text = clo, plo
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _xlsx() -> bytes:
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    assert sheet is not None
    sheet.title = "KPIs"
    sheet.append(["Program", "KPI", "2024", "2025"])
    sheet.append(["علوم الحاسب", "Retention", 0.86, 0.89])
    sheet.append(["الهندسة الكهربائية", "Retention", 0.81, 0.84])
    sheet.append(["علوم الحاسب", "Graduate employment", 0.72, 0.75])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build() -> dict[str, bytes]:
    png, pdf = io.BytesIO(), io.BytesIO()
    _scan(EN_SCAN, arabic=False).save(png, format="PNG", dpi=(200, 200))
    _scan(AR_SCAN, arabic=True).save(pdf, format="PDF", resolution=200)
    return {
        "en-policy.pdf": _text_pdf(EN_POLICY, arabic=False),
        "ar-minutes.pdf": _text_pdf(AR_MINUTES, arabic=True),
        "en-scan.png": png.getvalue(),
        "ar-scan.pdf": pdf.getvalue(),
        "mixed-syllabus.docx": _docx(),
        "kpi-dataset.xlsx": _xlsx(),
    }


def main(out: str) -> None:
    target = Path(out)
    target.mkdir(parents=True, exist_ok=True)
    for name, data in build().items():
        (target / name).write_bytes(data)
        print(name, len(data))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "samples")
