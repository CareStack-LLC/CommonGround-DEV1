"""Professional portal IDOR: a self-onboarded professional with no case
assignment must not read any family's data.

Regression: anyone can create a ProfessionalProfile, after which
`GET /professional/cases/{ff}/locks`, `GET /professional/ocr/documents?family_file_id=`
and `GET /professional/templates/{id}/preview?family_file_id=` (plus the OCR
document / agreement-lock routes keyed by object id) served any family.
"""

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import professional
from app.core.database import get_db
from app.core.security import create_access_token
from app.models.agreement import Agreement
from app.models.professional import (
    AssignmentStatus,
    CaseAssignment,
    FieldLock,
    Firm,
    FirmMembership,
    FirmTemplate,
    OCRDocument,
    ProfessionalProfile,
)


@pytest.fixture(autouse=True)
def _no_redis(monkeypatch):
    import app.core.redis_client as rc

    async def _none():
        return None

    monkeypatch.setattr(rc, "get_redis", _none)


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()

    pa, pb = make_user("pa"), make_user("pb")
    fam = make_family(pa, pb)
    pro_user, stranger_user = make_user("pro"), make_user("stranger")
    pro = ProfessionalProfile(id=new_id(), user_id=pro_user.id, professional_type="attorney")
    stranger = ProfessionalProfile(id=new_id(), user_id=stranger_user.id, professional_type="attorney")
    firm = Firm(id=new_id(), name="Firm", slug=f"f-{new_id()[:8]}", firm_type="law_firm",
                email="f@test.com", created_by=pro_user.id)
    other_firm = Firm(id=new_id(), name="Other", slug=f"o-{new_id()[:8]}", firm_type="law_firm",
                      email="o@test.com", created_by=stranger_user.id)
    memberships = [
        FirmMembership(id=new_id(), professional_id=pro.id, firm_id=firm.id, status="active"),
        FirmMembership(id=new_id(), professional_id=stranger.id, firm_id=firm.id, status="active"),
        FirmMembership(id=new_id(), professional_id=stranger.id, firm_id=other_firm.id, status="active"),
    ]
    assignment = CaseAssignment(
        id=new_id(), professional_id=pro.id, firm_id=firm.id, family_file_id=fam.id,
        assignment_role="lead_attorney", representing="parent_a",
        access_scopes=["agreement"], status=AssignmentStatus.ACTIVE.value,
    )
    agreement = Agreement(id=new_id(), family_file_id=fam.id, title="Order")
    lock = FieldLock(id=new_id(), family_file_id=fam.id, agreement_id=agreement.id,
                     locked_by_professional_id=pro.id, field_path="custody.legal",
                     case_number="123", is_locked=True)
    doc = OCRDocument(id=new_id(), family_file_id=fam.id, uploaded_by_id=pro.id,
                      file_url="https://x/doc.pdf", original_filename="order.pdf",
                      extraction_status="completed")
    tpl = FirmTemplate(id=new_id(), firm_id=firm.id, created_by=pro_user.id, name="T",
                       template_type="email", content={"body": "Hi {{parent_a_name}}"},
                       is_active=True, is_current=True, version=1)
    other_tpl = FirmTemplate(id=new_id(), firm_id=other_firm.id, created_by=stranger_user.id,
                             name="O", template_type="email", content={"body": "x"},
                             is_active=True, is_current=True, version=1)

    db.add_all([pa, pb, pro_user, stranger_user])
    await db.flush()
    db.add_all([fam, pro, stranger, firm, other_firm])
    await db.flush()
    db.add_all([*memberships, assignment, agreement])
    await db.flush()
    db.add_all([lock, doc, tpl, other_tpl])
    await db.commit()

    app = FastAPI()
    app.include_router(professional.router, prefix="/api/v1/professional")

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://t")
    yield {
        "client": client, "db": db, "fam": fam, "lock": lock, "doc": doc, "tpl": tpl,
        "other_tpl": other_tpl, "agreement": agreement, "assignment": assignment,
        "tokens": {
            "pro": create_access_token({"sub": pro_user.id}),
            "stranger": create_access_token({"sub": stranger_user.id}),
        },
    }
    await client.aclose()
    await db.close()
    await engine.dispose()


