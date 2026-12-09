"""Unauthenticated leaks closed before the closed beta.

- GET /admin/bugs/current served live Sentry issues to anyone.
- GET /demo/corpus/export|stats dumped logged demo-chat text to anyone.
- /intake/sessions/{uuid}/start|message|parent-summary|confirm worked with no
  auth (duplicates of the secret-token /intake/access/{token}/* routes).
- /court/login accepted the demo code "123456" and auto-created a VERIFIED
  court professional for any email.
- startup granted super_admin to four hardcoded emails.
- /docs, /redoc, /openapi.json were public in production.
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.security._fixtures import make_session, make_user

from app.core.database import get_db
from app.core.security import create_access_token

BACKEND = Path(__file__).resolve().parents[2]


@pytest.fixture(autouse=True)
def _no_redis(monkeypatch):
    import app.core.redis_client as rc

    async def _none():
        return None

    monkeypatch.setattr(rc, "get_redis", _none)


@pytest_asyncio.fixture
async def ctx():
    from app.api.v1.endpoints import admin, court, demo, intake

    engine, db = await make_session()
    plain = make_user("plain")
    admin_user = make_user("admin")
    admin_user.is_admin = True
    admin_user.admin_role = "ops_lead"
    sa = make_user("super")
    sa.is_admin = True
    sa.admin_role = "super_admin"
    db.add_all([plain, admin_user, sa])
    await db.commit()

    app = FastAPI()
    app.include_router(admin.router, prefix="/api/v1/admin")
    app.include_router(demo.router, prefix="/api/v1/demo")
    app.include_router(intake.router, prefix="/api/v1/intake")
    app.include_router(court.router, prefix="/api/v1/court")

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://t")
    tokens = {
        "plain": create_access_token({"sub": plain.id}),
        "admin": create_access_token({"sub": admin_user.id}),
        "super": create_access_token({"sub": sa.id}),
    }
    yield {"client": client, "db": db, "tokens": tokens, "app": app}
    await client.aclose()
    await db.close()
    await engine.dispose()


def _h(ctx, who):
    return {"Authorization": f"Bearer {ctx['tokens'][who]}"}


# -- 1. admin bugs ----------------------------------------------------------

@pytest.mark.asyncio
async def test_admin_bugs_current_requires_admin(ctx, monkeypatch):
    import app.services.sentry_triage_service as triage

    called = []

    async def fake_fetch(project, days):
        called.append(1)
        return []

    monkeypatch.setattr(triage, "fetch_sentry_issues", fake_fetch)
    monkeypatch.setattr(triage, "categorize_issues", lambda issues: {"total": 0})

    c = ctx["client"]
    assert (await c.get("/api/v1/admin/bugs/current")).status_code in (401, 403)
    assert (await c.get("/api/v1/admin/bugs/current", headers=_h(ctx, "plain"))).status_code == 403
    assert not called
    r = await c.get("/api/v1/admin/bugs/current", headers=_h(ctx, "admin"))
    assert r.status_code == 200 and called


def test_every_admin_route_requires_admin():
    from app.api.v1.endpoints import admin
    from app.core.security import get_current_admin_user

    def deps(dependant):
        for d in dependant.dependencies:
            yield d.call
            yield from deps(d)

    for route in admin.router.routes:
        assert get_current_admin_user in set(deps(route.dependant)), route.path


# -- 2. demo corpus ---------------------------------------------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/v1/demo/corpus/export", "/api/v1/demo/corpus/stats"])
async def test_demo_corpus_is_super_admin_only(ctx, path):
    c = ctx["client"]
    assert (await c.get(path)).status_code in (401, 403)
    assert (await c.get(path, headers=_h(ctx, "plain"))).status_code == 403
    assert (await c.get(path, headers=_h(ctx, "admin"))).status_code == 403
    assert (await c.get(path, headers=_h(ctx, "super"))).status_code == 200


@pytest.mark.asyncio
async def test_demo_corpus_export_rejects_path_like_date(ctx):
    r = await ctx["client"].get(
        "/api/v1/demo/corpus/export", params={"date": "../../etc/x"}, headers=_h(ctx, "super")
    )
    assert r.status_code == 422


def test_public_demo_analyze_stays_public():
    from app.api.v1.endpoints import demo

    analyze = [r for r in demo.router.routes if r.path.endswith("/analyze")]
    assert analyze, "public /demo/analyze route missing"
    for r in analyze:
        names = {getattr(d.call, "__name__", "") for d in r.dependant.dependencies}
        assert not names & {"get_current_user", "get_current_admin_user", "get_current_super_admin_user"}


# -- 3. intake --------------------------------------------------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("method,path", [
    ("post", "/api/v1/intake/sessions/{sid}/start"),
    ("post", "/api/v1/intake/sessions/{sid}/message"),
    ("get", "/api/v1/intake/sessions/{sid}/parent-summary"),
    ("post", "/api/v1/intake/sessions/{sid}/confirm"),
])
async def test_unauthenticated_intake_session_routes_are_gone(ctx, method, path):
    url = path.format(sid="00000000-0000-0000-0000-000000000000")
    kwargs = {"json": {"message": "hi", "edits": None}} if method == "post" else {}
    r = await getattr(ctx["client"], method)(url, **kwargs)
    assert r.status_code in (404, 405), (url, r.status_code)


def test_intake_token_routes_remain():
    from app.api.v1.endpoints import intake

    paths = {(tuple(sorted(r.methods)), r.path) for r in intake.router.routes}
    for m, p in [("POST", "/access/{token}/start"), ("POST", "/access/{token}/message"),
                 ("GET", "/access/{token}/summary"), ("POST", "/access/{token}/confirm")]:
        assert ((m,), p) in paths


# -- 6. court login ---------------------------------------------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("code", ["123456", "000000"])
async def test_court_login_demo_code_removed(ctx, code):
    from sqlalchemy import select

    from app.models.court import CourtProfessional

    r = await ctx["client"].post(
        "/api/v1/court/login", json={"email": "new-gal@court.test", "access_code": code}
    )
    assert r.status_code == 501
    found = (await ctx["db"].execute(
        select(CourtProfessional).where(CourtProfessional.email == "new-gal@court.test")
    )).scalar_one_or_none()
    assert found is None


def test_court_source_has_no_demo_code():
    src = (BACKEND / "app/api/v1/endpoints/court.py").read_text()
    assert '"123456"' not in src


# -- 5. startup admin grant -------------------------------------------------

def test_startup_does_not_grant_admin_to_hardcoded_emails():
    src = (BACKEND / "app/main.py").read_text()
    assert "admin_role = 'super_admin'" not in src
    assert "thomas.wilform@gmail.com" not in src


# -- 10. docs off in production --------------------------------------------

_DOCS_PROBE = """
import asyncio
from httpx import ASGITransport, AsyncClient
import app.main as m

async def go():
    async with AsyncClient(transport=ASGITransport(app=m.app), base_url="http://t") as c:
        out = []
        for p in ("/docs", "/redoc", "/openapi.json"):
            out.append((await c.get(p)).status_code)
        print("CODES", out)

print("URLS", m.app.docs_url, m.app.redoc_url, m.app.openapi_url)
asyncio.run(go())
"""


def _probe(environment: str) -> str:
    env = dict(os.environ)
    env.update({
        "ENVIRONMENT": environment,
        "SECRET_KEY": env.get("SECRET_KEY") or "x0123456789abcdef0123456789abcdef",
        "SENTRY_DSN": "",
    })
    out = subprocess.run(
        [sys.executable, "-c", _DOCS_PROBE], cwd=str(BACKEND), env=env,
        capture_output=True, text=True, timeout=180,
    )
    return out.stdout + out.stderr


def test_docs_disabled_in_production():
    out = _probe("production")
    assert "URLS None None None" in out, out[-2000:]
    assert "CODES [404, 404, 404]" in out, out[-2000:]


def test_docs_enabled_outside_production():
    out = _probe("development")
    assert "URLS /docs /redoc /openapi.json" in out, out[-2000:]
