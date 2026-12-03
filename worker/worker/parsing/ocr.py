"""OCR with the tesseract binary (Arabic and English models). Images go in on stdin, text comes out on stdout:
nothing is written to disk and nothing is logged."""

import io
import re
import subprocess
import threading

from PIL import Image

from worker.parsing.errors import ParseError

TESSERACT = "/usr/bin/tesseract"  # Debian package path in the worker image
LANGUAGES = "ara+eng"
ARABIC_ONLY = "ara"
TIMEOUT_SECONDS = 180
# Scans are rendered or resampled to about this resolution before OCR.
DPI = 300

_slots = threading.BoundedSemaphore(2)


def configure(concurrency: int) -> None:
    """Bounds how many tesseract processes run at once, across all worker tasks (CPU and memory, 2 vCPU VM)."""
    global _slots
    _slots = threading.BoundedSemaphore(concurrency)


_ARABIC = re.compile("[\u0600-\u06ff]")
_LATIN = re.compile("[A-Za-z]")


def ocr_image(image: Image.Image) -> str:
    """OCR with both models; a page that is overwhelmingly Arabic is read again with the Arabic model alone,
    because the combined run turns some Arabic words into Latin noise."""
    buffer = io.BytesIO()
    image.convert("L").save(buffer, format="PNG")
    png = buffer.getvalue()
    text = _tesseract(png, LANGUAGES)
    arabic, latin = len(_ARABIC.findall(text)), len(_LATIN.findall(text))
    if arabic >= 20 and arabic >= 4 * latin:
        return _tesseract(png, ARABIC_ONLY)
    return text


def _tesseract(png: bytes, languages: str) -> str:
    with _slots:
        try:
            completed = subprocess.run(  # noqa: S603 - fixed binary and arguments, image on stdin
                [TESSERACT, "stdin", "stdout", "-l", languages, "--psm", "3"],
                input=png,
                capture_output=True,
                timeout=TIMEOUT_SECONDS,
                check=False,
            )
        except subprocess.TimeoutExpired:
            raise ParseError("ocr_timeout") from None
        except FileNotFoundError:
            raise ParseError("ocr_unavailable") from None
    if completed.returncode != 0:
        # stderr can echo recognised text: it is never logged or stored.
        raise ParseError("ocr_failed")
    return completed.stdout.decode("utf-8", errors="replace")
