"""Upload storage (EVD-1, rule 3.4 "limit upload type and size").

The file kind comes from the bytes, and must agree with the extension. Files are written under a random key
in the files volume (outside any web root), never under the uploaded name. The worker repeats the same
content check before it parses (worker/worker/parsing/sniff.py).
"""

import asyncio
import hashlib
import io
import os
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile

from app.core.errors import ApiError

READ_CHUNK = 1024 * 1024
MAX_ZIP_ENTRIES = 5_000
MAX_ZIP_EXPANDED_BYTES = 200 * 1024 * 1024
EXTENSIONS = {
    "pdf": "pdf",
    "docx": "docx",
    "xlsx": "xlsx",
    "jpg": "jpeg",
    "jpeg": "jpeg",
    "png": "png",
    "tif": "tiff",
    "tiff": "tiff",
}
_UNSAFE_NAME = re.compile(r"[\x00-\x1f\x7f/\\]")


@dataclass(frozen=True)
class StoredFile:
    key: str
    kind: str
    size_bytes: int
    sha256: str
    file_name: str


def safe_name(name: str | None) -> str:
    """The display name only: last path segment, no control characters, at most 255 characters."""
    base = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    cleaned = _UNSAFE_NAME.sub("", base).strip() or "file"
    return cleaned[-255:]


def detect_kind(data: bytes) -> str | None:
    head = data[:16]
    if head.startswith(b"%PDF-"):
        return "pdf"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith((b"II*\x00", b"MM\x00*")):
        return "tiff"
    if not head.startswith(b"PK\x03\x04"):
        return None
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_ZIP_ENTRIES or sum(entry.file_size for entry in entries) > MAX_ZIP_EXPANDED_BYTES:
                return None
            names = {entry.filename for entry in entries}
    except zipfile.BadZipFile:
        return None
    if "[Content_Types].xml" in names and "word/document.xml" in names:
        return "docx"
    if "[Content_Types].xml" in names and "xl/workbook.xml" in names:
        return "xlsx"
    return None


async def read_limited(upload: UploadFile, max_bytes: int) -> bytes:
    buffer = bytearray()
    while chunk := await upload.read(READ_CHUNK):
        buffer.extend(chunk)
        if len(buffer) > max_bytes:
            raise ApiError(413, "file_too_large")
    if not buffer:
        raise ApiError(422, "file_empty", ["file"])
    return bytes(buffer)


async def store(
    upload: UploadFile, folder: uuid.UUID | str, root: Path, max_bytes: int, kinds: frozenset[str] | None = None
) -> StoredFile:
    """folder is the university's id for evidence, or "regulators/<id>" for rule documents (REG-1)."""
    file_name = safe_name(upload.filename)
    extension = file_name.rsplit(".", 1)[-1].lower() if "." in file_name else ""
    expected = EXTENSIONS.get(extension)
    if expected is None or (kinds is not None and expected not in kinds):
        raise ApiError(422, "file_type_not_allowed", ["file"])
    data = await read_limited(upload, max_bytes)
    if detect_kind(data) != expected:
        # A renamed executable, an HTML page called .pdf, a zip bomb called .docx: all refused here.
        raise ApiError(422, "file_content_mismatch", ["file"])
    key = f"{folder}/{uuid.uuid4()}"
    await asyncio.to_thread(_write, root / key, data)
    return StoredFile(key, expected, len(data), hashlib.sha256(data).hexdigest(), file_name)


def _write(path: Path, data: bytes) -> None:
    """Write to a temporary name, then rename: the worker never sees a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o750)
    temporary = path.with_name(f".{path.name}.part")
    temporary.write_bytes(data)
    os.chmod(temporary, 0o640)
    temporary.replace(path)


def remove(root: Path, keys: list[str]) -> None:
    """Deletes stored files (EVD-3). Missing files are fine: deletion is idempotent."""
    for key in keys:
        path = (root / key).resolve()
        if root.resolve() in path.parents:
            path.unlink(missing_ok=True)
