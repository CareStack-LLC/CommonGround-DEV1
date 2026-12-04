"""Parent message attachments: only images are reviewed.

Video, audio and documents are limited to a short list of types whose bytes
must match, and every attachment says whether it was reviewed.
"""

from datetime import datetime

import tests.security._fixtures  # noqa: F401  (sets test env before app imports)

from app.api.v1.endpoints import messages as m

PDF = b"%PDF-1.7\n..."
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 16
DOCX = b"PK\x03\x04" + b"\x00" * 16
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def test_allowed_unreviewed_types_must_match_their_bytes():
    assert m.unreviewed_attachment_error("application/pdf", PDF) is None
    assert m.unreviewed_attachment_error("video/mp4", MP4) is None
    assert m.unreviewed_attachment_error(DOCX_TYPE, DOCX) is None
    assert m.unreviewed_attachment_error("text/plain", "héllo\n".encode()) is None
    assert m.unreviewed_attachment_error("audio/mpeg", b"ID3\x03" + b"\x00" * 8) is None
    assert m.unreviewed_attachment_error("audio/wav", b"RIFF\x00\x00\x00\x00WAVEfmt ") is None
    assert m.unreviewed_attachment_error("video/webm", b"\x1a\x45\xdf\xa3rest") is None

    # A program renamed to look like a document or a video is refused.
    exe = b"MZ\x90\x00" + b"\x00" * 32
    for claimed in ("application/pdf", "video/mp4", "text/plain", "audio/mpeg", DOCX_TYPE):
        assert "doesn't match" in m.unreviewed_attachment_error(claimed, exe)


def test_macro_capable_and_other_types_are_refused():
    for refused in (
        "application/msword",            # legacy .doc (macros)
        "application/vnd.ms-excel",      # legacy .xls (macros)
        "video/x-msvideo",
        "application/zip",
        "text/html",
        "application/x-msdownload",
        "application/octet-stream",
        "",
    ):
        assert "can't be sent" in m.unreviewed_attachment_error(refused, PDF), refused


def _attachment(category, file_type):
    return m.ReviewedAttachmentResponse(
        id="a", message_id="m", family_file_id="f", file_name="x", file_type=file_type,
        file_size=1, file_category=category, storage_path="p", storage_url="u",
        sha256_hash="h", virus_scanned=False, uploaded_by="u", uploaded_at=datetime.utcnow(),
    )


def test_api_response_marks_non_images_as_not_reviewed():
    image = _attachment("image", "image/png").model_dump()
    assert image["review_status"] == "reviewed" and image["review_note"] is None

    for category, file_type in (("video", "video/mp4"), ("audio", "audio/mpeg"),
                                ("document", "application/pdf")):
        data = _attachment(category, file_type).model_dump()
        assert data["review_status"] == "not_reviewed", category
        assert data["review_note"].startswith("Not reviewed")

    # Both attachment endpoints use the labelled response.
    routes = {r.path: r for r in m.router.routes if r.path == "/{message_id}/attachments"}
    assert routes
    for route in m.router.routes:
        if route.path != "/{message_id}/attachments":
            continue
        schema = str(route.response_model)
        assert "ReviewedAttachment" in schema, (route.methods, schema)
