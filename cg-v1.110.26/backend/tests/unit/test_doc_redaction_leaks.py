"""Leak tests: what actually leaves for the AI vendor.

The Anthropic client is replaced by a recorder. For each of the three call
sites the COMPLETE outbound payload is inspected: every text block (system
prompt included) and every image. Synthetic documents only (see
doc_redaction_fixtures); nothing here touches a network.

Digital-PDF tests always run. Tests that need local OCR (scans, photos) are
skipped with a reason when Tesseract's language data is not installed; CI
installs it (backend-ci.yml)."""
import base64
import io
import json
import logging
import re
from contextlib import asynccontextmanager
from datetime import date
from types import SimpleNamespace

import fitz
import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image

from tests.security._fixtures import make_family, make_session, new_id
from tests.unit import doc_redaction_fixtures as fx

from app.api.v1.endpoints import schedule_v2
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.case import Case, CaseParticipant
from app.models.child import Child
from app.models.custody_order import AgreementUpload, CustodyOrderChild
from app.models.user import User, UserProfile
from app.services import court_form_extraction, feature_flags
from app.services.custody_extraction import CustodyExtractionService
from app.services.doc_redaction import (
    OcrUnavailableError,
    OutboundLeakError,
    RedactionDisabledError,
    UnreadableDocumentError,
    ocr_available,
    pages,
    redact_documents,
)
from app.services.doc_redaction.family_context import known_for_family_file

needs_ocr = pytest.mark.skipif(
    not ocr_available(),
    reason="local OCR unavailable: Tesseract language data (eng.traineddata) not found; "
           "install tesseract-ocr-eng or set TESSDATA_PREFIX",
)
PDF = "application/pdf"
BY_HAND = "enter the details by hand"


# ------------------------------------------------------------------ recorders

class Recorder:
    """Stands in for the Anthropic SDK client (sync or async) and records every request."""

    def __init__(self, responder, is_async=True):
        self.calls, self.responder, self.is_async = [], responder, is_async
        self.messages = self

    def with_options(self, **kw):
        return self

    def _answer(self, kw):
        self.calls.append(kw)
        body = self.responder(kw)
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=json.dumps(body))])

    def create(self, **kw):
        if self.is_async:
            async def run():
                return self._answer(kw)
            return run()
        return self._answer(kw)


@pytest.fixture(autouse=True)
def _dummy_ai_key(monkeypatch):
    """The fake client below is only reached when a key is configured (CI has none)."""
    from app.core.config import settings
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key-not-real", raising=False)


def payload_texts(kw):
    out = [kw["system"]] if isinstance(kw.get("system"), str) else []
    for msg in kw["messages"]:
        content = msg["content"]
        if isinstance(content, str):
            out.append(content)
            continue
        for block in content:
            assert block["type"] in ("text", "image"), f"unexpected block type {block['type']}"
            if block["type"] == "text":
                out.append(block["text"])
    return out


def payload_images(kw):
    out = []
    for msg in kw["messages"]:
        if isinstance(msg["content"], list):
            for block in msg["content"]:
                if block["type"] == "image":
                    assert block["source"]["type"] == "base64" and block["source"]["media_type"] == "image/png"
                    out.append(base64.standard_b64decode(block["source"]["data"]))
    return out


def assert_payload_clean(kw, *, ocr_images=False):
    """No seeded value in any text block; with OCR, none readable in any image."""
    texts = payload_texts(kw)
    assert texts and fx.leaks_in("\n".join(texts)) == []
    assert "[CHILD_1]" in "\n".join(texts)
    images = payload_images(kw)
    assert images, "the AI still needs the (redacted) page images"
    if ocr_images:
        for png in images:
            assert fx.leaks_in(fx.ocr_text(png)) == []
    return texts, images


def label_after(texts, anchor, kind):
    m = re.search(re.escape(anchor) + r"[^\[\n]*(\[" + kind + r"_\d+\])", "\n".join(texts))
    return m.group(1) if m else None


