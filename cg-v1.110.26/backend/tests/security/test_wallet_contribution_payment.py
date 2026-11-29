"""Child-wallet contributions: PaymentIntent + webhook credit.

Regression: the contribute modal sent the literal ``payment_method_id='pm_xxx'``
and the endpoint tried to confirm a charge with it, so every contribution
failed at Stripe. The endpoint also accepted unauthenticated callers.

Now: a parent of the child's family gets an unconfirmed PaymentIntent's
``client_secret`` (the browser confirms it with Stripe Elements), the row is
``pending``, and only ``payment_intent.succeeded`` credits the wallet, once.

Stripe is mocked throughout; nothing here calls the network.
"""

import json
from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
import pytest_asyncio
import stripe
from fastapi import HTTPException
from sqlalchemy import func, select
from starlette.requests import Request

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import wallet as wallet_ep
from app.api.v1.endpoints import webhook as webhook_ep
from app.models.child import Child
from app.models.wallet import ChildWalletContribution, Wallet, WalletTransaction
from app.schemas.wallet import ChildContributionCreate
from app.services.stripe_service import stripe_service


class FakeStripe:
    """Stands in for the Stripe API: idempotent PaymentIntent creation."""

    def __init__(self):
        self.by_key: dict[str, dict] = {}
        self.params_by_key: dict[str, dict] = {}
        self.intents: dict[str, dict] = {}
        self.create_calls: list[dict] = []

    async def create_payment_intent(self, **kwargs):
        self.create_calls.append(kwargs)
        key = kwargs["idempotency_key"]
        first = self.params_by_key.setdefault(key, kwargs)
        if first != kwargs:
            # Real Stripe: "Keys for idempotent requests can only be used with
            # the same parameters they were first used with."
            raise stripe.error.IdempotencyError("idempotency key reused with different params")
        if key not in self.by_key:  # Stripe replays the first response for a key
            pi_id = f"pi_test_{len(self.intents) + 1}"
            intent = {
                "payment_intent_id": pi_id,
                "client_secret": f"{pi_id}_secret_abc",
                "status": "requires_payment_method",
                "amount": kwargs["amount"],
                "amount_received": Decimal(0),
                "charge_id": None,
                "requires_action": False,
                "metadata": dict(kwargs["metadata"]),
            }
            self.by_key[key] = intent
            self.intents[pi_id] = intent
        return dict(self.by_key[key])

    def succeed(self, pi_id: str):
        intent = self.intents[pi_id]
        intent.update(status="succeeded", amount_received=intent["amount"], charge_id="ch_test_1")

    async def get_payment_intent(self, pi_id: str):
        intent = self.intents[pi_id]
        return {k: intent[k] for k in
                ("payment_intent_id", "status", "amount", "amount_received", "charge_id", "metadata")}


@pytest.fixture
def fake_stripe(monkeypatch):
    fake = FakeStripe()
    monkeypatch.setattr(stripe_service, "create_payment_intent", fake.create_payment_intent)
    monkeypatch.setattr(stripe_service, "get_payment_intent", fake.get_payment_intent)
    return fake


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, outsider = make_user("a"), make_user("b"), make_user("outsider")
    fam = make_family(a, b)
    child = Child(
        id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="Test",
        date_of_birth=date(2016, 5, 1),
    )
    wallet = Wallet(
        id=new_id(), owner_type="child", owner_id=child.id, family_file_id=fam.id,
        wallet_type="child_ledger", onboarding_completed=True, charges_enabled=False,
        payouts_enabled=False, is_active=True,
    )
    db.add_all([a, b, outsider, fam, child, wallet])
    await db.commit()
    yield {"db": db, "a": a, "b": b, "outsider": outsider, "child": child, "wallet": wallet}
    await db.close()
    await engine.dispose()


def _body(key="attempt-0001", amount="25.00"):
    return ChildContributionCreate(amount=Decimal(amount), idempotency_key=key, purpose="birthday")


