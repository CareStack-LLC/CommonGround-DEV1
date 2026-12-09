"""Upload safety: real file-type checks plus optional ClamAV scanning.

Every user upload goes through :func:`check_upload` (or the HTTP wrapper
:func:`ensure_safe_upload`) before it is stored. The checks:

1. Size: empty files and files over the endpoint's limit are refused.
2. Real type: the file's type is read from its first bytes ("magic bytes"),
   never from the extension or the content type the client sent.
3. Allowlist: only the types an endpoint accepts (images, PDF, plain text /
   CSV, Word .docx / Excel .xlsx, and for messages some audio/video) pass.
4. Always refused: programs (Windows/Linux/macOS executables, Java classes,
   ``#!`` scripts), HTML / SVG / XML / script text, archives (zip, rar, 7z,
   gzip, ...), macro-enabled Office files, PDFs with a ``/Launch`` action,
   and dangerous file extensions (.exe, .js, .html, .svg, .zip, ...).
5. Mismatch: if the declared content type or the file extension says one
   thing and the bytes say another, the file is refused.
6. ClamAV (optional): when ``CLAMAV_HOST`` is set, the bytes are streamed to
   clamd with INSTREAM and refused on a hit. If clamd is configured but can't
   be reached or errors, the upload is refused (fail closed).

The recorded status is honest: ``"type_checked"`` when only the type checks
ran, ``"clamav_clean"`` when ClamAV also scanned the file.
"""

from __future__ import annotations

import asyncio
import io
import logging
import struct
import zipfile
from dataclasses import dataclass
from typing import Iterable, Optional

from app.core.config import settings

logger = logging.getLogger(__name__)

STATUS_TYPE_CHECKED = "type_checked"
STATUS_CLAMAV_CLEAN = "clamav_clean"

# Canonical MIME types this module can recognise and that endpoints may allow.
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/gif", "image/webp", "image/heic"})
PDF_TYPE = "application/pdf"
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TEXT_TYPES = frozenset({"text/plain", "text/csv"})
AUDIO_TYPES = frozenset({"audio/mpeg", "audio/wav", "audio/ogg", "audio/m4a"})
VIDEO_TYPES = frozenset({"video/mp4", "video/quicktime", "video/webm"})

# Ready-made allowlists for the upload endpoints.
PHOTO_TYPES = frozenset({"image/jpeg", "image/png", "image/gif", "image/webp"})
RECEIPT_TYPES = PHOTO_TYPES | {PDF_TYPE}
AGREEMENT_DOCUMENT_TYPES = frozenset({PDF_TYPE, DOCX_TYPE})
COURT_ORDER_TYPES = frozenset({PDF_TYPE, DOCX_TYPE, "image/jpeg", "image/png", "image/webp"})
MESSAGE_ATTACHMENT_TYPES = (
    PHOTO_TYPES | {PDF_TYPE, DOCX_TYPE, XLSX_TYPE} | TEXT_TYPES | AUDIO_TYPES | VIDEO_TYPES
)
DEFAULT_ALLOWED_TYPES = PHOTO_TYPES | {PDF_TYPE, DOCX_TYPE, XLSX_TYPE} | TEXT_TYPES

DEFAULT_MAX_BYTES = 50 * 1024 * 1024

# Sniffed "kinds" that are never accepted, whatever an endpoint allows.
EXECUTABLE = "application/x-executable"
SCRIPT = "text/x-script"
MARKUP = "text/html"
ARCHIVE = "application/zip"
MACRO_OFFICE = "application/vnd.ms-office.macroenabled"
OLE_OFFICE = "application/x-ole-storage"  # legacy .doc/.xls (macro-capable)
PDF_WITH_LAUNCH = "application/pdf+launch"

_REFUSED_KINDS = {
    EXECUTABLE: "Programs can't be uploaded.",
    SCRIPT: "Scripts can't be uploaded.",
    MARKUP: "Web pages, SVG and XML files can't be uploaded.",
    ARCHIVE: "Archives (zip, rar, 7z, ...) can't be uploaded.",
    MACRO_OFFICE: "Office files with macros can't be uploaded.",
    OLE_OFFICE: "Old-style Office files (.doc, .xls) can't be uploaded. Save as .docx or .xlsx.",
    PDF_WITH_LAUNCH: "This PDF tries to run a program, so it can't be uploaded.",
}