def custody_answer(kw):
    """A model answer that, as instructed, uses the labels it was shown."""
    texts = payload_texts(kw)
    joined = "\n".join(texts[1:])
    petitioner = "[PETITIONER]" if "[PETITIONER]" in joined else "[PARENT_A]"
    respondent = "[RESPONDENT]" if "[RESPONDENT]" in joined else "[PARENT_B]"
    supervisor = label_after(texts, "supervised by ", "OTHER_PERSON")
    return {
        "form_type": "FL-311", "form_state": "CA", "case_number": "[CASE_NUMBER]",
        "petitioner_name": petitioner, "respondent_name": respondent,
        "children": [{"name": "[CHILD_1]", "birth_date": "[DOB_CHILD_1]", "age": 6},
                     {"name": "[CHILD_2]", "birth_date": "[DOB_CHILD_2]", "age": 4}],
        "physical_custody": "petitioner", "legal_custody": "joint",
        "visitation_schedules": [{
            "parent": "respondent", "schedule_type": "weekend",
            "weekends": [{"weekend_number": "1st, 3rd and 5th", "start_day": "Friday", "end_day": "Sunday",
                          "start_time": "6:00 PM", "end_time": "6:00 PM"}]}],
        "exchange_rules": {"exchange_start_address": label_after(texts, "will be at: ", "ADDRESS")},
        "supervised_visitation": {"required": True, "supervised_parent": "respondent",
                                  "supervisor_name": supervisor},
        "other_provisions": "[CHILD_1] continues weekly therapy. Ask [OTHER_PERSON_99] about camp.",
        "extraction_confidence": 0.88, "fields_needing_review": ["holiday_schedule"],
    }


# What the pipeline stored for this document before redaction existed (the
# values as written in the document), plus the review flag for the made-up label.
EXPECTED = {
    "case_number": "24FL01234",
    "children": [{"name": "Emma Rose Doe", "birth_date": "2018-03-03", "age": 6},
                 {"name": "Liam James Doe", "birth_date": "2020-12-25", "age": 4}],
    "exchange_start": "100 Main Street, Springfield, CA 94016",
    "supervisor": "Karen Okafor",
    "other_provisions": "Emma Rose Doe continues weekly therapy. Ask [OTHER_PERSON_99] about camp.",
    "review": ["holiday_schedule", "other_provisions"],
}


def assert_rehydrated(data):
    assert data["case_number"] == EXPECTED["case_number"]
    assert data["petitioner_name"].lower() == "jane q. doe" and data["respondent_name"].lower() == "john r. doe"
    assert data["children"] == EXPECTED["children"]
    assert data["exchange_rules"]["exchange_start_address"] == EXPECTED["exchange_start"]
    assert data["supervised_visitation"]["supervisor_name"] == EXPECTED["supervisor"]
    assert data["other_provisions"] == EXPECTED["other_provisions"]
    assert data["fields_needing_review"] == EXPECTED["review"]


@pytest.fixture
def llm(monkeypatch):
    """Intercept app.core.llm's client (the custody extraction paths)."""
    from app.core import ai_clients

    rec = Recorder(custody_answer, is_async=True)
    monkeypatch.setattr(ai_clients, "get_async_anthropic", lambda: rec)
    monkeypatch.setattr(ai_clients, "get_anthropic", lambda: pytest.fail("sync client must not be used here"))
    return rec


@pytest.fixture
def svc():
    return CustodyExtractionService.__new__(CustodyExtractionService)


# ----------------------------------------------- redacted artefacts (no OCR)

SECRETS_311 = ["JANE Q. DOE", "JOHN R. DOE", "Emma Rose Doe", "Liam James Doe", "03/03/2018", "12/25/2020",
               fx.CASE_NUMBER, fx.ATTORNEY, fx.BAR_NUMBER, fx.FIRM, "500 Capitol Mall", "(916) 555-0177",
               "mbell@bellfamilylaw.example", "100 Main Street", "Alan Whitmore", "Karen Okafor", "Jane Q. Doe"]


