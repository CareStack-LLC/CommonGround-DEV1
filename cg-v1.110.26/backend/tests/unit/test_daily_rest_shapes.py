"""Exact Daily.co REST shapes: method, path and body of every call we make.

Shapes are from Daily's REST reference (docs.daily.co/reference/rest-api):
rooms, rooms/:name (update), recordings/start|stop, transcription/start|stop,
and webhook signing (X-Webhook-Signature / X-Webhook-Timestamp).
No network: httpx is pointed at a MockTransport that records each request.
"""

import base64
import hashlib
import hmac
import json
import time

import httpx
import pytest

import app.services.daily_video as dv
from app.api.v1.endpoints.recording_webhooks import daily_event_payload
from app.core.config import settings
from app.services.recording import recording_service

API = "https://api.daily.co/v1"


class Recorder:
    def __init__(self, routes=None):
        self.requests = []
        self.routes = routes or {}

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        self.requests.append((request.method, str(request.url), body))
        status, data = self.routes.get((request.method, request.url.path), (200, {}))
        return httpx.Response(status, json=data)

    @property
    def only(self):
        assert len(self.requests) == 1, self.requests
        return self.requests[0]


@pytest.fixture
def daily(monkeypatch):
    rec = Recorder()
    real = httpx.AsyncClient

    def client(*a, **kw):
        kw["transport"] = httpx.MockTransport(rec.handler)
        return real(*a, **kw)

    monkeypatch.setattr(dv.httpx, "AsyncClient", client)
    svc = dv.DailyVideoService()
    svc.api_key = "test-key"
    monkeypatch.setattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", False)
    monkeypatch.setattr(settings, "DAILY_TRANSCRIPTION_ENABLED", False)
    return svc, rec


# --- rooms -------------------------------------------------------------------

@pytest.mark.asyncio
async def test_create_room_sends_the_whole_config_with_chat_off(daily):
    svc, rec = daily
    rec.routes[("POST", "/v1/rooms")] = (200, {"name": "r1", "url": "https://d/r1"})
    before = int(time.time())
    out = await svc.create_room("r1", privacy="private", exp_minutes=30, max_participants=3,
                                start_video_off=True)
    method, url, body = rec.only
    assert (method, url) == ("POST", f"{API}/rooms")
    props = body["properties"]
    assert body["name"] == "r1" and body["privacy"] == "private"
    assert before + 30 * 60 <= props["exp"] <= int(time.time()) + 30 * 60
    assert props == {
        "exp": props["exp"],
        "eject_at_room_exp": True,
        "max_participants": 3,
        "enable_chat": False,
        "start_video_off": True,
        "start_audio_off": False,
    }
    assert out["url"] == "https://d/r1"


@pytest.mark.asyncio
async def test_create_room_asks_for_cloud_recording_only_when_the_plan_has_it(daily, monkeypatch):
    svc, rec = daily
    await svc.create_room("r1", enable_recording=True)
    assert "enable_recording" not in rec.requests[-1][2]["properties"]

    monkeypatch.setattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", True)
    await svc.create_room("r2", enable_recording=True)
    assert rec.requests[-1][2]["properties"]["enable_recording"] == "cloud"


@pytest.mark.asyncio
async def test_reused_room_gets_a_fresh_exp_and_config(daily):
    svc, rec = daily
    stale = int(time.time()) - 3600
    rec.routes[("GET", "/v1/rooms/cg-circle-x")] = (200, {"name": "cg-circle-x", "config": {"exp": stale}})
    rec.routes[("POST", "/v1/rooms/cg-circle-x")] = (200, {"name": "cg-circle-x", "url": "https://d/cg-circle-x"})
    out = await svc.create_room_if_not_exists(
        room_name="cg-circle-x", privacy="private", exp_minutes=1440, max_participants=4,
        enable_recording=True,
    )
    assert [r[:2] for r in rec.requests] == [
        ("GET", f"{API}/rooms/cg-circle-x"),
        ("POST", f"{API}/rooms/cg-circle-x"),
    ]
    body = rec.requests[1][2]
    assert body["privacy"] == "private"
    assert body["properties"]["exp"] >= int(time.time()) + 1440 * 60 - 5
    assert body["properties"]["enable_chat"] is False
    assert body["properties"]["max_participants"] == 4
    assert out["url"] == "https://d/cg-circle-x"


@pytest.mark.asyncio
async def test_missing_room_is_created(daily):
    svc, rec = daily
    rec.routes[("GET", "/v1/rooms/new")] = (404, {"error": "not-found"})
    await svc.create_room_if_not_exists(room_name="new", exp_minutes=60)
    assert [r[:2] for r in rec.requests] == [("GET", f"{API}/rooms/new"), ("POST", f"{API}/rooms")]


@pytest.mark.asyncio
async def test_failed_refresh_raises_instead_of_handing_out_a_closed_room(daily):
    svc, rec = daily
    rec.routes[("GET", "/v1/rooms/r")] = (200, {"name": "r"})
    rec.routes[("POST", "/v1/rooms/r")] = (500, {"error": "boom"})
    with pytest.raises(ValueError):
        await svc.create_room_if_not_exists(room_name="r", exp_minutes=60)


# --- recording ---------------------------------------------------------------

@pytest.mark.asyncio
async def test_recording_is_off_on_the_current_plan_and_never_calls_daily(daily):
    svc, rec = daily
    out = await svc.start_recording("room-a")
    assert out["recording_disabled"] is True
    assert await svc.stop_recording("room-a") is False
    assert rec.requests == []


