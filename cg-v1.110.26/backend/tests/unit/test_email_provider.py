"""Tests for transactional email via Resend (the only provider).

Covers configuration, the Resend delivery payload, retry/outbox
semantics on transient vs permanent failures, and dev-mode no-send.
"""

import os
from unittest.mock import AsyncMock, MagicMock, patch

os.environ.setdefault("SECRET_KEY", "test_secret")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://user:pass@localhost/db")
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test_anon")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "test_service")
os.environ.setdefault("ANTHROPIC_API_KEY", "test_anthropic")
os.environ.setdefault("STRIPE_SECRET_KEY", "test_stripe")
os.environ.setdefault("STRIPE_PUBLISHABLE_KEY", "test_stripe_pub")
os.environ.setdefault("STRIPE_WEBHOOK_SECRET", "test_webhook")

import pytest

from app.services.email import EmailService


def _service(**overrides) -> EmailService:
    """Build an EmailService against patched settings."""
    defaults = {
        "EMAIL_ENABLED": True,
        "RESEND_API_KEY": "re_test_key",
        "FROM_EMAIL": "noreply@find-commonground.com",
        "FROM_NAME": "CommonGround",
    }
    defaults.update(overrides)
    with patch.multiple("app.services.email.settings", create=True, **defaults):
        return EmailService()


class _FakeResponse:
    def __init__(self, status_code: int, body: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._body = body or {}
        self.text = text

    def json(self):
        return self._body


def _mock_httpx_client(response: _FakeResponse) -> MagicMock:
    """AsyncClient context manager whose post() returns the given response."""
    client = MagicMock()
    client.post = AsyncMock(return_value=response)
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, client


# =============================================================================
# Provider resolution
# =============================================================================

def test_resend_is_the_provider_when_key_present():
    service = _service()
    assert service.provider == "resend"
    assert service.enabled is True


def test_missing_resend_key_disables_sending():
    service = _service(RESEND_API_KEY=None)
    assert service.enabled is False


# =============================================================================
# Resend delivery
# =============================================================================

@pytest.mark.asyncio
async def test_resend_success_posts_correct_payload():
    service = _service()
    cm, client = _mock_httpx_client(_FakeResponse(200, {"id": "msg_123"}))

    with patch("httpx.AsyncClient", return_value=cm):
        msg_id = await service._send_email(
            "pro@example.com", "Access Invitation", "<p>hi</p>"
        )

    assert msg_id == "msg_123"
    url = client.post.call_args.args[0]
    kwargs = client.post.call_args.kwargs
    assert url == "https://api.resend.com/emails"
    assert kwargs["headers"]["Authorization"] == "Bearer re_test_key"
    assert kwargs["headers"]["User-Agent"]  # Resend rejects requests without one
    assert kwargs["json"]["from"] == "CommonGround <noreply@find-commonground.com>"
    assert kwargs["json"]["to"] == ["pro@example.com"]
    assert kwargs["json"]["subject"] == "Access Invitation"
    assert kwargs["json"]["html"] == "<p>hi</p>"


@pytest.mark.asyncio
async def test_resend_from_name_override():
    service = _service()
    cm, client = _mock_httpx_client(_FakeResponse(200, {"id": "msg_1"}))

    with patch("httpx.AsyncClient", return_value=cm):
        await service._send_email(
            "a@b.com", "s", "<p>x</p>", from_name_override="Jane via CommonGround"
        )

    sent_from = client.post.call_args.kwargs["json"]["from"]
    assert sent_from == "Jane via CommonGround <noreply@find-commonground.com>"


@pytest.mark.asyncio
async def test_resend_permanent_failure_spills_to_outbox_without_retry():
    service = _service()
    cm, client = _mock_httpx_client(_FakeResponse(422, text="invalid to"))
    service._spill_to_outbox = AsyncMock()

    with patch("httpx.AsyncClient", return_value=cm):
        msg_id = await service._send_email(
            "bad@example.com", "s", "<p>x</p>", outbox_category="invitation"
        )

    assert msg_id is None
    assert client.post.await_count == 1  # 4xx is not retried
    service._spill_to_outbox.assert_awaited_once()


@pytest.mark.asyncio
async def test_resend_server_error_retries_then_spills():
    service = _service()
    cm, client = _mock_httpx_client(_FakeResponse(503, text="unavailable"))
    service._spill_to_outbox = AsyncMock()

    with patch("httpx.AsyncClient", return_value=cm), \
         patch("asyncio.sleep", new=AsyncMock()):
        msg_id = await service._send_email(
            "a@b.com", "s", "<p>x</p>", outbox_category="report"
        )

    assert msg_id is None
    assert client.post.await_count == 3  # initial + 2 retries
    service._spill_to_outbox.assert_awaited_once()


@pytest.mark.asyncio
async def test_dev_mode_sends_nothing():
    service = _service(EMAIL_ENABLED=False)
    with patch("httpx.AsyncClient") as client_cls:
        msg_id = await service._send_email("a@b.com", "s", "<p>x</p>")
    assert msg_id is None
    client_cls.assert_not_called()


# =============================================================================
# Webhook signatures (Svix)
# =============================================================================

def _sign(secret: str, msg_id: str, ts: str, body: bytes) -> str:
    import base64, hashlib, hmac
    key = base64.b64decode(secret.split("_", 1)[1])
    digest = hmac.new(key, f"{msg_id}.{ts}.".encode() + body, hashlib.sha256).digest()
    return "v1," + base64.b64encode(digest).decode()


def test_webhook_signature_verification():
    import base64, time
    from app.services import resend_client

    secret = "whsec_" + base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
    body = b'{"type":"email.delivered","data":{"to":["a@b.com"]}}'
    ts = str(int(time.time()))
    headers = {"svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": _sign(secret, "msg_1", ts, body)}

    assert resend_client.verify_webhook(body, headers, secret) is True
    assert resend_client.verify_webhook(body + b" ", headers, secret) is False
    assert resend_client.verify_webhook(body, headers, None) is False  # fail closed
    old = str(int(time.time()) - 3600)
    stale = {"svix-id": "msg_1", "svix-timestamp": old, "svix-signature": _sign(secret, "msg_1", old, body)}
    assert resend_client.verify_webhook(body, stale, secret) is False


@pytest.mark.asyncio
async def test_marketing_contact_maps_legacy_fields_and_segments():
    service = _service()
    cm, client = _mock_httpx_client(_FakeResponse(201, {"object": "contact", "id": "c1"}))
    with patch("httpx.AsyncClient", return_value=cm), \
         patch("app.services.resend_client.settings.RESEND_API_KEY", "re_test_key"):
        ok = await service.add_marketing_contact(
            "p@example.com", "Pat", list_ids=["seg_1"], custom_fields={"e1_T": "invite", "e5_T": ""},
        )
    assert ok is True
    body = client.post.call_args.kwargs["json"]
    assert client.post.call_args.args[0] == "https://api.resend.com/contacts"
    assert body["segments"] == [{"id": "seg_1"}]
    assert body["properties"] == {"signup_source": "invite"}