@pytest.mark.parametrize("builder, secrets", [
    (fx.fl311_pdf, SECRETS_311),
    (fx.fl300_pdf, ["JANE Q. DOE", "John R. Doe", "March 3, 2018", "742 Evergreen Terrace", "(415) 555-0134",
                    "jane.doe@example.com", "07/14/1985", fx.SSN, "1600 Pennsylvania Avenue", "510-555-0199",
                    "jrdoe83@example.net", "11/02/1983", "Patricia Alvarez", fx.CASE_NUMBER]),
    (fx.order_pdf, ["Jane Q. Doe", "John R. Doe", "Emma Rose Doe", "Liam James Doe", "March 3, 2018",
                    "Marcus T. Bell", "Patricia Alvarez", "Alan Whitmore", "Karen Okafor", fx.CASE_NUMBER,
                    "(415) 555-0134", "510-555-0199", "100 Main Street"]),
])
@pytest.mark.parametrize("with_family", [True, False])
def test_digital_pdf_text_is_removed_and_every_secret_rectangle_is_black(monkeypatch, builder, secrets, with_family):
    pdf = builder()
    src = fitz.open(stream=pdf, filetype="pdf")
    rects = [r for s in secrets for r in src[0].search_for(s)]
    assert len(rects) >= len(secrets)
    src.close()

    left_in_pdf = []
    real_render = pages.render_png
    monkeypatch.setattr(pages, "render_png", lambda page: left_in_pdf.append(page.get_text()) or real_render(page))
    monkeypatch.setattr(pages, "stamp_labels", lambda page, boxes: None)  # plain black boxes for the pixel check

    result = redact_documents([(pdf, PDF)], fx.family() if with_family else None)
    doc = result.documents[0]
    assert doc.page_kinds == ["text"]
    assert fx.leaks_in(doc.text()) == []
    assert fx.leaks_in("\n".join(left_in_pdf)) == [], "text is still inside the redacted PDF"

    img = Image.open(io.BytesIO(doc.images[0])).convert("L")
    zoom = img.width / 595.0
    for r in rects:
        box = (int((r.x0 + 1) * zoom), int((r.y0 + 2) * zoom), int((r.x1 - 1) * zoom), int((r.y1 - 2) * zoom))
        crop = img.crop(box)
        assert crop.getextrema()[1] < 40, f"a seeded value's rectangle is not covered: {r}"
    # the form itself is still readable: the page is mostly not black
    hist = img.histogram()
    assert sum(hist[:40]) / (img.width * img.height) < 0.2


def test_checkboxes_and_schedule_survive_in_the_image(monkeypatch):
    """Redaction must not eat what the AI needs: unticked/ticked boxes stay visible."""
    result = redact_documents([(fx.fl311_pdf(), PDF)], fx.family())
    img = Image.open(io.BytesIO(result.documents[0].images[0])).convert("L")
    zoom = img.width / 595.0
    ticked = img.crop(tuple(int(v * zoom) for v in (218, 370, 226, 378)))
    empty = img.crop(tuple(int(v * zoom) for v in (298, 370, 306, 378)))
    dark = lambda im: sum(im.histogram()[:100]) / (im.width * im.height)  # noqa: E731
    assert 0.2 < dark(ticked) < 0.9 and dark(empty) < dark(ticked)
    text = result.documents[0].text()
    assert "The 1st, 3rd and 5th weekends of the month from Friday at 6:00 PM to Sunday at 6:00 PM." in text
    assert "BRANCH NAME: William R. Ridgeway Family Relations Courthouse" in text
    assert "COUNTY OF SACRAMENTO" in text and "$650 per month" in text


def test_labels_are_shared_across_the_fl300_fl311_pair():
    result = redact_documents([(fx.fl300_pdf(), PDF), (fx.fl311_pdf(), PDF)], None)
    one, two = (d.text() for d in result.documents)
    for label in ("[PETITIONER]", "[RESPONDENT]", "[CHILD_1]", "[CHILD_2]", "[DOB_CHILD_1]", "[CASE_NUMBER]",
                  "[ATTORNEY_1]"):
        assert label in one and label in two, label
    assert result.labels.get("[DOB_CHILD_1]").iso == "2018-03-03"  # "March 3, 2018" and "03/03/2018" are one value
    assert "[CHILD_3]" not in one + two and "[CASE_NUMBER_2]" not in one + two


# ------------------------------------------------ call site 1+2: custody upload

@pytest.mark.asyncio
@pytest.mark.parametrize("builder", [fx.fl311_pdf, fx.order_pdf])
async def test_extract_document_sends_only_redacted_content(llm, svc, builder):
    extraction, data = await svc.extract_document(builder(), PDF, known=fx.family())
    assert len(llm.calls) == 1
    assert_payload_clean(llm.calls[0], ocr_images=ocr_available())
    assert "PRIVACY LABELS" in llm.calls[0]["system"]
    assert "Maintain exact names" not in llm.calls[0]["system"]
    assert data["children"] == EXPECTED["children"] and extraction.case_number == "24FL01234"
    assert extraction.children[0].birth_date == date(2018, 3, 3)


