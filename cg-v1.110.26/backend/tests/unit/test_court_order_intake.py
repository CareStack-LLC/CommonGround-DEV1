"""Parent court-order intake: upload -> extraction -> review -> adopt -> activation."""

from contextlib import asynccontextmanager
from datetime import date

import fitz
import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import schedule_v2
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.agreement import Agreement
from app.models.child import Child
from app.models.custody_exchange import CustodyExchangeInstance
from app.services import feature_flags
from app.services.agreement_activation import AgreementActivationService
from app.services.custody_extraction import CustodyExtractionService
from app.schemas.custody_order import CustodyOrderExtraction

FL311 = {
    "form_type": "FL-311", "form_state": "CA", "case_number": "24FL01234",
    "physical_custody": "petitioner", "legal_custody": "joint",
    "visitation_schedules": [{
        "parent": "respondent", "schedule_type": "weekend",
        "weekends": [{"weekend_number": "1st, 3rd and 5th", "start_day": "Friday",
                      "end_day": "Sunday", "start_time": "6:00 PM", "end_time": "6:00 PM"}],
    }],
    "holiday_schedule": [{"holiday_name": "Thanksgiving", "assigned_to": "alternate",
                          "odd_years_to": "respondent", "even_years_to": "petitioner"}],
    "extraction_confidence": 0.86,
}


def _pdf_bytes() -> bytes:
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "FL-311 Child Custody and Visitation Application")
    data = doc.tobytes()
    doc.close()
    return data


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b, outsider = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    fam.timezone = "America/Los_Angeles"
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="T",
                  date_of_birth=date(2018, 2, 2), status="active")
    db.add_all([a, b, outsider, fam, child])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)

    async def fake_extract(self, content, mime, known=None):
        assert mime == "application/pdf"
        assert known is not None and known.children  # the family's known values are loaded
        return CustodyOrderExtraction(**FL311), dict(FL311)

    monkeypatch.setattr(CustodyExtractionService, "extract_document", fake_extract)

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

    who = {"user": a}
    api.dependency_overrides[get_db] = _db
    api.dependency_overrides[get_current_user] = lambda: who["user"]
    client = AsyncClient(transport=ASGITransport(app=api), base_url="http://t")
    yield {"db": db, "a": a, "b": b, "outsider": outsider, "fam": fam, "c": client, "who": who}
    await client.aclose()
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_full_intake_flow(ctx):
    c, fam = ctx["c"], ctx["fam"]
    r = await c.post(f"/s/family-files/{fam.id}/court-orders",
                     files={"file": ("order.pdf", _pdf_bytes(), "application/pdf")})
    assert r.status_code == 200, r.text
    upload_id = r.json()["upload_id"]

    r = await c.get(f"/s/court-orders/{upload_id}")
    review = r.json()
    assert review["status"] == "completed", review
    assert review["proposed_rules"]["pattern"] == "primary_with_visits"
    assert review["parent_a_days_12wk"] > review["parent_b_days_12wk"] > 0

    r = await c.post(f"/s/court-orders/{upload_id}/adopt", json={"petitioner_is": "A"})
    assert r.status_code == 200, r.text
    agreement_id = r.json()["agreement_id"]

    db = ctx["db"]
    ag = (await db.execute(select(Agreement).where(Agreement.id == agreement_id))).scalar_one()
    assert ag.status == "pending_approval" and ag.court_ordered and ag.court_order_number == "24FL01234"

    # Both parents approve (normal flow) -> activation uses the stored rules.
    ag.status = "active"
    await db.commit()
    result = await AgreementActivationService(db).activate_agreement(ag, ctx["a"].id)
    assert not result.errors, result.errors
    assert result.exchanges_created > 0
    instances = (await db.execute(select(CustodyExchangeInstance))).scalars().all()
    assert len(instances) == result.exchanges_created


