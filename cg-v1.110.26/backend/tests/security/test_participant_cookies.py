"""Child and Circle-contact sessions live in HttpOnly cookies, not localStorage.

Regression: the KidSpace (child) and Circle-contact tokens were returned in the
login body and kept in localStorage, where any XSS could read them. Now:

- login / refresh / accept-invite set an HttpOnly, SameSite=Lax, host-only
  cookie (cg_child / cg_circle) scoped to /api/v1 and return no token;
- the child / circle / participant getters read the cookie (Bearer still works);
- sign-out clears the cookie and blacklists the token.
"""

from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import pytest_asyncio
from fastapi import Depends, FastAPI, Response
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import my_circle as my_circle_ep
from app.core import auth_cookies
from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    get_current_child_user,
    get_current_circle_user,
    get_current_participant_user,
)
from app.models.child import Child
from app.models.kidcoms import ChildUser, CircleUser
from app.models.parental_consent import ParentalConsent
from app.services import my_circle as svc

PIN = "482913"


class FakeRedis:
    def __init__(self):
        self.data = {}

    async def get(self, key):
        return self.data.get(key)

    async def set(self, key, value, ex=None):
        self.data[key] = value

    async def setex(self, key, ttl, value):
        self.data[key] = value

    async def incr(self, key):
        self.data[key] = int(self.data.get(key, 0)) + 1
        return self.data[key]

    async def expire(self, key, ttl):
        return True

    async def delete(self, *keys):
        for k in keys:
            self.data.pop(k, None)


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Kid",
                  last_name="Test", date_of_birth=date(2018, 1, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                   username="CookieKid", pin_hash=svc.hash_pin(PIN), is_active=True)
    consent = ParentalConsent(child_id=child.id, family_file_id=fam.id, status="active",
                              method="card_transaction", notice_version="t",
                              notice_text="t", granted_by=a.id,
                              granted_at=datetime.utcnow())
    db.add_all([a, b, fam, child, cu, consent])
    await db.commit()
    redis = FakeRedis()
    with patch("app.core.redis_client.get_redis", AsyncMock(return_value=redis)), \
         patch("app.services.feature_gate.ensure_child_surface", AsyncMock()), \
         patch("app.services.feature_gate.ensure_circle_surface", AsyncMock()):
        yield SimpleNamespace(db=db, fam=fam, child=child, cu=cu, redis=redis)
    await db.close()
    await engine.dispose()


def _set_cookie_headers(response, name):
    return [h for h in response.headers.getlist("set-cookie") if h.startswith(f"{name}=")]


def _request(cookies: dict | None = None, bearer: str | None = None) -> Request:
    headers = []
    if cookies:
        headers.append((b"cookie", "; ".join(f"{k}={v}" for k, v in cookies.items()).encode()))
    if bearer:
        headers.append((b"authorization", f"Bearer {bearer}".encode()))
    return Request({"type": "http", "method": "GET", "path": "/", "headers": headers})


def _child_jwt(cu: ChildUser) -> str:
    return create_access_token({"sub": cu.id, "type": "child_user", "child_id": cu.child_id,
                                "family_file_id": cu.family_file_id})


# ---------------------------------------------------------------------------
# Cookie attributes
# ---------------------------------------------------------------------------

def _attrs(header: str) -> dict:
    parts = [p.strip() for p in header.split(";")]
    out = {}
    for p in parts[1:]:
        k, _, v = p.partition("=")
        out[k.lower()] = v
    return out


@pytest.mark.parametrize("setter,name", [
    (auth_cookies.set_child_cookie, "cg_child"),
    (auth_cookies.set_circle_cookie, "cg_circle"),
])
def test_cookie_is_httponly_lax_host_only_api_scoped(setter, name):
    response = Response()
    setter(response, "tok", 3600)
    (header,) = [h for h in response.headers.getlist("set-cookie") if h.startswith(f"{name}=")]
    attrs = _attrs(header)
    assert "httponly" in attrs
    assert attrs["samesite"].lower() == "lax"
    assert attrs["path"] == "/api/v1"
    assert attrs["max-age"] == "3600"
    assert "domain" not in attrs  # host-only, even if COOKIE_DOMAIN is set for cg_refresh
    assert "secure" not in attrs  # dev/test over http