async def _contribute(ctx, user, key="attempt-0001", amount="25.00"):
    return await wallet_ep.contribute_to_child(
        child_id=ctx["child"].id, data=_body(key, amount), current_user=user, db=ctx["db"],
    )


async def _credits(db, wallet_id) -> int:
    return (await db.execute(
        select(func.count()).select_from(WalletTransaction).where(
            WalletTransaction.wallet_id == wallet_id,
            WalletTransaction.transaction_type == "gift_received",
        )
    )).scalar()


def _webhook_request(event_id: str):
    async def receive():
        return {"type": "http.request", "body": json.dumps({"id": event_id}).encode(),
                "more_body": False}

    return Request(
        {"type": "http", "method": "POST", "path": "/api/v1/webhooks/stripe",
         "headers": [(b"stripe-signature", b"t=1,v1=sig")]},
        receive,
    )


def _patch_webhook(monkeypatch, pi_id: str, metadata: dict):
    """Signature check passes; the event is a payment_intent.succeeded for pi_id."""
    monkeypatch.setattr(stripe_service, "verify_webhook_signature",
                        lambda payload, sig: SimpleNamespace(id=json.loads(payload)["id"]))
    monkeypatch.setattr(stripe_service, "handle_webhook_event", lambda event: {
        "event_id": event.id,
        "event_type": "payment_intent.succeeded",
        "payment_intent_id": pi_id,
        "metadata": metadata,
    })
    webhook_ep._processed_events.clear()  # exercise the durable (DB) dedup, not the memo


@pytest.mark.asyncio
async def test_contribution_returns_client_secret_and_pending_record(ctx, fake_stripe):
    resp = await _contribute(ctx, ctx["a"])

    assert resp.client_secret == f"{resp.stripe_payment_intent_id}_secret_abc"
    assert resp.status == "pending"
    assert resp.requires_action is True
    assert resp.amount == Decimal("25.00")

    row = (await ctx["db"].execute(
        select(ChildWalletContribution).where(ChildWalletContribution.id == resp.id)
    )).scalar_one()
    assert row.status == "pending"
    assert row.contributor_user_id == ctx["a"].id
    assert row.stripe_payment_intent_id == resp.stripe_payment_intent_id
    assert "client_secret" not in (row.extra_data or {})  # never stored

    call = fake_stripe.create_calls[0]
    assert call["confirm"] is False
    assert "payment_method_id" not in call and "payment_method_types" not in call
    assert call["metadata"] == {
        "type": "child_contribution",
        "contribution_id": resp.id,
        "child_wallet_id": ctx["wallet"].id,
        "child_id": ctx["child"].id,
        "family_file_id": ctx["wallet"].family_file_id,
        "contributor_user_id": ctx["a"].id,
    }
    assert call["idempotency_key"] == f"child_contrib:{ctx['a'].id}:{ctx['child'].id}:attempt-0001"

    # Nothing credited before the webhook.
    assert await _credits(ctx["db"], ctx["wallet"].id) == 0


@pytest.mark.asyncio
async def test_same_attempt_key_returns_same_payment_intent(ctx, fake_stripe):
    first = await _contribute(ctx, ctx["a"], key="attempt-same")
    second = await _contribute(ctx, ctx["a"], key="attempt-same")
    other = await _contribute(ctx, ctx["a"], key="attempt-other")

    assert second.stripe_payment_intent_id == first.stripe_payment_intent_id
    assert second.id == first.id
    assert second.client_secret == first.client_secret
    assert other.stripe_payment_intent_id != first.stripe_payment_intent_id

    rows = (await ctx["db"].execute(
        select(func.count()).select_from(ChildWalletContribution)
    )).scalar()
    assert rows == 2