# Extensions refused outright, whatever the bytes look like.
BLOCKED_EXTENSIONS = frozenset({
    "exe", "dll", "com", "scr", "msi", "msp", "bat", "cmd", "ps1", "psm1", "vbs",
    "vbe", "js", "mjs", "jse", "wsf", "wsh", "hta", "cpl", "jar", "class", "apk",
    "app", "dmg", "pkg", "deb", "rpm", "sh", "bash", "zsh", "py", "pl", "rb",
    "php", "phtml", "asp", "aspx", "jsp", "html", "htm", "xhtml", "shtml", "svg",
    "svgz", "xml", "xsl", "lnk", "url", "reg", "iso", "img", "zip", "rar", "7z",
    "gz", "tgz", "bz2", "xz", "tar", "cab", "docm", "dotm", "xlsm", "xltm", "xlam",
    "pptm", "potm", "ppam", "sldm",
})

# Extension -> canonical type, for mismatch checks.
_EXTENSION_TYPES = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "jpe": "image/jpeg", "png": "image/png",
    "gif": "image/gif", "webp": "image/webp", "heic": "image/heic", "heif": "image/heic",
    "pdf": PDF_TYPE, "docx": DOCX_TYPE, "xlsx": XLSX_TYPE, "txt": "text/plain",
    "csv": "text/csv", "mp3": "audio/mpeg", "wav": "audio/wav", "ogg": "audio/ogg",
    "oga": "audio/ogg", "m4a": "audio/m4a", "mp4": "video/mp4", "m4v": "video/mp4",
    "mov": "video/quicktime", "webm": "video/webm",
}

# Client content-type aliases -> canonical type.
_ALIASES = {
    "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/heif": "image/heic",
    "audio/mp3": "audio/mpeg", "audio/x-mp3": "audio/mpeg", "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav", "audio/x-m4a": "audio/m4a",
    "audio/mp4": "audio/m4a", "audio/aac": "audio/m4a", "application/csv": "text/csv",
    "text/comma-separated-values": "text/csv",
}

# Types that legitimately share a container, so a declared type in a group
# matches a sniffed type in the same group.
_COMPATIBLE_GROUPS = (
    frozenset({"video/mp4", "video/quicktime", "audio/m4a"}),  # ISO-BMFF / QuickTime
    frozenset({"text/plain", "text/csv"}),
    frozenset({"audio/ogg", "video/ogg"}),
)

_GENERIC_DECLARED = {"", "application/octet-stream", "binary/octet-stream"}