def test_cookie_is_secure_in_production(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    assert settings.is_production
    response = Response()
    auth_cookies.set_child_cookie(response, "tok", 3600)
    assert "secure" in _attrs(response.headers.getlist("set-cookie")[0])


def test_clearing_expires_the_same_path():
    response = Response()
    auth_cookies.clear_child_cookie(response)
    attrs = _attrs(response.headers.getlist("set-cookie")[0])
    assert attrs["max-age"] == "0" and attrs["path"] == "/api/v1"


# ---------------------------------------------------------------------------
# Getters
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_child_getter_reads_the_cookie(ctx):
    got = await get_current_child_user(None, ctx.db, _request({"cg_child": _child_jwt(ctx.cu)}))
    assert got.id == ctx.cu.id


@pytest.mark.asyncio
async def test_child_getter_still_accepts_bearer(ctx):
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=_child_jwt(ctx.cu))
    assert (await get_current_child_user(creds, ctx.db, _request())).id == ctx.cu.id


@pytest.mark.asyncio
async def test_child_getter_without_token_is_401(ctx):
    with pytest.raises(Exception) as e:
        await get_current_child_user(None, ctx.db, _request())
    assert getattr(e.value, "status_code", None) == 401


@pytest.mark.asyncio
async def test_circle_getter_ignores_the_child_cookie(ctx):
    with pytest.raises(Exception) as e:
        await get_current_circle_user(None, ctx.db, _request({"cg_child": _child_jwt(ctx.cu)}))
    assert getattr(e.value, "status_code", None) == 401


@pytest.mark.asyncio
async def test_circle_getter_reads_its_cookie(ctx):
    from app.models.circle import CircleContact

    # The session needs an active contact behind it (a removed contact's
    # session is refused at once).
    contact = CircleContact(id=new_id(), family_file_id=ctx.fam.id, contact_name="Gran",
                            added_by=ctx.fam.parent_a_id, is_active=True)
    ctx.db.add(contact)
    await ctx.db.commit()
    circle_user = CircleUser(id=new_id(), circle_contact_id=contact.id, email="gran@test.com",
                             is_active=True)
    ctx.db.add(circle_user)
    await ctx.db.commit()
    token = create_access_token({"sub": circle_user.id, "type": "circle_user",
                                 "contact_id": circle_user.circle_contact_id,
                                 "family_file_id": ctx.fam.id})
    got = await get_current_circle_user(None, ctx.db, _request({"cg_circle": token}))
    assert got.id == circle_user.id and got.family_file_id == ctx.fam.id


@pytest.mark.asyncio
async def test_participant_getter_reads_the_cookie_and_honours_revocation(ctx):
    token = _child_jwt(ctx.cu)
    out = await get_current_participant_user(None, ctx.db, _request({"cg_child": token}))
    assert out["type"] == "child" and out["user"].id == ctx.cu.id

    await my_circle_ep._revoke_session_token(token, my_circle_ep.CHILD_TOKEN_TTL)
    with pytest.raises(Exception) as e:
        await get_current_participant_user(None, ctx.db, _request({"cg_child": token}))
    assert getattr(e.value, "status_code", None) == 401


# ---------------------------------------------------------------------------
# Through the real router: login -> cookie -> refresh -> logout
# ---------------------------------------------------------------------------

def _app(db) -> FastAPI:
    app = FastAPI()
    app.include_router(my_circle_ep.router, prefix="/api/v1/my-circle")

    @app.get("/api/v1/probe/child")
    async def probe(child=Depends(get_current_child_user)):
        return {"id": child.id}

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    return app