@pytest.mark.asyncio
async def test_extract_document_rehydrates_to_the_values_the_old_pipeline_stored(llm, svc):
    _extraction, data = await svc.extract_document(fx.fl311_pdf(), PDF, known=fx.family())
    assert_rehydrated(data)


@pytest.mark.asyncio
async def test_extract_document_without_any_known_family(llm, svc):
    """Court-portal style: nothing known, so patterns + context must carry it."""
    _extraction, data = await svc.extract_document(fx.fl311_pdf(), PDF, known=None)
    assert_payload_clean(llm.calls[0])
    assert_rehydrated(data)


@needs_ocr
@pytest.mark.asyncio
@pytest.mark.parametrize("builder", [fx.fl311_pdf, fx.fl300_pdf, fx.order_pdf])
async def test_scanned_pdf_sends_only_redacted_content(llm, svc, builder):
    await svc.extract_document(fx.scanned(builder()), PDF, known=fx.family())
    assert_payload_clean(llm.calls[0], ocr_images=True)


@needs_ocr
@pytest.mark.asyncio
@pytest.mark.parametrize("fmt, mime", [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")])
async def test_image_upload_sends_only_redacted_content(llm, svc, fmt, mime):
    buf = io.BytesIO()
    Image.open(io.BytesIO(fx.page_png(fx.fl311_pdf()))).convert("RGB").save(buf, format=fmt, quality=92)
    _extraction, data = await svc.extract_document(buf.getvalue(), mime, known=fx.family())
    _texts, images = assert_payload_clean(llm.calls[0], ocr_images=True)
    assert len(images) == 1 and images[0] != buf.getvalue()  # never the uploaded bytes
    assert data["children"] == EXPECTED["children"]


@needs_ocr
@pytest.mark.asyncio
async def test_scanned_document_with_no_known_family(llm, svc):
    await svc.extract_document(fx.scanned(fx.fl311_pdf()), PDF, known=None)
    assert_payload_clean(llm.calls[0], ocr_images=True)


@pytest.mark.asyncio
async def test_word_upload_sends_only_redacted_text(llm, svc):
    from docx import Document

    d = Document()
    for line in fx.ORDER_TEXT:
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    await svc.extract_document(buf.getvalue(), mime, known=fx.family())
    texts = payload_texts(llm.calls[0])
    assert fx.leaks_in("\n".join(texts)) == [] and "[CHILD_1]" in "\n".join(texts)
    assert payload_images(llm.calls[0]) == []


# -------------------------------------------- database-backed flows (SQLite)

@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    jane = User(id=new_id(), supabase_id=new_id(), email="jane.doe@example.com", first_name="Jane",
                last_name="Doe", phone="(415) 555-0134", is_active=True)
    john = User(id=new_id(), supabase_id=new_id(), email="jrdoe83@example.net", first_name="John",
                last_name="Doe", phone="510-555-0199", is_active=True)
    fam = make_family(jane, john)
    fam.timezone = "America/Los_Angeles"
    fam.default_exchange_location = "100 Main Street, Springfield"
    profile = UserProfile(id=new_id(), user_id=jane.id, first_name="Jane", last_name="Doe",
                          address_line1="742 Evergreen Terrace", city="Springfield", state="CA", zip_code="94016")
    emma = Child(id=new_id(), family_file_id=fam.id, first_name="Emma", middle_name="Rose", last_name="Doe",
                 date_of_birth=date(2018, 3, 3), status="active", therapist_name="Dr. Alan Whitmore")
    liam = Child(id=new_id(), family_file_id=fam.id, first_name="Liam", middle_name="James", last_name="Doe",
                 date_of_birth=date(2020, 12, 25), status="active")
    case = Case(id=new_id(), case_name="Doe v. Doe", case_number=fx.CASE_NUMBER, state="CA", family_file_id=fam.id)
    parts = [CaseParticipant(id=new_id(), case_id=case.id, user_id=jane.id, role="petitioner", parent_type="mother"),
             CaseParticipant(id=new_id(), case_id=case.id, user_id=john.id, role="respondent", parent_type="father")]
    db.add_all([jane, john, fam, profile, emma, liam, case, *parts])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)

    @asynccontextmanager
    async def same_session():
        yield db

    import app.core.database as database
    monkeypatch.setattr(database, "AsyncSessionLocal", same_session)

    async def no_storage(**kw):
        raise RuntimeError("storage offline in tests")

    from app.services import storage
    monkeypatch.setattr(storage.storage_service, "upload_file", no_storage)

    api = FastAPI()
    api.include_router(schedule_v2.router, prefix="/s")

    async def _db():
        yield db

    api.dependency_overrides[get_db] = _db
    api.dependency_overrides[get_current_user] = lambda: jane
    client = AsyncClient(transport=ASGITransport(app=api), base_url="http://t")
    yield SimpleNamespace(db=db, jane=jane, john=john, fam=fam, case=case, c=client)
    await client.aclose()
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_known_values_are_loaded_from_the_family(ctx):
    known = await known_for_family_file(ctx.db, ctx.fam.id)
    assert [(p.first, p.last) for p in known.parents] == [("Jane", "Doe"), ("John", "Doe")]
    assert [(c.first, c.middle, c.dob) for c in known.children] == [
        ("Emma", "Rose", date(2018, 3, 3)), ("Liam", "James", date(2020, 12, 25))]
    assert known.parents[0].emails == ["jane.doe@example.com"] and known.parents[1].phones == ["510-555-0199"]
    assert "742 Evergreen Terrace" in known.parents[0].addresses
    assert "100 Main Street, Springfield" in known.addresses
    assert [o.full for o in known.others] == ["Dr. Alan Whitmore"]


@pytest.mark.asyncio
async def test_parent_upload_end_to_end(ctx, llm):
    """POST the file like the app does; inspect the payload; read back what was stored."""
    r = await ctx.c.post(f"/s/family-files/{ctx.fam.id}/court-orders",
                         files={"file": ("order.pdf", fx.fl311_pdf(), PDF)})
    assert r.status_code == 200, r.text
    assert len(llm.calls) == 1
    assert_payload_clean(llm.calls[0])

    review = (await ctx.c.get(f"/s/court-orders/{r.json()['upload_id']}")).json()
    assert review["status"] == "completed", review
    assert_rehydrated(review["extraction"])
    assert review["proposed_rules"]["pattern"] == "primary_with_visits"  # downstream mapping still works


@pytest.mark.asyncio
async def test_court_portal_upload_end_to_end(ctx, llm):
    """extract_from_pdf (court-portal custody agreement upload) with the case's known values."""
    service = CustodyExtractionService(ctx.db)
    upload = await service.create_upload(
        case_id=ctx.case.id, uploaded_by="pro-1", uploaded_by_type="court_professional",
        filename="order.pdf", file_url="", file_size=1, file_hash="0" * 64)
    order, confidence = await service.extract_from_pdf(upload.id, fx.order_pdf())
    assert len(llm.calls) == 1
    assert_payload_clean(llm.calls[0])
    assert "PRIVACY LABELS" in llm.calls[0]["system"]

    from sqlalchemy import select
    stored = (await ctx.db.execute(select(AgreementUpload).where(AgreementUpload.id == upload.id))).scalar_one()
    assert stored.extraction_status == "completed" and float(confidence) == 0.88
    assert stored.raw_extracted_json["children"] == EXPECTED["children"]
    assert order.court_case_number == "24FL01234"
    kids = (await ctx.db.execute(select(CustodyOrderChild).order_by(CustodyOrderChild.child_name))).scalars().all()
    assert [(k.child_name, k.birth_date) for k in kids] == [
        ("Emma Rose Doe", date(2018, 3, 3)), ("Liam James Doe", date(2020, 12, 25))]
    assert order.requires_review  # the made-up label was flagged


# ------------------------------------------------------------ fail closed

@pytest.mark.asyncio
async def test_no_ocr_means_a_scan_is_never_sent(ctx, llm, monkeypatch, caplog):
    """Always runs: a scan + no local OCR -> nothing leaves, and the parent is told why."""
    monkeypatch.setattr(pages, "find_tessdata", lambda: None)
    caplog.set_level(logging.DEBUG)
    r = await ctx.c.post(f"/s/family-files/{ctx.fam.id}/court-orders",
                         files={"file": ("scan.pdf", fx.scanned(fx.fl311_pdf()), PDF)})
    assert r.status_code == 200, r.text
    assert llm.calls == []
    review = (await ctx.c.get(f"/s/court-orders/{r.json()['upload_id']}")).json()
    assert review["status"] == "failed" and BY_HAND in review["error"] and "scan" in review["error"]
    assert review["extraction"] is None
    assert "ocr_not_installed" in caplog.text and fx.leaks_in(caplog.text) == []

    with pytest.raises(OcrUnavailableError):
        redact_documents([(fx.page_png(fx.fl311_pdf()), "image/png")], fx.family())


@pytest.mark.asyncio
async def test_a_mixed_document_with_one_scanned_page_is_not_sent_without_ocr(llm, svc, monkeypatch):
    monkeypatch.setattr(pages, "find_tessdata", lambda: None)
    doc = fitz.open(stream=fx.fl311_pdf(), filetype="pdf")
    doc.insert_pdf(fitz.open(stream=fx.scanned(fx.order_pdf()), filetype="pdf"))
    with pytest.raises(UnreadableDocumentError):
        await svc.extract_document(doc.tobytes(), PDF, known=fx.family())
    assert llm.calls == []


@needs_ocr
@pytest.mark.asyncio
async def test_unreadable_scan_is_never_sent(ctx, llm):
    r = await ctx.c.post(f"/s/family-files/{ctx.fam.id}/court-orders",
                         files={"file": ("scan.pdf", fx.scribble_pdf(), PDF)})
    assert llm.calls == []
    review = (await ctx.c.get(f"/s/court-orders/{r.json()['upload_id']}")).json()
    assert review["status"] == "failed" and BY_HAND in review["error"]


@needs_ocr
def test_handwriting_on_a_printed_scan_is_covered():
    """Ink the OCR did not turn into words (a signature, a handwritten note) is blacked out."""
    import math

    doc = fitz.open(stream=fx.fl311_pdf(), filetype="pdf")
    pts = [fitz.Point(300 + i * 3, 672 + 9 * math.sin(i * 0.7) + 5 * math.sin(i * 1.9)) for i in range(70)]
    doc[0].draw_polyline(pts, color=(0, 0, 0), width=1.3)
    result = redact_documents([(fx.scanned(doc.tobytes()), PDF)], fx.family())
    assert result.stats["UNREAD_REGION"] + result.stats["ILLEGIBLE"] >= 1
    img = Image.open(io.BytesIO(result.documents[0].images[0])).convert("L")
    zoom = img.width / 595.0
    crop = img.crop(tuple(int(v * zoom) for v in (330, 668, 480, 676)))
    assert sum(crop.histogram()[:40]) / (crop.width * crop.height) > 0.95


@pytest.mark.asyncio
async def test_planted_miss_is_caught_before_sending(ctx, llm, monkeypatch):
    """Simulate a detector bug: the outbound check must stop the request."""
    from app.services.doc_redaction import pipeline

    monkeypatch.setattr(pipeline, "context_hits", lambda page, doc=0: [])
    monkeypatch.setattr(pipeline, "pattern_hits", lambda page, doc=0: [])
    r = await ctx.c.post(f"/s/family-files/{ctx.fam.id}/court-orders",
                         files={"file": ("order.pdf", fx.fl300_pdf(), PDF)})
    assert llm.calls == []
    review = (await ctx.c.get(f"/s/court-orders/{r.json()['upload_id']}")).json()
    assert review["status"] == "failed" and BY_HAND in review["error"]
    assert fx.leaks_in(review["error"]) == []


@pytest.mark.asyncio
async def test_text_left_inside_the_redacted_pdf_is_caught(llm, svc, monkeypatch):
    """If the boxes were drawn but the text underneath survived, nothing is sent."""
    def paint_only(page, rects):
        shape = page.new_shape()
        for r in rects:
            shape.draw_rect(fitz.Rect(r))
        shape.finish(color=(0, 0, 0), fill=(0, 0, 0))
        shape.commit()

    monkeypatch.setattr(pages, "black_out", paint_only)
    with pytest.raises(OutboundLeakError) as err:
        await svc.extract_document(fx.fl311_pdf(), PDF, known=fx.family())
    assert err.value.reason == "redacted_pdf_check" and llm.calls == []


@pytest.mark.asyncio
async def test_turning_redaction_off_turns_ai_reading_off(llm, svc, monkeypatch):
    """There is no "send it unredacted" mode."""
    monkeypatch.setattr(settings, "DOC_REDACTION_ENABLED", False)
    with pytest.raises(RedactionDisabledError) as err:
        await svc.extract_document(fx.fl311_pdf(), PDF, known=fx.family())
    assert BY_HAND in str(err.value) and llm.calls == []
    with pytest.raises(RedactionDisabledError):
        await court_form_extraction.extract_case_forms(fx.fl300_pdf(), fx.fl311_pdf())


def test_setting_defaults_on_and_there_is_no_bypass_setting():
    from app.core.config import Settings

    assert Settings.model_fields["DOC_REDACTION_ENABLED"].default is True
    assert not [name for name in Settings.model_fields
                if "REDACT" in name and name != "DOC_REDACTION_ENABLED"]


# ------------------------------------------------ call site 3: FL-300 + FL-311

def forms_answer(kw):
    texts = payload_texts(kw)
    return {
        "case_number": "[CASE_NUMBER]", "court_county": "Sacramento", "filing_date": None,
        "petitioner_name": "[PETITIONER]", "petitioner_email": label_after(texts, "; email ", "EMAIL"),
        "petitioner_address": label_after(texts, "Petitioner's contact details: ", "ADDRESS"),
        "respondent_name": "[RESPONDENT]", "respondent_email": None,
        "respondent_address": label_after(texts, "Respondent's contact details: ", "ADDRESS"),
        "children": [{"name": "[CHILD_1]", "date_of_birth": "[DOB_CHILD_1]", "age": 6},
                     {"name": "[CHILD_2]", "date_of_birth": "[DOB_CHILD_2]", "age": 4},
                     {"name": "[CHILD_3]", "date_of_birth": "[DOB_CHILD_3]", "age": None}],
        "legal_custody_request": "Joint legal custody", "physical_custody_request": "Primary to [PETITIONER]",
        "visitation_schedule": "1st, 3rd and 5th weekends, Friday 6:00 PM to Sunday 6:00 PM",
        "additional_requests": None,
    }


@pytest.fixture
def forms_client(monkeypatch):
    from app.core import ai_clients

    rec = Recorder(forms_answer, is_async=False)
    monkeypatch.setattr(ai_clients, "get_anthropic", lambda: rec)
    return rec


@pytest.mark.asyncio
async def test_fl300_fl311_pair_sends_no_pdf_and_no_personal_details(forms_client):
    data = await court_form_extraction.extract_case_forms(fx.fl300_pdf(), fx.fl311_pdf())
    assert len(forms_client.calls) == 1
    kw = forms_client.calls[0]
    blocks = kw["messages"][0]["content"]
    assert not [b for b in blocks if b["type"] == "document"], "raw PDFs must never be sent"
    _texts, images = assert_payload_clean(kw, ocr_images=ocr_available())
    assert len(images) == 2
    raw = json.dumps(kw["messages"])
    for pdf in (fx.fl300_pdf(), fx.fl311_pdf()):
        assert base64.standard_b64encode(pdf).decode()[:200] not in raw

    assert data["case_number"] == "24FL01234"
    assert data["petitioner_name"] == "JANE Q. DOE" and data["respondent_name"] == "JOHN R. DOE"
    assert data["petitioner_email"] == "jane.doe@example.com"
    assert data["petitioner_address"] == "742 Evergreen Terrace, Springfield, CA 94016"
    assert data["respondent_address"] == "1600 Pennsylvania Avenue Apt 4B, Oakland, CA 94607"
    assert data["children"][:2] == [{"name": "Emma Rose Doe", "date_of_birth": "2018-03-03", "age": 6},
                                    {"name": "Liam James Doe", "date_of_birth": "2020-12-25", "age": 4}]
    assert data["children"][2] == {"name": "[CHILD_3]", "date_of_birth": None, "age": None}  # invented -> flagged
    assert data["physical_custody_request"] == "Primary to JANE Q. DOE"
    assert data["fields_needing_review"] == ["children"]


@pytest_asyncio.fixture
async def court_api(monkeypatch):
    from app.api.v1.endpoints import court

    api = FastAPI()
    api.include_router(court.router, prefix="/court")
    api.dependency_overrides[court.require_court_access] = lambda: None

    async def _db():
        yield None

    api.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=api), base_url="http://t")
    yield client
    await client.aclose()


