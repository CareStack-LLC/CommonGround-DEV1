"""Session security: DB-backed revocation, logout-all, refresh token out of
bodies, recovery-only password reset.

Regressions:
- Token revocation lived only in Redis and failed OPEN when Redis was down
  (prod Redis is Upstash free tier and does go down).
- login/register/oauth-sync/refresh returned the refresh token in the JSON
  body although it is also the HttpOnly `cg_refresh` cookie.
- /auth/password-reset/confirm accepted ANY valid Supabase access token, and a
  reset did not end the user's other sessions.
"""

import time
from datetime import datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.security._fixtures import make_session, make_user

from app.api.v1.endpoints import auth as auth_endpoints
from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    revocation_boundary,
    token_issued_before_revocation,
)
from app.models.user import User


async def _redis_down():
    raise ConnectionError("redis unavailable")


@pytest.fixture(autouse=True)
def _no_redis_no_supabase(monkeypatch):
    """Redis is DOWN for every test here; Supabase clients are stubs."""
    import app.core.redis_client as rc
    import app.services.auth as auth_service

    monkeypatch.setattr(rc, "get_redis", _redis_down)
    monkeypatch.setattr(auth_service, "get_supabase_client", lambda: SimpleNamespace())


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    user = make_user("parent")
    user.email_verified = True
    db.add(user)
    await db.commit()

    app = FastAPI()
    app.include_router(auth_endpoints.router, prefix="/api/v1/auth")

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://t")
    yield {"client": client, "db": db, "user": user}
    await client.aclose()
    await db.close()
    await engine.dispose()


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def _past_iat(seconds=10):
    return int(time.time()) - seconds


# --------------------------------------------------------------------------
# Tokens carry iat; the revocation predicate
# --------------------------------------------------------------------------

def test_tokens_carry_iat():
    assert "iat" in decode_token(create_access_token({"sub": "u"}))
    assert "iat" in decode_token(create_refresh_token({"sub": "u"}))


def test_revocation_predicate():
    u = SimpleNamespace(sessions_revoked_at=None)
    assert not token_issued_before_revocation({"iat": 1}, u)
    u.sessions_revoked_at = revocation_boundary()
    # Anything issued up to and including "now" is dead...
    assert token_issued_before_revocation({"iat": int(time.time())}, u)
    # ...and tokens without iat (legacy) are dead once a boundary exists.
    assert token_issued_before_revocation({}, u)
    # A token issued after the boundary lives.
    assert not token_issued_before_revocation({"iat": int(time.time()) + 5}, u)


# --------------------------------------------------------------------------
# Revoked tokens rejected with Redis DOWN
# --------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_access_token_rejected_after_revocation_with_redis_down(ctx):
    client, db, user = ctx["client"], ctx["db"], ctx["user"]
    old = create_access_token({"sub": user.id, "iat": _past_iat()})
    assert (await client.get("/api/v1/auth/me", headers=_bearer(old))).status_code == 200

    user.sessions_revoked_at = revocation_boundary()
    await db.commit()

    r = await client.get("/api/v1/auth/me", headers=_bearer(old))
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_refresh_token_rejected_after_revocation(ctx):
    client, db, user = ctx["client"], ctx["db"], ctx["user"]
    old_refresh = create_refresh_token({"sub": user.id, "iat": _past_iat()})
    r = await client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert r.status_code == 200

    user.sessions_revoked_at = revocation_boundary()
    await db.commit()

    r = await client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert r.status_code == 401
    # Cookie input is refused the same way.
    client.cookies.set(settings.REFRESH_COOKIE_NAME, old_refresh, path="/api/v1/auth")
    r = await client.post("/api/v1/auth/refresh")
    assert r.status_code == 401


# --------------------------------------------------------------------------
# POST /auth/logout-all contract
# --------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_logout_all_contract(ctx):
    client, db, user = ctx["client"], ctx["db"], ctx["user"]
    access = create_access_token({"sub": user.id, "iat": _past_iat()})
    other_device = create_access_token({"sub": user.id, "iat": _past_iat(60)})
    refresh = create_refresh_token({"sub": user.id, "iat": _past_iat()})

    r = await client.post("/api/v1/auth/logout-all", headers=_bearer(access))
    assert r.status_code == 200
    assert r.json() == {"revoked": True}
    # Clears the refresh cookie.
    set_cookie = r.headers.get("set-cookie", "")
    assert settings.REFRESH_COOKIE_NAME in set_cookie
    assert "Max-Age=0" in set_cookie or "expires=" in set_cookie.lower()

    await db.refresh(user)
    assert user.sessions_revoked_at is not None

    for tok in (access, other_device):
        assert (await client.get("/api/v1/auth/me", headers=_bearer(tok))).status_code == 401
    r = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert r.status_code == 401

    # A fresh sign-in after the boundary (start of the next second) works.
    import asyncio

    await asyncio.sleep(1.05)
    fresh = create_access_token({"sub": user.id})
    assert (await client.get("/api/v1/auth/me", headers=_bearer(fresh))).status_code == 200


