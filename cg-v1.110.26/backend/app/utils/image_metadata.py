"""Strip EXIF / GPS / device metadata from pictures before they are stored.

Photos taken on a phone usually carry GPS coordinates, the device model and a
timestamp. None of that belongs in a chore proof or a chat picture, least of
all one a child took, so the pixels are decoded and re-saved with nothing else.
Orientation is applied first so the saved picture looks the same.

Shared by chore photo proofs and Circle chat pictures.
"""

from __future__ import annotations

import io
import logging
from typing import Optional

from PIL import Image, ImageOps

# Register HEIC/HEIF as a readable Pillow format. Import is side-effectful
# and a no-op if unavailable: we log and fall through rather than crash.
try:  # pragma: no cover - optional at runtime
    from pillow_heif import register_heif_opener

    register_heif_opener()
    HEIF_SUPPORTED = True
except Exception:  # pragma: no cover
    HEIF_SUPPORTED = False

logger = logging.getLogger(__name__)

# Formats we can safely decode and re-encode to drop metadata.
EXIF_STRIPPABLE_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
    *({"image/heic", "image/heif"} if HEIF_SUPPORTED else set()),
}


def _reencode(file_bytes: bytes) -> bytes:
    with Image.open(io.BytesIO(file_bytes)) as src:
        fmt = (src.format or "JPEG").upper()
        if fmt == "GIF":
            # Keep animation; Pillow writes no EXIF/XMP for GIF and we drop
            # the free-text comment block.
            frames = []
            durations = []
            try:
                while True:
                    frames.append(src.copy())
                    durations.append(src.info.get("duration", 100))
                    src.seek(src.tell() + 1)
            except EOFError:
                pass
            out = io.BytesIO()
            for f in frames:
                f.info.pop("comment", None)
            save_kwargs = {"format": "GIF", "save_all": len(frames) > 1}
            if len(frames) > 1:
                save_kwargs.update(append_images=frames[1:], duration=durations,
                                   loop=src.info.get("loop", 0))
            frames[0].save(out, **save_kwargs)
            return out.getvalue()

        img = ImageOps.exif_transpose(src)
        needs_rgb = fmt in {"JPEG", "HEIF", "HEIC"}
        if needs_rgb and img.mode != "RGB":
            img = img.convert("RGB")
        # Drop anything Pillow would otherwise carry over (ICC, XMP, text chunks).
        img.info = {}

        out = io.BytesIO()
        save_kwargs: dict = {"format": fmt}
        if fmt == "JPEG":
            save_kwargs.update(quality=88, optimize=True)
        elif fmt == "WEBP":
            save_kwargs.update(quality=88, method=4)
        elif fmt in {"HEIF", "HEIC"}:
            save_kwargs.update(quality=85)
        # Do NOT pass `exif=...`: omitting it means Pillow writes none.
        img.save(out, **save_kwargs)
        return out.getvalue()


def strip_image_metadata(file_bytes: bytes, content_type: str) -> bytes:
    """Best effort: return the picture without metadata, or the original bytes.

    Used where an upload must never be blocked (chore proofs). Unsupported
    formats and re-encoding failures return the input unchanged.
    """
    if content_type not in EXIF_STRIPPABLE_TYPES:
        return file_bytes
    try:
        return _reencode(file_bytes)
    except Exception as exc:
        logger.warning("EXIF strip failed (%s): %s", content_type, exc)
        return file_bytes


def clean_photo_or_400(file_bytes: bytes, content_type: str) -> bytes:
    """For photo uploads (child profile photos, cubbie items): strip metadata.

    JPEG/PNG/WebP/HEIC are re-encoded without metadata; if that fails the
    upload is refused with 400 (fail closed: never store a child's photo with
    its GPS location). GIF has no EXIF block and is returned unchanged.
    """
    if content_type in ("image/gif",):
        return file_bytes
    cleaned = strip_image_metadata_strict(file_bytes, content_type)
    if cleaned is None:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=400,
            detail="We couldn't process this picture. Try a JPEG or PNG photo.",
        )
    return cleaned


def strip_image_metadata_strict(file_bytes: bytes, content_type: str) -> Optional[bytes]:
    """Fail closed: the cleaned picture, or None if it could not be cleaned.

    Used for chat pictures: a picture we cannot clean is not stored.
    """
    if content_type not in EXIF_STRIPPABLE_TYPES:
        return None
    try:
        return _reencode(file_bytes)
    except Exception as exc:
        logger.warning("EXIF strip failed (%s): %s", content_type, exc)
        return None