@pytest.mark.asyncio
async def test_forms_endpoint_happy_path(court_api, forms_client):
    r = await court_api.post("/court/cases/extract-from-forms", files={
        "fl300": ("fl300.pdf", fx.fl300_pdf(), PDF), "fl311": ("fl311.pdf", fx.fl311_pdf(), PDF)})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["success"] and body["extraction_method"] == "aria"
    assert body["data"]["children"][0] == {"name": "Emma Rose Doe", "date_of_birth": "2018-03-03", "age": 6}
    assert_payload_clean(forms_client.calls[0])


@pytest.mark.asyncio
async def test_forms_endpoint_fails_closed_on_a_scan_without_ocr(court_api, forms_client, monkeypatch):
    monkeypatch.setattr(pages, "find_tessdata", lambda: None)
    r = await court_api.post("/court/cases/extract-from-forms", files={
        "fl300": ("fl300.pdf", fx.scanned(fx.fl300_pdf()), PDF), "fl311": ("fl311.pdf", fx.fl311_pdf(), PDF)})
    assert r.status_code == 200, r.text
    body = r.json()
    assert forms_client.calls == []  # not even the readable form is sent
    assert body["success"] is False and body["extraction_method"] == "manual"
    assert BY_HAND in body["error"] and "scan" in body["error"]