@pytest.mark.asyncio
async def test_logout_all_requires_auth(ctx):
    r = await ctx["client"].post("/api/v1/auth/logout-all")
    assert r.status_code in (401, 403)


# --------------------------------------------------------------------------
# Refresh token never in a response body
# --------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_refresh_response_has_no_refresh_token_in_body(ctx):
    client, user = ctx["client"], ctx["user"]
    r = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": create_refresh_token({"sub": user.id})},
    )
    assert r.status_code == 200
    body = r.json()
    assert "refresh_token" not in body
    assert body["access_token"]
    # Still delivered as the HttpOnly cookie.
    cookie = r.headers.get("set-cookie", "")
    assert settings.REFRESH_COOKIE_NAME in cookie and "HttpOnly" in cookie


@pytest.mark.asyncio
async def test_login_response_has_no_refresh_token_in_body(ctx, monkeypatch):
    from app.services.auth import AuthService

    user = ctx["user"]

    async def fake_login(self, request):
        return user, create_access_token({"sub": user.id}), create_refresh_token({"sub": user.id})

    monkeypatch.setattr(AuthService, "login_user", fake_login)
    r = await ctx["client"].post(
        "/api/v1/auth/login", json={"email": user.email, "password": "pw123456"}
    )
    assert r.status_code == 200
    assert "refresh_token" not in r.json()
    assert settings.REFRESH_COOKIE_NAME in r.headers.get("set-cookie", "")


def test_auth_response_models_have_no_refresh_token():
    for route in auth_endpoints.router.routes:
        model = getattr(route, "response_model", None)
        if model is not None and hasattr(model, "model_fields"):
            assert "refresh_token" not in model.model_fields, route.path


# --------------------------------------------------------------------------
# Password reset: recovery token only, revokes sessions
# --------------------------------------------------------------------------

def _supabase_token(sub, method, ts=None):
    ts = ts if ts is not None else int(time.time())
    return jwt.encode(
        {"sub": sub, "amr": [{"method": method, "timestamp": ts}],
         "exp": int(time.time()) + 3600},
        "supabase-test-secret-0123456789abcdef", algorithm="HS256",
    )


def _fake_admin(supabase_user_id, calls):
    def get_user(token):
        calls.append(("get_user", token))
        return SimpleNamespace(user=SimpleNamespace(id=supabase_user_id))

    def update_user_by_id(uid, attrs):
        calls.append(("update", uid, attrs))

    return SimpleNamespace(
        auth=SimpleNamespace(
            get_user=get_user,
            admin=SimpleNamespace(update_user_by_id=update_user_by_id),
        )
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("method", ["password", "oauth", "otp"])
async def test_password_reset_rejects_non_recovery_token(ctx, monkeypatch, method):
    import app.core.supabase as sb

    user, calls = ctx["user"], []
    monkeypatch.setattr(sb, "get_supabase_admin_client", lambda: _fake_admin(user.supabase_id, calls))
    r = await ctx["client"].post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": _supabase_token(user.supabase_id, method), "new_password": "NewPass1234"},
    )
    assert r.status_code == 400
    assert not any(c[0] == "update" for c in calls)


@pytest.mark.asyncio
async def test_password_reset_rejects_stale_recovery_token(ctx, monkeypatch):
    import app.core.supabase as sb

    user, calls = ctx["user"], []
    monkeypatch.setattr(sb, "get_supabase_admin_client", lambda: _fake_admin(user.supabase_id, calls))
    stale = _supabase_token(user.supabase_id, "recovery", ts=int(time.time()) - 2 * 3600)
    r = await ctx["client"].post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": stale, "new_password": "NewPass1234"},
    )
    assert r.status_code == 400
    assert not any(c[0] == "update" for c in calls)


@pytest.mark.asyncio
async def test_password_reset_with_recovery_token_revokes_sessions(ctx, monkeypatch):
    import app.core.supabase as sb

    client, db, user, calls = ctx["client"], ctx["db"], ctx["user"], []
    monkeypatch.setattr(sb, "get_supabase_admin_client", lambda: _fake_admin(user.supabase_id, calls))
    old = create_access_token({"sub": user.id, "iat": _past_iat()})

    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": _supabase_token(user.supabase_id, "recovery"), "new_password": "NewPass1234"},
    )
    assert r.status_code == 200, r.text
    assert ("update", user.supabase_id, {"password": "NewPass1234"}) in calls

    await db.refresh(user)
    assert user.sessions_revoked_at is not None
    assert (await client.get("/api/v1/auth/me", headers=_bearer(old))).status_code == 401


@pytest.mark.asyncio
async def test_password_reset_rejects_token_for_other_user(ctx, monkeypatch):
    import app.core.supabase as sb

    user, calls = ctx["user"], []
    # Supabase says the token belongs to someone else than its sub claim.
    monkeypatch.setattr(sb, "get_supabase_admin_client", lambda: _fake_admin("someone-else", calls))
    r = await ctx["client"].post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": _supabase_token(user.supabase_id, "recovery"), "new_password": "NewPass1234"},
    )
    assert r.status_code == 400
    assert not any(c[0] == "update" for c in calls)