def _h(ctx, who):
    return {"Authorization": f"Bearer {ctx['tokens'][who]}"}


def _reads(ctx):
    ff = ctx["fam"].id
    return [
        f"/api/v1/professional/cases/{ff}/locks",
        f"/api/v1/professional/ocr/documents?family_file_id={ff}",
        f"/api/v1/professional/templates/{ctx['tpl'].id}/preview?family_file_id={ff}",
        f"/api/v1/professional/ocr/documents/{ctx['doc'].id}",
        f"/api/v1/professional/agreements/{ctx['agreement'].id}/locks",
    ]


@pytest.mark.asyncio
async def test_unassigned_professional_is_denied(ctx):
    for url in _reads(ctx):
        r = await ctx["client"].get(url, headers=_h(ctx, "stranger"))
        assert r.status_code == 403, (url, r.status_code, r.text)


@pytest.mark.asyncio
async def test_assigned_professional_is_allowed(ctx):
    for url in _reads(ctx):
        r = await ctx["client"].get(url, headers=_h(ctx, "pro"))
        assert r.status_code == 200, (url, r.status_code, r.text)
    r = await ctx["client"].get(_reads(ctx)[0], headers=_h(ctx, "pro"))
    assert r.json()["total"] == 1


@pytest.mark.asyncio
async def test_inactive_assignment_is_denied(ctx):
    ctx["assignment"].status = AssignmentStatus.COMPLETED.value if hasattr(
        AssignmentStatus, "COMPLETED") else "withdrawn"
    await ctx["db"].commit()
    r = await ctx["client"].get(_reads(ctx)[0], headers=_h(ctx, "pro"))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_template_preview_requires_template_of_callers_firm(ctx):
    ff = ctx["fam"].id
    r = await ctx["client"].get(
        f"/api/v1/professional/templates/{ctx['other_tpl'].id}/preview?family_file_id={ff}",
        headers=_h(ctx, "pro"),
    )
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_unassigned_professional_cannot_mutate_locks_or_ocr(ctx):
    c, h = ctx["client"], _h(ctx, "stranger")
    r = await c.post(f"/api/v1/professional/locks/{ctx['lock'].id}/unlock",
                     json={"reason": "x"}, headers=h)
    assert r.status_code == 403
    r = await c.post(f"/api/v1/professional/agreements/{ctx['agreement'].id}/unlock-all",
                     json={"reason": "x"}, headers=h)
    assert r.status_code == 403
    r = await c.post(f"/api/v1/professional/ocr/documents/{ctx['doc'].id}/reject",
                     json={"reason": "x"}, headers=h)
    assert r.status_code == 403
    await ctx["db"].refresh(ctx["lock"])
    assert ctx["lock"].is_locked


@pytest.mark.asyncio
async def test_template_listing_and_creation_require_firm_membership(ctx):
    c = ctx["client"]
    other_firm_id = ctx["other_tpl"].firm_id
    r = await c.get(f"/api/v1/professional/templates?firm_id={other_firm_id}", headers=_h(ctx, "pro"))
    assert r.status_code == 403
    r = await c.post(
        f"/api/v1/professional/templates?firm_id={other_firm_id}",
        json={"name": "nn", "template_type": "email_template", "content": {"body": "b"}},
        headers=_h(ctx, "pro"),
    )
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_intake_session_cannot_target_unassigned_family(ctx):
    r = await ctx["client"].post(
        f"/api/v1/professional/intake/sessions?family_file_id={ctx['fam'].id}",
        json={"client_name": "C", "client_email": "c@test.com"},
        headers=_h(ctx, "stranger"),
    )
    assert r.status_code == 403
