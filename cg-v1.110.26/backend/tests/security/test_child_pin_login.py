"""Child PIN login: lockout, rate-limit bucket, and token lifetime.

Regressions:
- No attempt limit on a 4-digit PIN (10,000 combinations) and the login path
  fell in the general 100/min bucket — brute-forceable.
- Response advertised expires_in=3600 while the token used the 30-minute default.
"""

import time
from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import my_circle as my_circle_ep
from app.core.rate_limit import _get_rate_limit
from app.core.security import decode_token
from app.models.child import Child
from app.models.kidcoms import ChildUser
from app.models.parental_consent import ParentalConsent
from app.services import my_circle as svc


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Kid",
                  last_name="Test", date_of_birth=date(2018, 1, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                   username="SuperKid", pin_hash=svc.hash_pin("123456"),
                   is_active=True)
    # COPPA: login now requires verified parental consent.
    consent = ParentalConsent(child_id=child.id, family_file_id=fam.id, status="active",
                              method="card_transaction", notice_version="t",
                              notice_text="t", granted_by=a.id,
                              granted_at=datetime.utcnow())
    db.add_all([a, b, fam, child, cu, consent])
    await db.commit()
    yield {"db": db, "fam": fam, "cu": cu}
    await db.close()
    await engine.dispose()


def _cookie_value(response, name: str) -> str:
    for header in response.headers.getlist("set-cookie"):
        if header.startswith(f"{name}="):
            return header.split(";", 1)[0].split("=", 1)[1]
    raise AssertionError(f"no {name} cookie set")


async def _login(ctx, pin):
    return await svc.authenticate_child_user(
        ctx["db"], family_file_id=ctx["fam"].id, username="SuperKid", pin=pin)


@pytest.mark.asyncio
async def test_six_digit_pin_logs_in(ctx):
    assert await _login(ctx, "123456") is not None


@pytest.mark.asyncio
async def test_locks_after_max_failures(ctx):
    for _ in range(svc.CHILD_PIN_MAX_ATTEMPTS):
        assert await _login(ctx, "000000") is None
    # Correct PIN is refused while locked.
    with pytest.raises(svc.ChildPinLocked):
        await _login(ctx, "123456")


@pytest.mark.asyncio
async def test_lock_expires_and_success_resets(ctx):
    ctx["cu"].pin_locked_until = datetime.utcnow() - timedelta(seconds=1)
    ctx["cu"].failed_pin_attempts = 3
    await ctx["db"].commit()
    assert await _login(ctx, "123456") is not None
    assert ctx["cu"].failed_pin_attempts == 0
    assert ctx["cu"].pin_locked_until is None


def test_child_login_uses_auth_rate_bucket():
    assert _get_rate_limit("/api/v1/my-circle/child-users/login")[2] == "auth"


@pytest.mark.asyncio
async def test_token_lifetime_matches_expires_in(ctx):
    from starlette.requests import Request
    from app.schemas.kidcoms import ChildUserLoginRequest

    from fastapi import Response

    request = Request({"type": "http", "method": "POST", "path": "/", "headers": []})
    response = Response()
    resp = await my_circle_ep.child_user_login(
        request=request,
        login_data=ChildUserLoginRequest(
            family_file_id=ctx["fam"].id, username="SuperKid", pin="123456"),
        db=ctx["db"],
        response=response,
    )
    # The token is only in the HttpOnly cookie, never in the body.
    assert resp.access_token is None
    claims = decode_token(_cookie_value(response, "cg_child"))
    lifetime = claims["exp"] - time.time()
    assert resp.expires_in == 3600
    assert 3500 < lifetime <= 3600


@pytest.mark.asyncio
async def test_device_pairing_returns_avatar_and_refresh_extends_session(ctx):
    from datetime import timedelta as _td
    from types import SimpleNamespace

    cu = ctx["cu"]
    cu.avatar_id = "fox"
    cu.device_setup_code = "ABCD2345"
    cu.device_setup_expires_at = datetime.utcnow() + _td(hours=1)
    await ctx["db"].commit()
    from starlette.requests import Request as _Req
    from unittest.mock import AsyncMock, patch

    req = _Req({"type": "http", "headers": [], "client": ("192.0.2.9", 1), "path": "/"})
    with patch("app.core.redis_client.get_redis", AsyncMock(return_value=None)):
        preview = await my_circle_ep.validate_device_setup_code(code="abcd2345", request=req, db=ctx["db"])
    assert preview.avatar_id == "fox" and not hasattr(preview, "username")
    info = await my_circle_ep.redeem_device_setup_code(
        my_circle_ep.DeviceSetupRedeemRequest(confirmation_token=preview.confirmation_token), db=ctx["db"]
    )
    assert info.avatar_id == "fox" and info.username == "SuperKid"

    from fastapi import Response

    response = Response()
    resp = await my_circle_ep.refresh_child_session(
        db=ctx["db"], current_child=SimpleNamespace(id=cu.id), response=response)
    assert resp.expires_in == 3600 and resp.access_token is None
    assert decode_token(_cookie_value(response, "cg_child"))["sub"] == cu.id
    assert _get_rate_limit("/api/v1/my-circle/device-setup/ABCD2345")[2] == "auth"