@pytest.mark.asyncio
async def test_rejects_other_families_and_bad_files(ctx):
    c, fam = ctx["c"], ctx["fam"]
    r = await c.post(f"/s/family-files/{fam.id}/court-orders",
                     files={"file": ("x.exe", b"MZ\x90\x00binary", "application/octet-stream")})
    assert r.status_code == 415

    r = await c.post(f"/s/family-files/{fam.id}/court-orders",
                     files={"file": ("order.pdf", _pdf_bytes(), "application/pdf")})
    upload_id = r.json()["upload_id"]

    ctx["who"]["user"] = ctx["outsider"]
    assert (await c.get(f"/s/court-orders/{upload_id}")).status_code == 404
    assert (await c.post(f"/s/court-orders/{upload_id}/adopt", json={})).status_code == 404
    r = await c.post(f"/s/family-files/{fam.id}/court-orders",
                     files={"file": ("order.pdf", _pdf_bytes(), "application/pdf")})
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_intake_requires_the_family_flag(ctx):
    await feature_flags.set_flag(ctx["db"], ctx["fam"].id, "schedule_v2", False, None)
    r = await ctx["c"].post(f"/s/family-files/{ctx['fam'].id}/court-orders",
                            files={"file": ("order.pdf", _pdf_bytes(), "application/pdf")})
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_redacted_parts_for_each_format():
    """Every format goes through redaction; raw bytes / raw PDFs are never a part."""
    from app.services.doc_redaction import DocRedactionError

    svc = CustodyExtractionService.__new__(CustodyExtractionService)
    pdf, _ = await svc._redacted_parts(_pdf_bytes(), "application/pdf")
    assert any(p["type"] == "image" and p["source"]["media_type"] == "image/png" for p in pdf)
    assert any("De-identified text" in p.get("text", "") for p in pdf)
    assert not any(p["type"] == "document" for p in pdf)
    with pytest.raises(DocRedactionError):  # an unreadable image is not sent
        await svc._redacted_parts(b"\xff\xd8\xff fake", "image/jpeg")
    with pytest.raises(ValueError):
        await svc._redacted_parts(b"x", "text/plain")


# ---------------------------------------------------------------------------
# Review screen support: list, preview, terms, re-adopt, confirmation state
# ---------------------------------------------------------------------------

TERMS = {
    "exchange_location": "Main St Police Station",
    "decision_making": "joint",
    "right_of_first_refusal": {"enabled": True, "threshold_hours": 4},
    "child_support": {"payer": "B", "amount": 650, "frequency": "monthly"},
}


async def _completed_upload(c, fam) -> str:
    r = await c.post(f"/s/family-files/{fam.id}/court-orders",
                     files={"file": ("order.pdf", _pdf_bytes(), "application/pdf")})
    assert r.status_code == 200, r.text
    return r.json()["upload_id"]


def test_extraction_accepts_new_optional_fields_and_clamps_confidence():
    old = CustodyOrderExtraction(**FL311)  # older payloads still parse
    assert old.child_support is None and old.right_of_first_refusal is None
    assert old.field_confidence == {}

    new = CustodyOrderExtraction(**{
        **FL311,
        "child_support": {"payer": "respondent", "amount": 650, "frequency": "monthly"},
        "right_of_first_refusal": {"enabled": True, "threshold_hours": 4},
        "field_confidence": {"physical_custody": 0.9, "exchange_rules": 1.7,
                             "child_support": -2, "junk": "n/a"},
    })
    assert new.child_support.amount == 650
    assert new.right_of_first_refusal.threshold_hours == 4
    assert new.field_confidence == {"physical_custody": 0.9, "exchange_rules": 1.0,
                                    "child_support": 0.0}
    assert CustodyOrderExtraction(**{**FL311, "field_confidence": None}).field_confidence == {}


@pytest.mark.asyncio
async def test_preview_from_upload_writes_nothing_and_accepts_edits(ctx):
    c, fam, db = ctx["c"], ctx["fam"], ctx["db"]
    upload_id = await _completed_upload(c, fam)

    r = await c.post(f"/s/court-orders/{upload_id}/preview", json={"petitioner_is": "A"})
    assert r.status_code == 200, r.text
    mapped = r.json()
    assert mapped["rules_origin"] == "court_order"
    assert mapped["blocks"] and mapped["parent_a_days"] > mapped["parent_b_days"]

    r = await c.post(f"/s/court-orders/{upload_id}/preview")  # no body -> mapped rules
    assert r.status_code == 200, r.text

    edited = {**mapped["rules"], "pattern": "week_on_week_off", "visits": []}
    r = await c.post(f"/s/court-orders/{upload_id}/preview?days=14", json={"rules": edited})
    assert r.status_code == 200, r.text
    assert r.json()["rules_origin"] == "request"
    assert abs(r.json()["parent_a_days"] - 7) <= 1

    assert (await db.execute(select(Agreement))).scalars().all() == []
    ctx["who"]["user"] = ctx["outsider"]
    assert (await c.post(f"/s/court-orders/{upload_id}/preview", json={})).status_code == 404


