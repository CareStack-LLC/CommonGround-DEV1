"""Upload safety: real type from magic bytes, refused kinds, size, ClamAV.

Every rule in app/services/upload_safety.py has a case here, plus a check
that each user upload endpoint goes through it.
"""

import asyncio
import io
import pathlib
import zipfile

import pytest

import tests.security._fixtures  # noqa: F401  (sets test env before app imports)

from fastapi import HTTPException

from app.core.config import settings
from app.services import upload_safety as us
from app.services.storage import validate_attachment

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
GIF = b"GIF89a" + b"\x00" * 32
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 16
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 16
PDF = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 16
MP3 = b"ID3\x03" + b"\x00" * 16


def _zip(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, body in files.items():
            zf.writestr(name, body)
    return buf.getvalue()


CT = '<?xml version="1.0"?><Types xmlns="x"><Override ContentType="{}"/></Types>'
DOCX = _zip({"[Content_Types].xml": CT.format("document.main+xml"), "word/document.xml": "<w/>"})
XLSX = _zip({"[Content_Types].xml": CT.format("sheet.main+xml"), "xl/workbook.xml": "<x/>"})
DOCM = _zip({
    "[Content_Types].xml": CT.format("application/vnd.ms-word.document.macroEnabled.main+xml"),
    "word/document.xml": "<w/>",
    "word/vbaProject.bin": "\x00",
})
DOCX_WITH_VBA_ONLY = _zip({
    "[Content_Types].xml": CT.format("document.main+xml"),
    "word/document.xml": "<w/>",
    "word/vbaProject.bin": "\x00",
})
PLAIN_ZIP = _zip({"readme.txt": "hi", "payload.exe": "MZ"})


def _check(data, declared, filename=None, allowed=us.DEFAULT_ALLOWED_TYPES, max_bytes=us.DEFAULT_MAX_BYTES):
    return us.check_upload_type(
        data, declared_type=declared, filename=filename, allowed=allowed, max_bytes=max_bytes
    )


# ---- allowed types pass, by their bytes -----------------------------------


@pytest.mark.parametrize(
    "data,declared,name,expected",
    [
        (PNG, "image/png", "a.png", "image/png"),
        (JPEG, "image/jpg", "a.JPG", "image/jpeg"),
        (GIF, "image/gif", "a.gif", "image/gif"),
        (WEBP, "image/webp", "a.webp", "image/webp"),
        (PDF, "application/pdf", "order.pdf", "application/pdf"),
        (DOCX, us.DOCX_TYPE, "plan.docx", us.DOCX_TYPE),
        (XLSX, us.XLSX_TYPE, "costs.xlsx", us.XLSX_TYPE),
        ("héllo\n".encode(), "text/plain", "note.txt", "text/plain"),
        (b"a,b\n1,2\n", "text/csv", "x.csv", "text/csv"),
    ],
)
def test_allowed_types_pass(data, declared, name, expected):
    mime, category, _ = _check(data, declared, name)
    assert mime == expected
    assert category == ("image" if expected.startswith("image/") else "document")


def test_media_types_pass_where_allowed():
    allowed = us.MESSAGE_ATTACHMENT_TYPES
    assert _check(MP4, "video/mp4", "clip.mp4", allowed)[:2] == ("video/mp4", "video")
    assert _check(MP4, "video/quicktime", "clip.mov", allowed)[0] == "video/quicktime"
    assert _check(MP3, "audio/mp3", "v.mp3", allowed)[:2] == ("audio/mpeg", "audio")
    # ...but not where the endpoint only takes photos.
    with pytest.raises(us.UploadRejected):
        _check(MP4, "video/mp4", "clip.mp4", us.PHOTO_TYPES)


def test_generic_declared_type_uses_the_bytes():
    assert _check(PNG, "application/octet-stream", "blob")[0] == "image/png"
    assert _check(PDF, None, None)[0] == "application/pdf"


def test_heic_only_where_allowed():
    assert _check(HEIC, "image/heic", "p.heic", us.IMAGE_TYPES)[0] == "image/heic"
    with pytest.raises(us.UploadRejected):
        _check(HEIC, "image/heic", "p.heic", us.PHOTO_TYPES)


# ---- always refused -------------------------------------------------------


@pytest.mark.parametrize(
    "data,why",
    [
        (b"MZ\x90\x00" + b"\x00" * 60, "Programs"),            # Windows PE
        (b"\x7fELF\x02\x01\x01" + b"\x00" * 30, "Programs"),   # Linux ELF
        (b"\xcf\xfa\xed\xfe" + b"\x00" * 30, "Programs"),      # Mach-O
        (b"\xca\xfe\xba\xbe" + b"\x00" * 30, "Programs"),      # Java class
        (b"#!/bin/sh\nrm -rf /\n", "Scripts"),
        (b"<!DOCTYPE html><html><body>hi</body></html>", "Web pages"),
        (b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "Web pages"),
        (b'<?xml version="1.0"?><svg/>', "Web pages"),
        (b"hello\n<script>fetch('//evil')</script>\n", "Web pages"),
        (PLAIN_ZIP, "Archives"),
        (b"Rar!\x1a\x07\x00" + b"\x00" * 20, "Archives"),
        (b"7z\xbc\xaf\x27\x1c" + b"\x00" * 20, "Archives"),
        (b"\x1f\x8b\x08" + b"\x00" * 20, "Archives"),
        (DOCM, "macros"),
        (DOCX_WITH_VBA_ONLY, "macros"),
        (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + "_VBA_PROJECT".encode("utf-16-le"), "macros"),
        (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64, "Old-style Office"),
        (b"%PDF-1.4\n<< /Type /Action /S /Launch /F (cmd.exe) >>", "run a program"),
    ],
)
def test_dangerous_kinds_refused_whatever_they_claim(data, why):
    for declared in ("application/pdf", "image/png", "text/plain", us.DOCX_TYPE, ""):
        with pytest.raises(us.UploadRejected) as exc:
            _check(data, declared, None, us.MESSAGE_ATTACHMENT_TYPES)
        assert why in exc.value.message, (declared, exc.value.message)


def test_html_pdf_polyglot_is_not_a_pdf():
    with pytest.raises(us.UploadRejected):
        _check(b"<html><script>x</script>%PDF-1.4", "application/pdf", "a.pdf")


@pytest.mark.parametrize("name", ["setup.exe", "run.js", "page.html", "logo.svg", "a.zip", "m.docm", "x.sh"])
def test_dangerous_extensions_refused(name):
    with pytest.raises(us.UploadRejected) as exc:
        _check(PNG, "image/png", name)
    assert "can't be uploaded" in exc.value.message


# ---- mismatches -----------------------------------------------------------


def test_declared_type_must_match_bytes():
    with pytest.raises(us.UploadRejected) as exc:
        _check(JPEG, "application/pdf", None)
    assert "doesn't match its type" in exc.value.message
    with pytest.raises(us.UploadRejected):
        _check(PDF, "image/png", None)


def test_extension_must_match_bytes():
    with pytest.raises(us.UploadRejected) as exc:
        _check(PDF, "application/octet-stream", "photo.png")
    assert "name doesn't match" in exc.value.message


def test_unknown_or_unlisted_types_refused():
    with pytest.raises(us.UploadRejected):
        _check(b"\x00\x01\x02\x03binary", "application/octet-stream", None)
    with pytest.raises(us.UploadRejected):
        _check(PDF, "application/pdf", "a.pdf", us.PHOTO_TYPES)


# ---- size -----------------------------------------------------------------


def test_size_limits():
    with pytest.raises(us.UploadRejected) as exc:
        _check(b"", "text/plain", None)
    assert "empty" in exc.value.message
    with pytest.raises(us.UploadRejected) as exc:
        _check(PNG + b"\x00" * 100, "image/png", None, max_bytes=50)
    assert exc.value.status_code == 413


def test_ensure_safe_upload_maps_to_http_codes(monkeypatch):
    monkeypatch.setattr(settings, "CLAMAV_HOST", None, raising=False)
    ok = asyncio.run(us.ensure_safe_upload(PNG, declared_type="image/png", filename="a.png"))
    assert (ok.scan_status, ok.scanned) == ("type_checked", False)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(us.ensure_safe_upload(b"MZ" + b"\x00" * 10, declared_type="image/png", filename=None,
                                          type_error_status=415))
    assert exc.value.status_code == 415
    with pytest.raises(HTTPException) as exc:
        asyncio.run(us.ensure_safe_upload(PNG, declared_type="image/png", filename=None, max_bytes=8))
    assert exc.value.status_code == 413


def test_legacy_validate_attachment_checks_bytes_when_given():
    ok, cat, _ = validate_attachment("image/png", len(PNG), PNG)
    assert ok and cat == "image"
    ok, _, err = validate_attachment("application/pdf", 10, b"MZ\x90\x00" + b"\x00" * 6)
    assert not ok and "Programs" in err


# ---- ClamAV ---------------------------------------------------------------


async def _fake_clamd(reply: bytes):
    received = bytearray()

    async def handle(reader, writer):
        cmd = await reader.readuntil(b"\0")
        assert cmd == b"zINSTREAM\0"
        while True:
            size = int.from_bytes(await reader.readexactly(4), "big")
            if size == 0:
                break
            received.extend(await reader.readexactly(size))
        writer.write(reply)
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    return server, server.sockets[0].getsockname()[1], received


def _with_clamd(monkeypatch, reply, data):
    async def run():
        server, port, received = await _fake_clamd(reply)
        monkeypatch.setattr(settings, "CLAMAV_HOST", "127.0.0.1", raising=False)
        monkeypatch.setattr(settings, "CLAMAV_PORT", port, raising=False)
        try:
            async with server:
                return await us.check_upload(data, declared_type="image/png", filename="a.png"), bytes(received)
        finally:
            server.close()

    return asyncio.run(run())


def test_clamav_clean_streams_whole_file(monkeypatch):
    big = PNG + b"\x01" * (200 * 1024)  # spans several INSTREAM chunks
    result, received = _with_clamd(monkeypatch, b"stream: OK\0", big)
    assert received == big
    assert (result.scan_status, result.scanned) == ("clamav_clean", True)


def test_clamav_hit_is_refused(monkeypatch):
    with pytest.raises(us.UploadRejected) as exc:
        _with_clamd(monkeypatch, b"stream: Eicar-Test-Signature FOUND\0", PNG)
    assert not isinstance(exc.value, us.ScannerUnavailable)
    assert "virus scanner" in exc.value.message


def test_clamav_error_reply_fails_closed(monkeypatch):
    with pytest.raises(us.ScannerUnavailable):
        _with_clamd(monkeypatch, b"INSTREAM size limit exceeded. ERROR\0", PNG)


def test_clamav_unreachable_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "CLAMAV_HOST", "127.0.0.1", raising=False)
    monkeypatch.setattr(settings, "CLAMAV_PORT", 1, raising=False)
    monkeypatch.setattr(settings, "CLAMAV_TIMEOUT_SECONDS", 2.0, raising=False)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(us.ensure_safe_upload(PNG, declared_type="image/png", filename="a.png"))
    assert exc.value.status_code == 503


