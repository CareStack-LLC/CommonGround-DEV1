"""Background jobs behind the superadmin portal."""
import pytest

from app.models.inbox import EmailDigest
from app.worker import email_monitor_worker, rolling_generator


@pytest.mark.asyncio
async def test_digest_email_accepts_emaildigest_row(monkeypatch):
    sent = {}

    async def fake_send_admin_email(subject, body):
        sent["subject"], sent["body"] = subject, body
        return True

    import app.services.email as email_mod
    monkeypatch.setattr(email_mod, "send_admin_email", fake_send_admin_email)

    digest = EmailDigest(
        total_emails=3, urgent_count=1,
        summary_json={
            "by_category": {"support": 2, "sales": 1},
            "emails": [{"subject": "Help", "from": "a@x.com", "is_urgent": True, "summary": "Needs reply"}],
        },
    )
    await email_monitor_worker._send_digest_email(digest)
    assert "3 emails processed" in sent["subject"]
    assert "URGENT Help from a@x.com" in sent["body"]
    assert "support: 2" in sent["body"]


@pytest.mark.asyncio
async def test_rolling_generator_delegates_to_schedule_roller(monkeypatch):
    from app.services import schedule_roller

    async def fake_exchanges(db):
        return schedule_roller.RollSummary(exchange_instances_created=4)

    async def fake_obligations(db):
        return schedule_roller.RollSummary(obligation_children_created=2)

    monkeypatch.setattr(schedule_roller, "roll_custody_exchanges", fake_exchanges)
    monkeypatch.setattr(schedule_roller, "roll_obligations", fake_obligations)
    assert await rolling_generator._roll_exchange_instances(None) == 4
    assert await rolling_generator._roll_obligation_instances(None) == 2
