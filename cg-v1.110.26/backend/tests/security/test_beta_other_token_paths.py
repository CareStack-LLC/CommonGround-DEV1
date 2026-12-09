"""Token checks outside get_current_user.

Regressions: the parent/child messaging requester and the parent websocket
decoded the JWT themselves. They took any non-child token as a parent
(including a refresh token) and ignored "sign out everywhere".
"""

from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from tests.security._fixtures import make_session, make_user

from app.api.v1.endpoints import parent_child_messages as pcm
from app.api.v1.endpoints import websocket as ws
from app.core.security import create_access_token, create_refresh_token, revocation_boundary


async def _redis_down():
    raise ConnectionError("redis unavailable")


@pytest.fixture(autouse=True)
def _no_redis(monkeypatch):
    import app.core.redis_client as rc

    monkeypatch.setattr(rc, "get_redis", _redis_down)


async def _parent():
    engine, db = await make_session()
    user = make_user("parent")
    db.add(user)
    await db.commit()
    return engine, db, user


def _creds(token: str) -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


@pytest.mark.asyncio
async def test_messaging_accepts_a_parent_access_token():
    engine, db, user = await _parent()
    kind, uid, _ = await pcm._get_requester(_creds(create_access_token({"sub": user.id})), db)
    assert (kind, uid) == ("parent", user.id)
    await engine.dispose()


@pytest.mark.asyncio
async def test_messaging_refuses_a_refresh_token_as_a_parent():
    engine, db, user = await _parent()
    with pytest.raises(HTTPException) as exc:
        await pcm._get_requester(_creds(create_refresh_token({"sub": user.id})), db)
    assert exc.value.status_code == 401
    await engine.dispose()


@pytest.mark.asyncio
async def test_messaging_refuses_a_token_signed_out_everywhere():
    engine, db, user = await _parent()
    token = create_access_token({"sub": user.id})
    user.sessions_revoked_at = revocation_boundary()
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await pcm._get_requester(_creds(token), db)
    assert exc.value.status_code == 401
    await engine.dispose()


@pytest.mark.asyncio
async def test_websocket_takes_only_live_parent_access_tokens():
    engine, db, user = await _parent()
    good = create_access_token({"sub": user.id})
    assert (await ws.get_user_from_token(good, db)).id == user.id
    assert await ws.get_user_from_token(create_refresh_token({"sub": user.id}), db) is None
    assert await ws.get_user_from_token(
        create_access_token({"sub": user.id, "type": "child_user"}), db
    ) is None

    user.sessions_revoked_at = revocation_boundary()
    await db.commit()
    assert await ws.get_user_from_token(good, db) is None

    user.sessions_revoked_at = None
    user.is_active = False
    await db.commit()
    assert await ws.get_user_from_token(good, db) is None
    await engine.dispose()