@pytest.mark.asyncio
async def test_recording_start_and_stop_paths(daily, monkeypatch):
    svc, rec = daily
    monkeypatch.setattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", True)
    rec.routes[("POST", "/v1/rooms/room-a/recordings/start")] = (200, {"recordingId": "rid"})
    assert await svc.start_recording("room-a") == {"recordingId": "rid"}
    assert rec.requests[-1] == ("POST", f"{API}/rooms/room-a/recordings/start", {"type": "cloud"})

    assert await svc.stop_recording("room-a") is True
    assert rec.requests[-1] == ("POST", f"{API}/rooms/room-a/recordings/stop", None)


@pytest.mark.asyncio
async def test_stop_recording_404_is_not_reported_as_success(daily, monkeypatch):
    svc, rec = daily
    monkeypatch.setattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", True)
    rec.routes[("POST", "/v1/rooms/room-a/recordings/stop")] = (404, {"error": "not-found"})
    assert await svc.stop_recording("room-a") is False


@pytest.mark.asyncio
async def test_start_recording_failure_raises(daily, monkeypatch):
    svc, rec = daily
    monkeypatch.setattr(settings, "DAILY_CLOUD_RECORDING_ENABLED", True)
    rec.routes[("POST", "/v1/rooms/room-a/recordings/start")] = (400, {"error": "invalid-request-error"})
    with pytest.raises(Exception):
        await svc.start_recording("room-a")


# --- transcription -----------------------------------------------------------

@pytest.mark.asyncio
async def test_transcription_is_off_on_the_current_plan(daily):
    svc, rec = daily
    assert (await svc.start_transcription("room-a"))["transcription_disabled"] is True
    assert await svc.stop_transcription("room-a") is False
    assert rec.requests == []


@pytest.mark.asyncio
async def test_transcription_start_and_stop_paths(daily, monkeypatch):
    svc, rec = daily
    monkeypatch.setattr(settings, "DAILY_TRANSCRIPTION_ENABLED", True)
    await svc.start_transcription("room-a")
    assert rec.requests[-1] == ("POST", f"{API}/rooms/room-a/transcription/start", {})
    assert await svc.stop_transcription("room-a") is True
    assert rec.requests[-1] == ("POST", f"{API}/rooms/room-a/transcription/stop", None)

    rec.routes[("POST", "/v1/rooms/room-a/transcription/stop")] = (404, {"error": "not-found"})
    assert await svc.stop_transcription("room-a") is False


# --- other calls we make (kept honest too) -----------------------------------

@pytest.mark.asyncio
async def test_token_eject_update_permissions_and_delete_shapes(daily):
    svc, rec = daily
    rec.routes[("POST", "/v1/meeting-tokens")] = (200, {"token": "t"})
    assert await svc.create_meeting_token(room_name="r", user_name="Jo", user_id="u1",
                                          exp_minutes=10, permissions={"canAdmin": []}) == "t"
    m, u, b = rec.requests[-1]
    assert (m, u) == ("POST", f"{API}/meeting-tokens")
    assert b["properties"]["room_name"] == "r" and b["properties"]["eject_at_token_exp"] is True
    assert b["properties"]["permissions"] == {"canAdmin": []}

    await svc.eject("r", session_ids=["s1"])
    assert rec.requests[-1] == ("POST", f"{API}/rooms/r/eject", {"ids": ["s1"]})
    await svc.set_can_send("r", "s1", False)
    assert rec.requests[-1] == ("POST", f"{API}/rooms/r/update-permissions",
                                {"data": {"s1": {"canSend": False}}})
    await svc.delete_room("r")
    assert rec.requests[-1] == ("DELETE", f"{API}/rooms/r", None)


# --- webhooks ----------------------------------------------------------------

SECRET = base64.b64encode(b"a-32-byte-test-secret-0123456789").decode()


def _sign(ts: str, body: bytes, secret: str = SECRET) -> str:
    key = base64.b64decode(secret)
    return base64.b64encode(hmac.new(key, ts.encode() + b"." + body, hashlib.sha256).digest()).decode()


def test_webhook_signature_is_daily_s_scheme(monkeypatch):
    monkeypatch.setattr(settings, "DAILY_WEBHOOK_SECRET", SECRET)
    body = b'{"version":"1.0.0","type":"recording.started","payload":{"recording_id":"r"}}'
    ts = "1700000000"
    sig = _sign(ts, body)
    assert recording_service.verify_daily_webhook_signature(body, sig, ts) is True
    headers = {"x-webhook-signature": sig, "x-webhook-timestamp": ts}
    assert recording_service.verify_daily_webhook_request(headers, body) is True

    # Anything off is rejected.
    assert recording_service.verify_daily_webhook_signature(body + b" ", sig, ts) is False
    assert recording_service.verify_daily_webhook_signature(body, sig, "1700000001") is False
    assert recording_service.verify_daily_webhook_signature(body, "", ts) is False
    assert recording_service.verify_daily_webhook_signature(body, sig, "") is False
    # The old scheme (hex HMAC of the body keyed with the raw secret) no longer passes.
    old = hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    assert recording_service.verify_daily_webhook_signature(body, old, ts) is False


def test_webhook_without_secret_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "DAILY_WEBHOOK_SECRET", None)
    assert recording_service.verify_daily_webhook_signature(b"{}", _sign("1", b"{}"), "1") is False
    monkeypatch.setattr(settings, "DAILY_WEBHOOK_SECRET", "not base64!!")
    assert recording_service.verify_daily_webhook_signature(b"{}", "x", "1") is False


def test_webhook_fields_come_from_payload_not_data():
    event = {"version": "1.0.0", "type": "recording.ready-to-download", "id": "e1",
             "payload": {"recording_id": "rid", "room_name": "room"}, "event_ts": 1}
    assert daily_event_payload(event) == {"recording_id": "rid", "room_name": "room"}
    assert daily_event_payload({"type": "x", "data": {"recording_id": "old"}}) == {}
