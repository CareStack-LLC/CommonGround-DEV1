"""Self-reported ClearFund payments are "Reported by <parent>" until confirmed.

Owner decision (Dec 2026): money a parent says they paid (no Stripe check)
shows in the ledger as pending confirmation, the other parent is notified and
can confirm or dispute (with a note), the reporter can withdraw before
confirmation, and only confirmed (or Stripe-verified) payments count as paid.
"""

from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user

from app.models.clearfund import Obligation, ObligationFunding
from app.models.notification import Notification
from app.models.payment import PaymentLedger
from app.schemas.clearfund import FundingCreate
from app.services.clearfund import ClearFundService, LedgerService


@pytest_asyncio.fixture
async def env(monkeypatch):
    from app.services.notification_service import notification_service

    monkeypatch.setattr(notification_service, "_dispatch_email", lambda *a, **k: None)
    engine, db = await make_session()
    a, b, x, y = make_user("alex"), make_user("sam"), make_user("x"), make_user("y")
    fam, other_fam = make_family(a, b), make_family(x, y)
    db.add_all([a, b, x, y, fam, other_fam])
    await db.commit()
    ob = Obligation(family_file_id=fam.id, source_type="request", purpose_category="medical",
                    title="Dentist", child_ids=[], total_amount=Decimal("100"),
                    petitioner_share=Decimal("50"), respondent_share=Decimal("50"),
                    petitioner_percentage=50, status="open", created_by=a.id)
    db.add(ob)
    await db.flush()
    db.add_all([
        ObligationFunding(obligation_id=ob.id, parent_id=a.id, amount_required=Decimal("50"),
                          amount_funded=Decimal("0")),
        ObligationFunding(obligation_id=ob.id, parent_id=b.id, amount_required=Decimal("50"),
                          amount_funded=Decimal("0")),
    ])
    await db.commit()
    yield SimpleNamespace(db=db, a=a, b=b, x=x, y=y, fam=fam, ob=ob, svc=ClearFundService(db))
    await db.close()
    await engine.dispose()


async def _report(e, amount="50", who=None):
    funding = await e.svc.record_funding(e.ob.id, FundingCreate(amount=Decimal(amount), payment_method="cash"),
                                         who or e.b)
    return funding.reported_entry


async def _balance(e):
    return await e.svc.get_balance_summary(e.fam.id, e.a)


@pytest.mark.asyncio
async def test_reported_payment_is_pending_and_does_not_count(env):
    e = env
    entry = await _report(e)
    assert entry.confirmation_status == "pending_confirmation" and entry.reported_by == e.b.id
    bal = await _balance(e)
    assert bal.respondent_balance == Decimal("50")  # B still owes all of it
    assert bal.respondent_owes_petitioner == Decimal("50")
    await e.db.refresh(e.ob)
    assert e.ob.amount_funded == Decimal("0") and e.ob.status == "open"
    # visible in the ledger, with who reported it
    entries, total = await LedgerService(e.db).get_ledger_entries(e.fam.id, e.a)
    assert total == 1 and entries[0].reported_by == e.b.id
    # the other parent (A) is notified in-app
    notes = (await e.db.execute(select(Notification).where(Notification.user_id == e.a.id))).scalars().all()
    assert any("reported" in n.title and n.metadata_json.get("ledger_entry_id") == entry.id for n in notes)


@pytest.mark.asyncio
async def test_confirmed_payment_counts(env):
    e = env
    entry = await _report(e)
    confirmed = await e.svc.confirm_reported_payment(entry.id, e.a)
    assert confirmed.confirmation_status == "confirmed" and confirmed.confirmed_by == e.a.id
    bal = await _balance(e)
    assert bal.respondent_balance == Decimal("0")
    assert bal.respondent_owes_petitioner == Decimal("0")
    await e.db.refresh(e.ob)
    assert e.ob.amount_funded == Decimal("50") and e.ob.status == "partially_funded"
    # reporter is told
    notes = (await e.db.execute(select(Notification).where(Notification.user_id == e.b.id))).scalars().all()
    assert any(n.title == "Payment confirmed" for n in notes)
    with pytest.raises(HTTPException) as err:  # can't confirm twice
        await e.svc.confirm_reported_payment(entry.id, e.a)
    assert err.value.status_code == 409


