"""Chat pictures and chore photos are stored without EXIF / GPS metadata."""

import io

import pytest
from fastapi import HTTPException, UploadFile
from PIL import Image
from starlette.datastructures import Headers

import tests.security._fixtures  # noqa: F401 - test env vars
from app.utils.image_metadata import strip_image_metadata, strip_image_metadata_strict

GPS_IFD = 0x8825


def _jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (8, 8), (10, 200, 30))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # Make
    exif[0x0110] = "KidPhone 9"  # Model
    exif[GPS_IFD] = {1: "N", 2: (37.0, 46.0, 30.0), 3: "W", 4: (122.0, 25.0, 10.0)}
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def _exif(data: bytes):
    with Image.open(io.BytesIO(data)) as im:
        return im.getexif()


def test_fixture_really_has_gps():
    exif = _exif(_jpeg_with_gps())
    assert exif.get(0x0110) == "KidPhone 9"
    assert exif.get_ifd(GPS_IFD)


@pytest.mark.parametrize("fn", [strip_image_metadata, strip_image_metadata_strict])
def test_jpeg_gps_and_device_are_removed(fn):
    cleaned = fn(_jpeg_with_gps(), "image/jpeg")
    exif = _exif(cleaned)
    assert not exif.get_ifd(GPS_IFD)
    assert 0x0110 not in exif and 0x010F not in exif
    assert b"KidPhone" not in cleaned


def test_strict_refuses_what_it_cannot_clean():
    assert strip_image_metadata_strict(b"not a picture", "image/jpeg") is None
    assert strip_image_metadata_strict(b"x", "application/pdf") is None
    # The best-effort variant (chore proofs) passes bytes through instead.
    assert strip_image_metadata(b"not a picture", "image/jpeg") == b"not a picture"


@pytest.mark.asyncio
async def test_circle_chat_picture_is_stored_without_exif(monkeypatch):
    from app.api.v1.endpoints import circle_messages as cm

    stored = {}

    async def fake_upload(bucket, path, file_content, content_type, upsert=True):
        stored["bytes"] = file_content
        return "https://storage/x.jpg"

    class Check:
        checked, ok = False, False  # stop right after storage (fail closed path)

    async def fake_check(url):
        return Check()

    async def fake_delete(bucket, path):
        return True

    monkeypatch.setattr(cm.storage_service, "upload_file", fake_upload)
    monkeypatch.setattr(cm.storage_service, "delete_file", fake_delete)
    monkeypatch.setattr(cm.chat_guard, "check_image", fake_check)

    upload = UploadFile(file=io.BytesIO(_jpeg_with_gps()), filename="p.jpg",
                        headers=Headers({"content-type": "image/jpeg"}))
    with pytest.raises(HTTPException):
        await cm._store_checked_upload(
            db=None, file=upload, uploader_type="child", uploader_id="c1",
            uploader_name="Kid", family_file_id=None, child=None,
        )
    assert stored["bytes"] and b"KidPhone" not in stored["bytes"]
    assert not _exif(stored["bytes"]).get_ifd(GPS_IFD)


@pytest.mark.asyncio
async def test_circle_chat_picture_that_cannot_be_cleaned_is_refused(monkeypatch):
    from app.api.v1.endpoints import circle_messages as cm

    async def fail_upload(*a, **kw):  # pragma: no cover - must not be reached
        raise AssertionError("an uncleaned picture must never be stored")

    monkeypatch.setattr(cm.storage_service, "upload_file", fail_upload)
    upload = UploadFile(file=io.BytesIO(b"\xff\xd8 broken"), filename="p.jpg",
                        headers=Headers({"content-type": "image/jpeg"}))
    with pytest.raises(HTTPException) as exc:
        await cm._store_checked_upload(
            db=None, file=upload, uploader_type="child", uploader_id="c1",
            uploader_name="Kid", family_file_id=None, child=None,
        )
    assert exc.value.status_code == 400
