"""Guards against error storms that exhausted the Sentry quota."""
import pytest

from app.services.aria3 import engine
from app.services.email import EmailService


class _Unauthorized(Exception):
    status_code = 401


class _Unavailable(Exception):
    status_code = 503


def _svc(monkeypatch, exc):
    svc = EmailService()
    svc.enabled = True
    calls = {"deliver": 0, "captured": 0, "spilled": 0}

    async def deliver(*a, **k):
        calls["deliver"] += 1
        raise exc

    async def spill(*a, **k):
        calls["spilled"] += 1

    async def no_sleep(_s):
        return None

    monkeypatch.setattr(svc, "_deliver_once", deliver)
    monkeypatch.setattr(svc, "_spill_to_outbox", spill)
    import app.services.email as email_mod
    monkeypatch.setattr(email_mod, "capture_error", lambda *a, **k: calls.__setitem__("captured", calls["captured"] + 1))
    import asyncio
    monkeypatch.setattr(asyncio, "sleep", no_sleep)
    return svc, calls


@pytest.mark.asyncio
async def test_permanent_email_failure_is_not_retried_and_reported_once(monkeypatch):
    svc, calls = _svc(monkeypatch, _Unauthorized("Maximum credits exceeded"))
    assert await svc._send_email("a@example.com", "s", "<p>x</p>") is None
    assert calls == {"deliver": 1, "captured": 1, "spilled": 1}


@pytest.mark.asyncio
async def test_transient_email_failure_retries_then_reports_once(monkeypatch):
    svc, calls = _svc(monkeypatch, _Unavailable("down"))
    assert await svc._send_email("a@example.com", "s", "<p>x</p>") is None
    assert calls == {"deliver": 3, "captured": 1, "spilled": 1}


def test_aria_ai_outage_alert_is_throttled(monkeypatch):
    sent = []
    import sentry_sdk
    monkeypatch.setattr(sentry_sdk, "capture_message", lambda *a, **k: sent.append(a[0]))
    now = [10_000.0]
    monkeypatch.setattr(engine.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(engine, "_ai_alert_last", 0.0)
    for _ in range(50):
        engine._alert_ai_unavailable("down")
    assert len(sent) == 1
    now[0] += engine._AI_ALERT_EVERY + 1
    engine._alert_ai_unavailable("down")
    assert len(sent) == 2
