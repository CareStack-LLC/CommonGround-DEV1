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

    async def fake_extract(self, content, mime):
        assert mime == "application/pdf"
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


def test_document_parts_for_each_format():
    svc = CustodyExtractionService.__new__(CustodyExtractionService)
    pdf = svc._document_parts(_pdf_bytes(), "application/pdf")
    assert any(p["type"] == "image_url" for p in pdf)
    assert any("Text layer" in p.get("text", "") for p in pdf)
    img = svc._document_parts(b"\xff\xd8\xff fake", "image/jpeg")
    assert img[0]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    with pytest.raises(ValueError):
        svc._document_parts(b"x", "text/plain")
