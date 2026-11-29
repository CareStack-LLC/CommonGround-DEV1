"""Court Access Mode API: no anonymous access, no cross-case access.

Regression: ~45 `/court/*` routes took no user. In production (where court
login is disabled) they still served data anonymously — e.g. `GET /court/cases`
listed every active case and `/court/parent-messages/{case_id}` returned a
family's messages. Others trusted `professional_id` / `grant_id` query params.
"""

from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import court
from app.core.database import get_db
from app.core.security import create_access_token
from app.models.case import Case, CaseParticipant
from app.models.court import CourtAccessGrant, CourtProfessional


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()

    parent, other_parent, stranger = make_user("p"), make_user("p2"), make_user("x")
    case_a = Case(id=new_id(), case_name="A", state="CA", status="active")
    case_b = Case(id=new_id(), case_name="B", state="CA", status="active")
    part = CaseParticipant(case_id=case_a.id, user_id=parent.id, role="petitioner",
                           parent_type="parent_a", is_active=True)
    pro = CourtProfessional(id=new_id(), email="gal@court.test", full_name="GAL",
                            role="gal", is_verified=True)
    grant = CourtAccessGrant(
        id=new_id(), case_id=case_a.id, professional_id=pro.id, role="gal",
        access_scope=["schedule"], authorization_type="court_order",
        expires_at=datetime.utcnow() + timedelta(days=30), status="active",
    )
    db.add_all([parent, other_parent, stranger, case_a, case_b, part, pro, grant])
    await db.commit()

    app = FastAPI()
    app.include_router(court.router, prefix="/api/v1/court")

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://t")

    tokens = {
        "parent": create_access_token({"sub": parent.id}),
        "stranger": create_access_token({"sub": stranger.id}),
        "pro": create_access_token({"sub": pro.id, "type": "court", "role": "gal"}),
    }
    yield {"client": client, "db": db, "a": case_a, "b": case_b, "pro": pro,
           "grant": grant, "tokens": tokens}
    await client.aclose()
    await db.close()
    await engine.dispose()


def _h(ctx, who):
    return {"Authorization": f"Bearer {ctx['tokens'][who]}"}


SENSITIVE = [
    "/api/v1/court/cases",
    "/api/v1/court/parent-messages/{case}",
    "/api/v1/court/clearfund/ledger/{case}",
    "/api/v1/court/events/case/{case}",
    "/api/v1/court/compliance/snapshot/{case}",
    "/api/v1/court/forms/case/{case}",
]


@pytest.mark.asyncio
@pytest.mark.parametrize("path", SENSITIVE)
async def test_anonymous_calls_are_rejected(ctx, path):
    r = await ctx["client"].get(path.format(case=ctx["a"].id))
    assert r.status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("path", SENSITIVE[1:])
async def test_parent_of_other_family_is_rejected(ctx, path):
    r = await ctx["client"].get(path.format(case=ctx["a"].id), headers=_h(ctx, "stranger"))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_professional_without_grant_for_case_is_rejected(ctx):
    r = await ctx["client"].get(
        f"/api/v1/court/clearfund/ledger/{ctx['b'].id}", headers=_h(ctx, "pro"))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_professional_id_must_match_token(ctx):
    r = await ctx["client"].get(
        f"/api/v1/court/custody-orders/case/{ctx['a'].id}",
        params={"professional_id": "someone-else", "grant_id": ctx["grant"].id},
        headers=_h(ctx, "pro"))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_grant_must_cover_the_requested_case(ctx):
    r = await ctx["client"].get(
        f"/api/v1/court/custody-orders/case/{ctx['b'].id}",
        params={"professional_id": ctx["pro"].id, "grant_id": ctx["grant"].id},
        headers=_h(ctx, "pro"))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_case_list_is_scoped_to_grants(ctx):
    r = await ctx["client"].get("/api/v1/court/cases", headers=_h(ctx, "pro"))
    assert r.status_code == 200
    assert [c["id"] for c in r.json()] == [ctx["a"].id]

    r = await ctx["client"].get("/api/v1/court/cases", headers=_h(ctx, "parent"))
    assert r.status_code == 200 and r.json() == []


@pytest.mark.asyncio
async def test_allowed_callers_pass_the_guard(ctx):
    for who in ("pro", "parent"):
        r = await ctx["client"].get(
            f"/api/v1/court/clearfund/ledger/{ctx['a'].id}", headers=_h(ctx, who))
        assert r.status_code not in (401, 403), (who, r.status_code, r.text)


@pytest.mark.asyncio
async def test_public_routes_stay_public(ctx):
    r = await ctx["client"].get("/api/v1/court/templates/events")
    assert r.status_code not in (401, 403)
    r = await ctx["client"].post(
        "/api/v1/court/login", json={"email": "x@court.test", "access_code": "000000"})
    assert r.status_code != 403  # reaches the endpoint (401 for the bad code)