@pytest.mark.asyncio
async def test_retry_after_lost_response_reuses_intent_and_keeps_webhook_id(ctx, fake_stripe):
    """The first request reached Stripe but its DB write was lost (crash / rollback)."""
    first = await _contribute(ctx, ctx["a"], key="attempt-lost")
    pi_id = first.stripe_payment_intent_id
    await ctx["db"].execute(
        ChildWalletContribution.__table__.delete().where(ChildWalletContribution.id == first.id)
    )
    await ctx["db"].commit()

    retry = await _contribute(ctx, ctx["a"], key="attempt-lost")
    assert retry.stripe_payment_intent_id == pi_id
    # The row id matches the contribution_id already in the PaymentIntent metadata,
    # so the webhook will find it.
    assert retry.id == fake_stripe.intents[pi_id]["metadata"]["contribution_id"]


@pytest.mark.asyncio
async def test_changed_amount_with_same_key_is_refused_not_double_charged(ctx, fake_stripe):
    await _contribute(ctx, ctx["a"], key="attempt-amt", amount="25.00")
    with pytest.raises(HTTPException) as exc:
        await _contribute(ctx, ctx["a"], key="attempt-amt", amount="30.00")
    assert exc.value.status_code == 502
    assert len(fake_stripe.intents) == 1


@pytest.mark.asyncio
async def test_attempt_keys_are_scoped_per_parent(ctx, fake_stripe):
    mine = await _contribute(ctx, ctx["a"], key="attempt-shared")
    theirs = await _contribute(ctx, ctx["b"], key="attempt-shared")
    assert mine.stripe_payment_intent_id != theirs.stripe_payment_intent_id


@pytest.mark.asyncio
async def test_non_parent_gets_404_and_no_payment_intent(ctx, fake_stripe):
    with pytest.raises(HTTPException) as exc:
        await _contribute(ctx, ctx["outsider"])
    assert exc.value.status_code == 404
    assert fake_stripe.create_calls == []


@pytest.mark.asyncio
async def test_webhook_credits_once_and_duplicate_credits_nothing(ctx, fake_stripe, monkeypatch):
    db = ctx["db"]
    resp = await _contribute(ctx, ctx["a"])
    pi_id = resp.stripe_payment_intent_id
    fake_stripe.succeed(pi_id)
    _patch_webhook(monkeypatch, pi_id, fake_stripe.intents[pi_id]["metadata"])

    result = await webhook_ep.handle_stripe_webhook(request=_webhook_request("evt_c1"), db=db)
    assert result.success and result.message == "Processed payment_intent.succeeded"

    row = (await db.execute(
        select(ChildWalletContribution).where(ChildWalletContribution.id == resp.id)
    )).scalar_one()
    await db.refresh(row)
    assert row.status == "completed"
    assert row.wallet_transaction_id
    assert await _credits(db, ctx["wallet"].id) == 1

    # Stripe redelivers the same event: the durable dedup skips it.
    dup = await webhook_ep.handle_stripe_webhook(request=_webhook_request("evt_c1"), db=db)
    assert "Duplicate event" in dup.message
    assert await _credits(db, ctx["wallet"].id) == 1

    # A different event for the same PaymentIntent still credits nothing.
    await webhook_ep.handle_stripe_webhook(request=_webhook_request("evt_c2"), db=db)
    assert await _credits(db, ctx["wallet"].id) == 1


@pytest.mark.asyncio
async def test_webhook_does_not_credit_an_unpaid_intent(ctx, fake_stripe, monkeypatch):
    db = ctx["db"]
    resp = await _contribute(ctx, ctx["a"])
    pi_id = resp.stripe_payment_intent_id  # never succeeded at Stripe
    _patch_webhook(monkeypatch, pi_id, fake_stripe.intents[pi_id]["metadata"])

    await webhook_ep.handle_stripe_webhook(request=_webhook_request("evt_forged"), db=db)
    assert await _credits(db, ctx["wallet"].id) == 0


def test_request_rejects_raw_payment_method_and_needs_attempt_key():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        ChildContributionCreate(amount=Decimal("10"))  # no attempt key
    with pytest.raises(ValidationError):
        ChildContributionCreate(amount=Decimal("0.50"), idempotency_key="attempt-0001")
    body = ChildContributionCreate(
        amount=Decimal("10"), idempotency_key="attempt-0001", payment_method_id="pm_xxx",
    )
    assert not hasattr(body, "payment_method_id")
