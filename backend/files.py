"""Checks that an uploaded file really is what its name says."""
import base64
import binascii
import csv
import io
import json
import zipfile
from pathlib import Path

from helpers import fail, text

MAX_FILES = 3
MAX_FILE_BYTES = 5 * 1024 * 1024
PHOTOS = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
ZIP_CONTENT = {".zip": None, ".docx": "word/document.xml", ".xlsx": "xl/workbook.xml",
               ".odt": "content.xml", ".ods": "content.xml"}
TEXT_FILES = {".txt", ".md", ".tex", ".bib", ".csv", ".tsv", ".json", ".py", ".js", ".css", ".html",
              ".c", ".cpp", ".h", ".m", ".log", ".ipynb"}
PREVIEW_TYPES = {".pdf": "application/pdf",
                 **dict.fromkeys((".txt", ".tex", ".md", ".json", ".tsv", ".log", ".bib"), "text/plain; charset=utf-8")}


def extension(name):
    return Path(name).suffix.lower()


def photo_type(content):
    """Recognize an image by its first bytes."""
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def matches_format(suffix, content):
    if suffix in PHOTOS:
        return photo_type(content) == PHOTOS[suffix]
    if suffix == ".pdf":
        return content.startswith(b"%PDF-")
    if suffix in ZIP_CONTENT:
        try:
            names = zipfile.ZipFile(io.BytesIO(content)).namelist()
        except (zipfile.BadZipFile, ValueError):
            return False
        return ZIP_CONTENT[suffix] is None or ZIP_CONTENT[suffix] in names
    try:
        source = content.decode("utf-8-sig")
        if suffix in (".json", ".ipynb"):
            json.loads(source)
        if suffix == ".csv":
            rows = [row for row in csv.reader(io.StringIO(source)) if row]
            return bool(rows) and all(len(row) == len(rows[0]) for row in rows)
        return "\0" not in source
    except (ValueError, csv.Error, RecursionError):
        return False


def read_uploads(files):
    """Decode and check the files sent with a record."""
    if not isinstance(files, list) or len(files) > MAX_FILES:
        fail(400, f"Upload up to {MAX_FILES} files at a time.")
    uploads = []
    for file in files:
        if not isinstance(file, dict):
            fail(400, "Invalid attachment.")
        name = text(file, "name", 240)
        suffix = extension(name)
        if any(character in name for character in "/\\\r\n\0"):
            fail(400, "Invalid attachment name.")
        if suffix not in TEXT_FILES and suffix not in PHOTOS and suffix not in ZIP_CONTENT and suffix != ".pdf":
            fail(400, f"{name} is not a supported file type.")
        try:
            content = base64.b64decode(file.get("data") or "", validate=True)
        except (TypeError, ValueError, binascii.Error):
            fail(400, "Invalid attachment content.")
        if len(content) > MAX_FILE_BYTES:
            fail(413, "Each file must be at most 5 MiB.")
        if not matches_format(suffix, content):
            fail(400, f"{name} does not match its file format.")
        uploads.append({"name": name, "content": content, "size": len(content),
                        "photo_type": photo_type(content) if suffix in PHOTOS else None,
                        "caption": text(file, "caption", 300, required=False)})
    return uploads