@pytest.mark.asyncio
async def test_adopt_stores_terms_and_activation_uses_location(ctx):
    c, fam, db = ctx["c"], ctx["fam"], ctx["db"]
    upload_id = await _completed_upload(c, fam)
    r = await c.post(f"/s/court-orders/{upload_id}/adopt",
                     json={"petitioner_is": "A", "terms": TERMS})
    assert r.status_code == 200, r.text
    ag = (await db.execute(select(Agreement))).scalar_one()
    stored = ag.rules["court_order_terms"]
    assert stored["source_upload_id"] == upload_id and stored["petitioner_is"] == "A"
    assert stored["child_support"]["amount"] == 650
    assert "Main St Police Station" in ag.summary and "recorded only" in ag.summary
    assert "Parent B pays $650.00 monthly" in ag.summary

    review = (await c.get(f"/s/court-orders/{upload_id}")).json()
    assert review["family_file_id"] == fam.id and review["viewer_parent"] == "A"
    ctx["who"]["user"] = ctx["b"]
    assert (await c.get(f"/s/court-orders/{upload_id}")).json()["viewer_parent"] == "B"
    ctx["who"]["user"] = ctx["a"]
    adopted = review["adopted"]
    assert adopted["agreement_id"] == ag.id and adopted["status"] == "pending_approval"
    assert adopted["parent_a_confirmed"] is False and adopted["parent_b_confirmed"] is False
    assert adopted["terms"]["decision_making"] == "joint"
    assert adopted["rules"]["pattern"] == "primary_with_visits"

    ag.status = "active"
    await db.commit()
    result = await AgreementActivationService(db).activate_agreement(ag, ctx["a"].id)
    assert not result.errors, result.errors
    from app.models.custody_exchange import CustodyExchange
    series = (await db.execute(select(CustodyExchange))).scalars().all()
    assert series and all(s.location == "Main St Police Station" for s in series)


@pytest.mark.asyncio
async def test_readopt_reuses_pending_agreement_then_409_after_confirmation(ctx):
    c, fam, db = ctx["c"], ctx["fam"], ctx["db"]
    upload_id = await _completed_upload(c, fam)
    first = (await c.post(f"/s/court-orders/{upload_id}/adopt", json={})).json()
    assert first["reused"] is False

    r = await c.post(f"/s/court-orders/{upload_id}/adopt",
                     json={"petitioner_is": "B", "terms": {"exchange_location": "School"}})
    assert r.status_code == 200, r.text
    assert r.json() == {"agreement_id": first["agreement_id"], "status": "pending_approval",
                        "reused": True}
    rows = (await db.execute(select(Agreement))).scalars().all()
    assert len(rows) == 1 and rows[0].rules["court_order_terms"]["petitioner_is"] == "B"

    rows[0].petitioner_approved = True  # parent A confirmed
    await db.commit()
    r = await c.post(f"/s/court-orders/{upload_id}/adopt", json={})
    assert r.status_code == 409
    review = (await c.get(f"/s/court-orders/{upload_id}")).json()
    assert review["adopted"]["parent_a_confirmed"] is True


@pytest.mark.asyncio
async def test_list_court_orders_links_agreements(ctx):
    c, fam = ctx["c"], ctx["fam"]
    adopted_id = await _completed_upload(c, fam)
    other_id = await _completed_upload(c, fam)
    ag_id = (await c.post(f"/s/court-orders/{adopted_id}/adopt", json={})).json()["agreement_id"]

    r = await c.get(f"/s/family-files/{fam.id}/court-orders")
    assert r.status_code == 200, r.text
    items = {i["upload_id"]: i for i in r.json()}
    assert set(items) == {adopted_id, other_id}
    assert items[adopted_id]["agreement_id"] == ag_id
    assert items[adopted_id]["agreement_status"] == "pending_approval"
    assert items[other_id]["agreement_id"] is None
    assert items[other_id]["filename"] == "order.pdf" and items[other_id]["status"] == "completed"

    ctx["who"]["user"] = ctx["outsider"]
    assert (await c.get(f"/s/family-files/{fam.id}/court-orders")).status_code == 404


@pytest.mark.asyncio
async def test_adopt_rejects_bad_terms(ctx):
    c, fam = ctx["c"], ctx["fam"]
    upload_id = await _completed_upload(c, fam)
    r = await c.post(f"/s/court-orders/{upload_id}/adopt",
                     json={"terms": {"child_support": {"amount": -5}}})
    assert r.status_code == 422
    r = await c.post(f"/s/court-orders/{upload_id}/adopt", json={"petitioner_is": "C"})
    assert r.status_code == 422