def test_type_check_runs_before_clamav(monkeypatch):
    """A refused type never reaches clamd (and never needs it)."""
    monkeypatch.setattr(settings, "CLAMAV_HOST", "127.0.0.1", raising=False)
    monkeypatch.setattr(settings, "CLAMAV_PORT", 1, raising=False)
    with pytest.raises(us.UploadRejected) as exc:
        asyncio.run(us.check_upload(b"MZ" + b"\x00" * 8, declared_type="image/png", filename=None))
    assert not isinstance(exc.value, us.ScannerUnavailable)


# ---- wiring ---------------------------------------------------------------

ENDPOINTS = pathlib.Path(__file__).resolve().parents[2] / "app" / "api" / "v1" / "endpoints"


@pytest.mark.parametrize(
    "module",
    ["messages.py", "children.py", "cubbie.py", "chores.py", "schedule_v2.py",
     "agreements.py", "clearfund.py", "bug_hunt_tester.py", "court.py", "professional.py", "circle_messages.py"],
)
def test_user_upload_endpoints_use_upload_safety(module):
    src = (ENDPOINTS / module).read_text()
    assert "ensure_safe_upload(" in src, module


def test_placeholder_scanner_is_gone():
    src = (ENDPOINTS / "messages.py").read_text()
    assert "scan_file_for_viruses" not in src and "not_scanned" not in src
    assert "safety.scan_status" in src
