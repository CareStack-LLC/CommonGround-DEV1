"""ClearFund payments: no double charges, payouts never undo a charge, Checkout credited."""

from datetime import date
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import webhook as webhook_ep
from app.models.clearfund import Obligation
from app.models.wallet import Payout, Wallet, WalletFunding
from app.services import wallet_service as ws_module
from app.services.wallet_service import wallet_service


class FakeStripe:
    def __init__(self):
        self.intents, self.transfers, self.fail_transfers = [], [], False

    async def create_payment_intent(self, **kw):
        self.intents.append(kw)
        n = len(self.intents)
        return {"payment_intent_id": f"pi_{n}", "charge_id": f"ch_{n}", "status": "succeeded"}

    async def create_transfer(self, **kw):
        if self.fail_transfers:
            raise RuntimeError("insufficient available balance")
        self.transfers.append(kw)
        return {"transfer_id": f"tr_{len(self.transfers)}", "status": "pending"}

    async def get_payment_intent(self, pi):
        return {"status": "succeeded", "charge_id": "ch_checkout"}

    def calculate_stripe_fee(self, amount, source):
        return Decimal("0")


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    obligation = Obligation(
        id=new_id(), family_file_id=fam.id, source_type="request", purpose_category="medical",
        title="Dentist", child_ids=[], total_amount=Decimal("100"), petitioner_share=Decimal("50"),
        respondent_share=Decimal("50"), petitioner_percentage=50, status="open",
        amount_funded=Decimal("0"), amount_spent=Decimal("0"), amount_verified=Decimal("0"),
        verification_required=False, receipt_required=False, receipt_deadline_hours=72,
        is_recurring=False, created_by=a.id,
    )
    wallet_a = Wallet(id=new_id(), owner_type="parent", owner_id=a.id, wallet_type="parent",
                      stripe_account_id="acct_a", onboarding_completed=True, charges_enabled=True,
                      payouts_enabled=True, is_active=True)
    db.add_all([a, b, fam, obligation, wallet_a])
    await db.commit()
    fake = FakeStripe()
    monkeypatch.setattr(ws_module, "stripe_service", fake)
    monkeypatch.setattr(webhook_ep, "stripe_service", fake)
    yield {"db": db, "a": a, "b": b, "ob": obligation, "wa": wallet_a, "stripe": fake}
    await db.close()
    await engine.dispose()


async def _pay(ctx, payer, amount, key=None):
    f = await wallet_service.pay_obligation(
        db=ctx["db"], wallet=None, payer_id=payer.id, obligation_id=ctx["ob"].id,
        amount=Decimal(amount), payment_source="card", payment_method_id="pm_x",
        idempotency_key=key,
    )
    await ctx["db"].commit()
    return f


@pytest.mark.asyncio
async def test_same_attempt_key_charges_once(ctx):
    f1 = await _pay(ctx, ctx["b"], "50", key="attempt-1")
    f2 = await _pay(ctx, ctx["b"], "50", key="attempt-1")
    assert f1.id == f2.id and len(ctx["stripe"].intents) == 1
    assert ctx["stripe"].intents[0]["idempotency_key"] == f"obligation_{ctx['b'].id}_attempt-1"


@pytest.mark.asyncio
async def test_keyless_double_submit_is_refused(ctx):
    await _pay(ctx, ctx["b"], "50")
    with pytest.raises(ValueError, match="just made"):
        await _pay(ctx, ctx["b"], "50")
    assert len(ctx["stripe"].intents) == 1


@pytest.mark.asyncio
async def test_payout_failure_keeps_the_charge_and_retries_with_source_transaction(ctx):
    ctx["stripe"].fail_transfers = True
    await _pay(ctx, ctx["b"], "50", key="k1")
    funding = await _pay(ctx, ctx["a"], "50", key="k2")  # fully funded -> payout attempted
    assert funding.status == "completed"  # the charge was NOT rolled back
    payout = (await ctx["db"].execute(select(Payout))).scalar_one()
    assert payout.status == "failed"

    ctx["stripe"].fail_transfers = False
    sent = await wallet_service.retry_pending_payouts(ctx["db"])
    assert sent == 1
    await ctx["db"].refresh(payout)
    assert payout.status == "in_transit"
    sources = sorted(t["source_transaction"] for t in ctx["stripe"].transfers)
    assert sources == ["ch_1", "ch_2"]  # each transfer tied to its funding charge
    assert sum(t["amount"] for t in ctx["stripe"].transfers) == Decimal("100")

    # Retrying again sends nothing new.
    assert await wallet_service.retry_pending_payouts(ctx["db"]) == 0
    assert len(ctx["stripe"].transfers) == 2


@pytest.mark.asyncio
async def test_checkout_contribution_is_credited_once_and_only_when_paid(ctx):
    db, ob = ctx["db"], ctx["ob"]
    base = {"session_id": "cs_1", "payment_intent_id": "pi_cs", "amount_total": 5000,
            "metadata": {"commonground_flow": "obligation_funding", "obligation_id": ob.id,
                         "payer_user_id": ctx["b"].id}}

    await webhook_ep.handle_checkout_completed(db, {**base, "payment_status": "unpaid",
                                                    "event_type": "checkout.session.completed"})
    await db.commit()
    assert (await db.execute(select(WalletFunding))).scalars().all() == []

    for _ in range(2):  # async success, then a duplicate delivery
        await webhook_ep.handle_checkout_completed(db, {**base, "payment_status": "paid",
                                                        "event_type": "checkout.session.async_payment_succeeded"})
        await db.commit()
    fundings = (await db.execute(select(WalletFunding))).scalars().all()
    assert len(fundings) == 1 and fundings[0].amount == Decimal("50")
    assert fundings[0].stripe_charge_id == "ch_checkout"
    await db.refresh(ob)
    assert ob.amount_funded == Decimal("50") and ob.status == "partially_funded"
