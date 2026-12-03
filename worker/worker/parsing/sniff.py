"""File kind from the first bytes, never from the name or the browser's content type (rule 3.4).

The API runs the same check on upload (api/app/services/files.py); the worker repeats it before parsing.
"""

import io
import zipfile
from typing import Literal

FileKind = Literal["pdf", "docx", "xlsx", "jpeg", "png", "tiff"]

# Zip archives (DOCX, XLSX) are checked before they are opened by a parser: a small file that expands
# to gigabytes would otherwise exhaust the worker's memory.
MAX_ZIP_ENTRIES = 5_000
MAX_ZIP_EXPANDED_BYTES = 200 * 1024 * 1024


def sniff(head: bytes) -> FileKind | None:
    if head.startswith(b"%PDF-"):
        return "pdf"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith((b"II*\x00", b"MM\x00*")):
        return "tiff"
    return None


def office_kind(data: bytes) -> FileKind | None:
    """DOCX or XLSX by the parts inside the zip, after checking the archive is not a zip bomb."""
    if not data.startswith(b"PK\x03\x04"):
        return None
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_ZIP_ENTRIES or sum(entry.file_size for entry in entries) > MAX_ZIP_EXPANDED_BYTES:
                return None
            names = {entry.filename for entry in entries}
    except zipfile.BadZipFile:
        return None
    if "[Content_Types].xml" not in names:
        return None
    if "word/document.xml" in names:
        return "docx"
    if "xl/workbook.xml" in names:
        return "xlsx"
    return None


def detect(data: bytes) -> FileKind | None:
    return sniff(data[:16]) or office_kind(data)