@pytest.mark.asyncio
async def test_forms_endpoint_keeps_the_local_acroform_fallback(court_api, forms_client, monkeypatch):
    """When the AI step is refused, fillable-PDF fields are still read locally."""
    monkeypatch.setattr(settings, "DOC_REDACTION_ENABLED", False)
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "FL-300 REQUEST FOR ORDER (fillable)")
    for name, value, y in [("FL-300[0].Page1[0].TitlePartyName[0].Petitioner_1_ft[0]", "Jane Q. Doe", 100),
                           ("FL-300[0].Page1[0].TitlePartyName[0].Respondent_ft[0]", "John R. Doe", 130),
                           ("FL-300[0].Page1[0].CaseNumber[0].CaseNumber_ft[0]", fx.CASE_NUMBER, 160)]:
        w = fitz.Widget()
        w.field_name, w.field_type, w.field_value = name, fitz.PDF_WIDGET_TYPE_TEXT, value
        w.rect = fitz.Rect(72, y, 300, y + 18)
        page.add_widget(w)
    r = await court_api.post("/court/cases/extract-from-forms", files={"fl300": ("fl300.pdf", doc.tobytes(), PDF)})
    body = r.json()
    assert forms_client.calls == []
    assert body["success"] and body["extraction_method"] == "pdf_fields"
    assert body["data"]["petitioner_name"] == "Jane Q. Doe" and body["data"]["case_number"] == fx.CASE_NUMBER
    assert "turned off" in body["notice"]


def test_filled_form_fields_are_redacted_too():
    """Values typed into a fillable PDF live in widgets, not in the page text: they must be found and removed."""
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "PETITIONER:", fontsize=11)
    page.insert_text((72, 100), "Child's name:", fontsize=11)
    page.insert_text((72, 128), "Visitation: every Wednesday from 3:00 PM to 8:00 PM", fontsize=11)
    for name, value, y in [("pet", "Jane Q. Doe", 58), ("kid", "Emma Rose Doe", 86)]:
        w = fitz.Widget()
        w.field_name, w.field_type, w.field_value = name, fitz.PDF_WIDGET_TYPE_TEXT, value
        w.rect = fitz.Rect(160, y, 400, y + 18)
        w.text_fontsize = 11
        page.add_widget(w)
    result = redact_documents([(doc.tobytes(), PDF)], fx.family())
    text = result.documents[0].text()
    assert fx.leaks_in(text) == [] and "[CHILD_1]" in text and "every Wednesday from 3:00 PM" in text
    if ocr_available():
        assert fx.leaks_in(fx.ocr_text(result.documents[0].images[0])) == []