@pytest.mark.asyncio
async def test_child_login_refresh_logout_round_trip(ctx):
    transport = httpx.ASGITransport(app=_app(ctx.db))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        r = await client.post("/api/v1/my-circle/child-users/login", json={
            "family_file_id": ctx.fam.id, "username": "CookieKid", "pin": PIN})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("access_token") is None  # never handed to JS
        assert body["expires_in"] == 3600
        assert "httponly" in r.headers["set-cookie"].lower()
        assert client.cookies.get("cg_child")

        # No Authorization header: the cookie alone authenticates.
        r = await client.get("/api/v1/probe/child")
        assert r.status_code == 200 and r.json()["id"] == ctx.cu.id

        r = await client.post("/api/v1/my-circle/child-users/refresh")
        assert r.status_code == 200 and r.json().get("access_token") is None
        current = client.cookies.get("cg_child")
        assert current

        r = await client.post("/api/v1/my-circle/child-users/logout")
        assert r.status_code == 200 and r.json() == {"signed_out": True}
        assert client.cookies.get("cg_child") is None
        r = await client.get("/api/v1/probe/child")
        assert r.status_code == 401

        # The signed-out token is blacklisted, even if someone kept a copy.
        r = await client.get("/api/v1/probe/child", headers={"Authorization": f"Bearer {current}"})
        assert r.status_code == 401


@pytest.mark.asyncio
async def test_logout_without_a_session_still_clears_the_cookie(ctx):
    transport = httpx.ASGITransport(app=_app(ctx.db))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        for path in ("/api/v1/my-circle/child-users/logout", "/api/v1/my-circle/circle-users/logout"):
            r = await client.post(path)
            assert r.status_code == 200
            assert "max-age=0" in r.headers["set-cookie"].lower()


@pytest.mark.asyncio
async def test_circle_login_sets_cookie_and_returns_no_token(ctx):
    circle_user = SimpleNamespace(id=new_id(), circle_contact_id=new_id(), terms_accepted_at=None)
    response = Response()
    with patch.object(my_circle_ep.my_circle_service, "authenticate_circle_user",
                      AsyncMock(return_value=circle_user)):
        resp = await my_circle_ep.circle_user_login(
            login_data=my_circle_ep.CircleUserLoginRequest(email="gran@test.com", password="pw-123456"),
            db=ctx.db,
            response=response,
        )
    assert resp.access_token is None and resp.expires_in == 3600
    (header,) = _set_cookie_headers(response, "cg_circle")
    assert "httponly" in header.lower() and "path=/api/v1" in header.lower()


# ---- CSRF: cookie-authenticated writes must come from our own front-end ----

from starlette.requests import Request as _StarletteRequest  # noqa: E402

from app.core import security as _security  # noqa: E402


def _req(method: str, headers: dict, cookie: str = "tok") -> _StarletteRequest:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    raw.append((b"cookie", f"cg_child={cookie}".encode()))
    return _StarletteRequest({"type": "http", "method": method, "headers": raw, "path": "/", "query_string": b""})


def test_cookie_write_from_a_foreign_origin_is_refused(monkeypatch):
    monkeypatch.setattr(_security.settings, "FRONTEND_URL", "https://www.find-commonground.com")
    from fastapi import HTTPException as _HTTPException

    with pytest.raises(_HTTPException) as exc:
        _security.participant_token(_req("POST", {"origin": "https://evil.find-commonground.com"}), None, "cg_child")
    assert exc.value.status_code == 403
    with pytest.raises(_HTTPException):
        _security.participant_token(
            _req("POST", {"referer": "https://blog.find-commonground.com/post"}), None, "cg_child"
        )


def test_cookie_reads_and_own_origin_writes_pass(monkeypatch):
    monkeypatch.setattr(_security.settings, "FRONTEND_URL", "https://www.find-commonground.com")
    assert _security.participant_token(_req("GET", {"origin": "https://evil.example"}), None, "cg_child") == "tok"
    assert _security.participant_token(
        _req("POST", {"origin": "https://www.find-commonground.com"}), None, "cg_child"
    ) == "tok"
    # No Origin/Referer: not a browser, so it can't be riding a victim's cookie.
    assert _security.participant_token(_req("POST", {}), None, "cg_child") == "tok"
