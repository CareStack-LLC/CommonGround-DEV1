"""Payments hardening: wallet IDORs, Stripe webhook crash, durable dedup, rate limit.

Regressions:
- Wallet endpoints (funding status, child wallet summary/create/contributions,
  family wallets, pay-obligation) did not check the caller belonged to the family.
- `_handle_obligation_payment_success` used `datetime` before a function-local
  `from datetime import datetime`, raising UnboundLocalError on every async
  (3DS/ACH) obligation payment, so Stripe retried for days.
- Webhook dedup was in-memory per process while 2 API instances run.
- `/webhooks/stripe` fell into the 10/min/IP payment rate-limit bucket.
"""

import ast
import inspect
import textwrap
from datetime import date
from decimal import Decimal

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import wallet as wallet_ep
from app.api.v1.endpoints import webhook as webhook_ep
from app.core.rate_limit import _get_rate_limit
from app.models.child import Child
from app.models.clearfund import Obligation
from app.schemas.wallet import ObligationPaymentCreate


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, outsider = make_user("a"), make_user("b"), make_user("outsider")
    fam = make_family(a, b)
    child = Child(
        id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="Test",
        date_of_birth=date(2016, 5, 1),
    )
    obligation = Obligation(
        id=new_id(), family_file_id=fam.id, source_type="request",
        purpose_category="medical", title="Dentist", child_ids=[child.id],
        total_amount=Decimal("100"), petitioner_share=Decimal("50"),
        respondent_share=Decimal("50"), petitioner_percentage=50, status="open",
        amount_funded=Decimal("0"), amount_spent=Decimal("0"),
        amount_verified=Decimal("0"), verification_required=False,
        receipt_required=False, receipt_deadline_hours=72, is_recurring=False,
        created_by=a.id,
    )
    db.add_all([a, b, outsider, fam, child, obligation])
    await db.commit()
    yield {"db": db, "a": a, "outsider": outsider, "fam": fam, "child": child,
           "obligation": obligation}
    await db.close()
    await engine.dispose()


async def _expect_404(coro):
    with pytest.raises(HTTPException) as exc:
        await coro
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_outsider_blocked_from_every_family_money_endpoint(ctx):
    db, x = ctx["db"], ctx["outsider"]
    await _expect_404(wallet_ep.get_obligation_funding_status(
        obligation_id=ctx["obligation"].id, current_user=x, db=db))
    await _expect_404(wallet_ep.get_child_wallet_summary(
        child_id=ctx["child"].id, current_user=x, db=db))
    await _expect_404(wallet_ep.list_child_contributions(
        child_id=ctx["child"].id, page=1, page_size=20, current_user=x, db=db))
    await _expect_404(wallet_ep.create_child_wallet(
        child_id=ctx["child"].id, family_file_id=ctx["fam"].id, display_name=None,
        current_user=x, db=db))
    await _expect_404(wallet_ep.get_family_wallets(
        family_file_id=ctx["fam"].id, current_user=x, db=db))
    await _expect_404(wallet_ep.pay_obligation(
        data=ObligationPaymentCreate(
            obligation_id=ctx["obligation"].id, amount=Decimal("50"),
            payment_source="card", payment_method_id="pm_test"),
        current_user=x, db=db))


@pytest.mark.asyncio
async def test_parent_passes_the_checks(ctx):
    db, a = ctx["db"], ctx["a"]
    ob = await wallet_ep._require_obligation_parent(db, ctx["obligation"].id, a)
    assert ob.id == ctx["obligation"].id
    child = await wallet_ep._require_child_parent(db, ctx["child"].id, a)
    assert child.id == ctx["child"].id
    await wallet_ep._require_family_parent(db, ctx["fam"].id, a)


@pytest.mark.asyncio
async def test_child_wallet_cannot_be_created_under_another_family(ctx):
    other = make_family(ctx["a"], None)
    ctx["db"].add(other)
    await ctx["db"].commit()
    await _expect_404(wallet_ep.create_child_wallet(
        child_id=ctx["child"].id, family_file_id=other.id, display_name=None,
        current_user=ctx["a"], db=ctx["db"]))


def test_obligation_webhook_handler_has_no_local_datetime_shadow():
    """A local `datetime` import after first use raises UnboundLocalError."""
    src = textwrap.dedent(inspect.getsource(webhook_ep._handle_obligation_payment_success))
    for node in ast.walk(ast.parse(src)):
        if isinstance(node, ast.ImportFrom) and node.module == "datetime":
            assert all(alias.name != "datetime" for alias in node.names)


def test_webhooks_are_not_in_the_payment_rate_bucket():
    assert _get_rate_limit("/api/v1/webhooks/stripe")[2] == "general"
    assert _get_rate_limit("/api/v1/wallets/pay-obligation")[2] == "payment"


@pytest.mark.asyncio
async def test_webhook_dedup_is_durable(ctx):
    db = ctx["db"]
    assert not await webhook_ep._already_processed(db, "evt_123")
    webhook_ep._record_processed(db, "evt_123", "payment_intent.succeeded")
    await db.commit()
    assert await webhook_ep._already_processed(db, "evt_123")


@pytest.mark.asyncio
async def test_bad_webhook_signature_is_400_not_500(ctx, monkeypatch):
    import stripe
    from starlette.requests import Request

    def bad_signature(payload, sig):
        raise stripe.error.SignatureVerificationError("bad sig", sig)

    monkeypatch.setattr(webhook_ep.stripe_service, "verify_webhook_signature", bad_signature)

    async def receive():
        return {"type": "http.request", "body": b"{}", "more_body": False}

    request = Request(
        {"type": "http", "method": "POST", "path": "/api/v1/webhooks/stripe",
         "headers": [(b"stripe-signature", b"t=1,v1=bad")]},
        receive,
    )
    with pytest.raises(HTTPException) as exc:
        await webhook_ep.handle_stripe_webhook(request=request, db=ctx["db"])
    assert exc.value.status_code == 400


def test_page_reads_use_the_general_limit_actions_stay_strict():
    """The substring buckets 429'd ordinary page loads (reports list, wallet)."""
    from app.core.rate_limit import _get_rate_limit

    assert _get_rate_limit("/api/v1/parent-reports/family/x", "GET")[2] == "general"
    assert _get_rate_limit("/api/v1/reports/family/x", "GET")[2] == "general"
    assert _get_rate_limit("/api/v1/wallets/child/me/summary", "GET")[2] == "general"
    assert _get_rate_limit("/api/v1/parent-reports/generate/custody_time", "POST")[2] == "export"
    assert _get_rate_limit("/api/v1/exports/abc/download", "GET")[2] == "export"
    assert _get_rate_limit("/api/v1/wallets/pay-obligation", "POST")[2] == "payment"
    assert _get_rate_limit("/api/v1/messages/abc/attachment", "POST")[2] == "upload"
    assert _get_rate_limit("/api/v1/auth/login", "POST")[2] == "auth"