@pytest.mark.asyncio
async def test_disputed_payment_stays_visible_and_does_not_count(env):
    e = env
    entry = await _report(e)
    with pytest.raises(HTTPException) as err:
        await e.svc.dispute_reported_payment(entry.id, e.a, "  ")
    assert err.value.status_code == 400
    disputed = await e.svc.dispute_reported_payment(entry.id, e.a, "No cash received")
    assert disputed.confirmation_status == "disputed" and disputed.dispute_note == "No cash received"
    bal = await _balance(e)
    assert bal.respondent_balance == Decimal("50")
    entries, _ = await LedgerService(e.db).get_ledger_entries(e.fam.id, e.b)
    assert entries[0].dispute_note == "No cash received"
    notes = (await e.db.execute(select(Notification).where(Notification.user_id == e.b.id))).scalars().all()
    assert any("No cash received" in n.body for n in notes)


@pytest.mark.asyncio
async def test_reporter_can_withdraw_before_confirmation(env):
    e = env
    entry = await _report(e)
    with pytest.raises(HTTPException) as err:  # only the reporter withdraws
        await e.svc.withdraw_reported_payment(entry.id, e.a)
    assert err.value.status_code == 403
    w = await e.svc.withdraw_reported_payment(entry.id, e.b)
    assert w.confirmation_status == "withdrawn"
    assert (await _balance(e)).respondent_balance == Decimal("50")
    with pytest.raises(HTTPException) as err:  # withdrawn can't be confirmed
        await e.svc.confirm_reported_payment(entry.id, e.a)
    assert err.value.status_code == 409
    # withdrawing frees the share to be reported again
    again = await _report(e)
    assert again.amount == Decimal("50")
    await e.svc.confirm_reported_payment(again.id, e.a)
    with pytest.raises(HTTPException) as err:  # confirmed can't be withdrawn
        await e.svc.withdraw_reported_payment(again.id, e.b)
    assert err.value.status_code == 409


@pytest.mark.asyncio
async def test_only_the_other_parent_of_that_family_can_confirm(env):
    e = env
    entry = await _report(e)
    for who, code in ((e.b, 403), (e.x, 403), (e.y, 403)):
        with pytest.raises(HTTPException) as err:
            await e.svc.confirm_reported_payment(entry.id, who)
        assert err.value.status_code == code
        with pytest.raises(HTTPException) as err:
            await e.svc.dispute_reported_payment(entry.id, who, "nope")
        assert err.value.status_code == code
    for who in (e.x, e.y):
        with pytest.raises(HTTPException) as err:
            await e.svc.withdraw_reported_payment(entry.id, who)
        assert err.value.status_code == 403
    with pytest.raises(HTTPException) as err:
        await e.svc.confirm_reported_payment("missing-id", e.a)
    assert err.value.status_code == 404
    assert (await _balance(e)).respondent_balance == Decimal("50")


@pytest.mark.asyncio
async def test_stripe_verified_payment_counts_immediately(env):
    e = env
    pi = SimpleNamespace(status="succeeded", amount_received=5000, amount=5000, metadata={})
    with patch("app.core.config.settings.STRIPE_SECRET_KEY", "sk_test_x"), \
         patch("stripe.PaymentIntent.retrieve", return_value=pi):
        funding = await e.svc.record_funding(
            e.ob.id, FundingCreate(amount=Decimal("50"), stripe_payment_intent_id="pi_123"), e.b)
    assert getattr(funding, "reported_entry", None) is None and funding.amount_funded == Decimal("50")
    row = (await e.db.execute(select(PaymentLedger))).scalar_one()
    assert row.confirmation_status == "verified"
    assert (await _balance(e)).respondent_balance == Decimal("0")
    with pytest.raises(HTTPException) as err:  # nothing to confirm
        await e.svc.confirm_reported_payment(row.id, e.a)
    assert err.value.status_code == 409


@pytest.mark.asyncio
async def test_prepayment_credit_waits_for_confirmation(env):
    e = env
    ledger = LedgerService(e.db)
    credit = await ledger.record_prepayment(e.fam.id, Decimal("20"), "paid ahead in cash", e.a)
    assert credit.confirmation_status == "pending_confirmation" and credit.fifo_remaining == Decimal("0")
    assert (await _balance(e)).petitioner_balance == Decimal("50")
    with pytest.raises(HTTPException) as err:
        await e.svc.confirm_reported_payment(credit.id, e.a)
    assert err.value.status_code == 403
    await e.svc.confirm_reported_payment(credit.id, e.b)
    await e.db.refresh(credit)
    assert credit.fifo_remaining == Decimal("20")
    assert (await _balance(e)).petitioner_balance == Decimal("30")


@pytest.mark.asyncio
async def test_legacy_rows_still_count(env):
    e = env
    e.db.add(PaymentLedger(family_file_id=e.fam.id, entry_type="payment", obligor_id=e.b.id,
                           obligee_id=e.a.id, amount=Decimal("10"), running_balance=Decimal("0"),
                           description="old row"))
    await e.db.commit()
    assert (await _balance(e)).respondent_balance == Decimal("40")