class UploadRejected(Exception):
    """An upload that must not be stored. ``status_code`` is a hint for HTTP."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class ScannerUnavailable(UploadRejected):
    """ClamAV is configured but could not give a verdict (fail closed)."""

    def __init__(self, message: str = "File scanning is unavailable right now. Please try again shortly."):
        super().__init__(message, status_code=503)


@dataclass(frozen=True)
class UploadSafetyResult:
    mime: str  # verified canonical type to store the file as
    category: str  # image | document | audio | video
    scan_status: str  # type_checked | clamav_clean
    scanned: bool  # True only when an antivirus engine scanned the bytes
    detected: str  # what the bytes looked like


# --------------------------------------------------------------------------
# Sniffing
# --------------------------------------------------------------------------

_ISO_BMFF_IMAGE_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
_ISO_BMFF_AUDIO_BRANDS = {b"M4A ", b"M4B ", b"F4A "}
_QUICKTIME_BRANDS = {b"qt  "}


def _sniff_ole(data: bytes) -> str:
    # Macro storages are named in UTF-16LE in the compound file directory.
    for marker in ("_VBA_PROJECT", "Macros", "VBA"):
        if marker.encode("utf-16-le") in data:
            return MACRO_OFFICE
    return OLE_OFFICE


def _sniff_zip(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = zf.namelist()
            lowered = {n.lower() for n in names}
            if "[content_types].xml" not in lowered:
                return ARCHIVE
            if any(n.endswith("vbaproject.bin") or n.endswith("vbadata.xml") for n in lowered):
                return MACRO_OFFICE
            try:
                ct = zf.read(next(n for n in names if n.lower() == "[content_types].xml"))
            except Exception:
                return ARCHIVE
            if b"macroEnabled" in ct or b"vbaProject" in ct:
                return MACRO_OFFICE
            # Embedded objects (OLE packages, nested archives) can carry programs.
            if any(n.startswith(("word/embeddings/", "xl/embeddings/")) for n in lowered):
                return ARCHIVE
            if "word/document.xml" in lowered:
                return DOCX_TYPE
            if "xl/workbook.xml" in lowered:
                return XLSX_TYPE
            return ARCHIVE
    except (zipfile.BadZipFile, ValueError, OSError, RuntimeError, NotImplementedError):
        return ARCHIVE


def _sniff_text(data: bytes) -> Optional[str]:
    sample = data[:65536]
    if b"\x00" in sample:
        return None
    try:
        text = sample.decode("utf-8")
    except UnicodeDecodeError as exc:
        # A multi-byte character cut off at the end of the sample is fine.
        if exc.start < len(sample) - 4:
            return None
        text = sample[: exc.start].decode("utf-8")
    head = text.lstrip("﻿ \t\r\n").lower()
    if head.startswith("#!"):
        return SCRIPT
    if head.startswith(("<!doctype", "<html", "<svg", "<?xml", "<script", "<?php", "<%", "<head", "<body", "<iframe")):
        return MARKUP
    lowered = text.lower()
    if "<script" in lowered or "<svg" in lowered or "<?php" in lowered:
        return MARKUP
    return "text/plain"


def sniff_mime(data: bytes) -> Optional[str]:
    """Return the canonical type the bytes really are, or None if unknown."""
    if not data:
        return None
    b = data
    # Programs
    if b.startswith(b"MZ") or b.startswith(b"\x7fELF"):
        return EXECUTABLE
    if b[:4] in (b"\xfe\xed\xfa\xce", b"\xfe\xed\xfa\xcf", b"\xce\xfa\xed\xfe", b"\xcf\xfa\xed\xfe"):
        return EXECUTABLE  # Mach-O
    if b[:4] == b"\xca\xfe\xba\xbe":
        return EXECUTABLE  # Java class / Mach-O universal
    if b[:4] == b"\x00asm" or b.startswith(b"dex\n"):
        return EXECUTABLE
    # Images
    if b.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if b.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp"
    # PDF (allow leading whitespace / BOM only, so an HTML+PDF polyglot fails)
    if b.lstrip(b"\xef\xbb\xbf \t\r\n").startswith(b"%PDF-"):
        return PDF_WITH_LAUNCH if b"/Launch" in b else PDF_TYPE
    # Office / archives
    if b.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return _sniff_ole(b)
    if b.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        return _sniff_zip(b)
    if (
        b.startswith((b"Rar!\x1a\x07", b"7z\xbc\xaf\x27\x1c", b"\x1f\x8b", b"BZh", b"\xfd7zXZ\x00", b"MSCF"))
        or b[257:262] == b"ustar"
    ):
        return ARCHIVE
    # Audio / video
    if b[4:8] == b"ftyp":
        brand = b[8:12]
        if brand in _ISO_BMFF_IMAGE_BRANDS:
            return "image/heic"
        if brand in _ISO_BMFF_AUDIO_BRANDS:
            return "audio/m4a"
        if brand in _QUICKTIME_BRANDS:
            return "video/quicktime"
        return "video/mp4"
    if b[4:8] in (b"moov", b"mdat", b"wide", b"free"):
        return "video/quicktime"
    if b.startswith(b"\x1a\x45\xdf\xa3"):
        return "video/webm"
    if b.startswith(b"OggS"):
        return "audio/ogg"
    if b[:4] == b"RIFF" and b[8:12] == b"WAVE":
        return "audio/wav"
    if b[:4] == b"RIFF" and b[8:12] == b"AVI ":
        return "video/x-msvideo"
    if b.startswith(b"ID3") or (len(b) > 1 and b[0] == 0xFF and (b[1] & 0xE0) == 0xE0):
        return "audio/mpeg"
    # Text last: anything left that decodes cleanly.
    return _sniff_text(b)


# --------------------------------------------------------------------------
# Type checks
# --------------------------------------------------------------------------


def normalize_type(content_type: Optional[str]) -> str:
    base = (content_type or "").split(";")[0].strip().lower()
    return _ALIASES.get(base, base)


def _compatible(a: str, b: str) -> bool:
    if a == b:
        return True
    return any(a in g and b in g for g in _COMPATIBLE_GROUPS)


def _extension(filename: Optional[str]) -> str:
    name = (filename or "").strip().rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    if "." not in name:
        return ""
    return name.rsplit(".", 1)[-1].lower()


def category_for(mime: str) -> str:
    if mime.startswith("image/"):
        return "image"
    if mime.startswith("audio/"):
        return "audio"
    if mime.startswith("video/"):
        return "video"
    return "document"


def _describe(allowed: Iterable[str]) -> str:
    names = {
        "image/jpeg": "JPEG", "image/png": "PNG", "image/gif": "GIF", "image/webp": "WebP",
        "image/heic": "HEIC", PDF_TYPE: "PDF", DOCX_TYPE: "Word (.docx)", XLSX_TYPE: "Excel (.xlsx)",
        "text/plain": "text", "text/csv": "CSV", "audio/mpeg": "MP3", "audio/wav": "WAV",
        "audio/ogg": "OGG", "audio/m4a": "M4A", "video/mp4": "MP4", "video/quicktime": "MOV",
        "video/webm": "WebM",
    }
    return ", ".join(sorted({names.get(t, t) for t in allowed}))


def check_upload_type(
    data: bytes,
    *,
    declared_type: Optional[str],
    filename: Optional[str],
    allowed: Iterable[str] = DEFAULT_ALLOWED_TYPES,
    max_bytes: int = DEFAULT_MAX_BYTES,
) -> tuple[str, str, str]:
    """Check size and real type. Returns ``(mime, category, detected)``.

    Raises :class:`UploadRejected` when the file must not be stored.
    """
    allowed_set = {normalize_type(t) for t in allowed}
    size = len(data or b"")
    if size == 0:
        raise UploadRejected("The file is empty.")
    if size > max_bytes:
        mb = max_bytes / (1024 * 1024)
        raise UploadRejected(f"File is too large. Maximum size is {mb:g} MB.", status_code=413)

    ext = _extension(filename)
    if ext in BLOCKED_EXTENSIONS:
        raise UploadRejected(f"Files ending in .{ext} can't be uploaded.")

    detected = sniff_mime(data)
    if detected in _REFUSED_KINDS:
        raise UploadRejected(_REFUSED_KINDS[detected])
    if detected is None or detected not in allowed_set and not any(
        _compatible(detected, a) for a in allowed_set
    ):
        raise UploadRejected(f"This file type can't be uploaded here. Allowed: {_describe(allowed_set)}.")

    declared = normalize_type(declared_type)
    if declared not in _GENERIC_DECLARED and not _compatible(declared, detected):
        raise UploadRejected("This file doesn't match its type, so it wasn't uploaded.")

    ext_type = _EXTENSION_TYPES.get(ext)
    if ext_type and not _compatible(ext_type, detected):
        raise UploadRejected("This file's name doesn't match its contents, so it wasn't uploaded.")

    # Prefer the declared type when it's a compatible, allowed refinement
    # (e.g. text/csv for a file that sniffs as plain text).
    mime = detected
    if declared in allowed_set and _compatible(declared, detected):
        mime = declared
    elif detected not in allowed_set:
        mime = next(a for a in sorted(allowed_set) if _compatible(detected, a))
    return mime, category_for(mime), detected


# --------------------------------------------------------------------------
# ClamAV
# --------------------------------------------------------------------------

_CLAMD_CHUNK = 64 * 1024


def clamav_configured() -> bool:
    return bool(getattr(settings, "CLAMAV_HOST", None))


async def clamav_scan(data: bytes) -> str:
    """Stream ``data`` to clamd (INSTREAM). Returns ``"clean"``.

    Raises :class:`UploadRejected` on a hit and :class:`ScannerUnavailable`
    when clamd can't be reached or returns anything but a clear verdict.
    """
    host = settings.CLAMAV_HOST
    port = int(getattr(settings, "CLAMAV_PORT", 3310) or 3310)
    timeout = float(getattr(settings, "CLAMAV_TIMEOUT_SECONDS", 30.0) or 30.0)

    async def _scan() -> bytes:
        reader, writer = await asyncio.open_connection(host, port)
        try:
            writer.write(b"zINSTREAM\0")
            for i in range(0, len(data), _CLAMD_CHUNK):
                chunk = data[i : i + _CLAMD_CHUNK]
                writer.write(struct.pack("!I", len(chunk)) + chunk)
                await writer.drain()
            writer.write(struct.pack("!I", 0))
            await writer.drain()
            return await reader.readuntil(b"\0")
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass

    try:
        reply = await asyncio.wait_for(_scan(), timeout=timeout)
    except Exception as exc:  # connection refused, timeout, reset, short reply
        logger.error("ClamAV unreachable at %s:%s: %s", host, port, type(exc).__name__)
        raise ScannerUnavailable() from exc

    text = reply.rstrip(b"\0").decode("utf-8", "replace").strip()
    if text.endswith("OK") and "FOUND" not in text:
        return "clean"
    if text.endswith("FOUND"):
        signature = text.split(":", 1)[-1].replace("FOUND", "").strip()
        logger.warning("ClamAV refused an upload: %s", signature)
        raise UploadRejected("This file was flagged by our virus scanner, so it wasn't uploaded.")
    logger.error("ClamAV returned an error: %s", text[:200])
    raise ScannerUnavailable()


# --------------------------------------------------------------------------
# Entry points
# --------------------------------------------------------------------------


async def check_upload(
    data: bytes,
    *,
    declared_type: Optional[str],
    filename: Optional[str],
    allowed: Iterable[str] = DEFAULT_ALLOWED_TYPES,
    max_bytes: int = DEFAULT_MAX_BYTES,
) -> UploadSafetyResult:
    """Run every check. Raises :class:`UploadRejected` to refuse the file."""
    mime, category, detected = check_upload_type(
        data, declared_type=declared_type, filename=filename, allowed=allowed, max_bytes=max_bytes
    )
    if clamav_configured():
        await clamav_scan(data)
        return UploadSafetyResult(mime, category, STATUS_CLAMAV_CLEAN, True, detected)
    return UploadSafetyResult(mime, category, STATUS_TYPE_CHECKED, False, detected)


async def ensure_safe_upload(
    data: bytes,
    *,
    declared_type: Optional[str],
    filename: Optional[str],
    allowed: Iterable[str] = DEFAULT_ALLOWED_TYPES,
    max_bytes: int = DEFAULT_MAX_BYTES,
    type_error_status: int = 400,
) -> UploadSafetyResult:
    """:func:`check_upload` for endpoints: refusals become ``HTTPException``.

    Type/content refusals use ``type_error_status`` (400 by default), size
    refusals 413, and an unreachable scanner 503.
    """
    from fastapi import HTTPException

    try:
        return await check_upload(
            data, declared_type=declared_type, filename=filename, allowed=allowed, max_bytes=max_bytes
        )
    except ScannerUnavailable as exc:
        raise HTTPException(status_code=503, detail=exc.message) from exc
    except UploadRejected as exc:
        code = exc.status_code if exc.status_code == 413 else type_error_status
        raise HTTPException(status_code=code, detail=exc.message) from exc
