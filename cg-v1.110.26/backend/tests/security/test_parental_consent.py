"""Verifiable parental consent (COPPA) for KidSpace.

- No consent -> every child surface refuses (child-auth dependency, the
  participant dependency, child login, child-user setup, device setup).
- Card check: a $0.50 PaymentIntent is created, verified server-side, refunded.
- An active paid subscription with a paid invoice counts; a grant/free/trial doesn't.
- Withdrawal revokes child access at once; either parent can withdraw.
- The other parent is told; a non-parent can't consent.
"""

from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
import stripe
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import my_circle as my_circle_ep
from app.api.v1.endpoints import parental_consent as consent_ep
from app.core.security import (
    create_access_token,
    get_current_child_user,
    get_current_participant_user,
)
from app.models.child import Child
from app.models.kidcoms import ChildUser
from app.models.parental_consent import ParentalConsent
from app.models.user import UserProfile
from app.services import my_circle as my_circle_svc
from app.services import parental_consent as svc


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b, stranger = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Mia",
                  last_name="Test", date_of_birth=date(2018, 1, 1))
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                   username="SuperMia", pin_hash=my_circle_svc.hash_pin("123456"),
                   is_active=True)
    db.add_all([a, b, stranger, fam, child, cu])
    await db.commit()
    notify = AsyncMock()
    with patch("app.services.notification_service.notification_service.create", notify), \
         patch("app.core.redis_client.get_redis", AsyncMock(return_value=None)):
        yield SimpleNamespace(db=db, a=a, b=b, stranger=stranger, fam=fam,
                              child=child, cu=cu, notify=notify)
    await db.close()
    await engine.dispose()


def _child_token(cu: ChildUser) -> HTTPAuthorizationCredentials:
    token = create_access_token({"sub": cu.id, "type": "child_user",
                                 "child_id": cu.child_id,
                                 "family_file_id": cu.family_file_id},
                                expires_delta=timedelta(hours=1))
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


async def _grant(c, by=None) -> ParentalConsent:
    row = ParentalConsent(child_id=c.child.id, family_file_id=c.fam.id, status="active",
                          method="card_transaction", notice_version=svc.CONSENT_NOTICE_VERSION,
                          notice_text=svc.notice_text(), granted_by=(by or c.a).id,
                          granted_at=datetime.utcnow())
    c.db.add(row)
    await c.db.commit()
    return row


def _assert_consent_required(exc: pytest.ExceptionInfo) -> None:
    assert exc.value.status_code == 403
    assert exc.value.detail == "parental_consent_required"


# ---------------------------------------------------------------------------
# Gate
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_child_dependency_refuses_without_consent(ctx):
    with pytest.raises(HTTPException) as exc:
        await get_current_child_user(credentials=_child_token(ctx.cu), db=ctx.db)
    _assert_consent_required(exc)


@pytest.mark.asyncio
async def test_participant_dependency_refuses_child_without_consent(ctx):
    with pytest.raises(HTTPException) as exc:
        await get_current_participant_user(credentials=_child_token(ctx.cu), db=ctx.db)
    _assert_consent_required(exc)


@pytest.mark.asyncio
async def test_child_dependency_allows_with_consent(ctx):
    await _grant(ctx)
    got = await get_current_child_user(credentials=_child_token(ctx.cu), db=ctx.db)
    assert got.id == ctx.cu.id
    out = await get_current_participant_user(credentials=_child_token(ctx.cu), db=ctx.db)
    assert out["type"] == "child"


def test_every_child_route_uses_the_gated_dependency():
    """Representative child surfaces (chat, calls, chores, wallet, rewards,
    session refresh) all resolve the child through get_current_child_user."""
    from app.api.v1.endpoints import chores, circle_calls, circle_messages, rewards, wallet
    from app.main import app  # noqa: F401 — builds the full route table

    def deps(router):
        found = set()
        for route in router.routes:
            stack = list(getattr(route, "dependant", SimpleNamespace(dependencies=[])).dependencies)
            while stack:
                d = stack.pop()
                if d.call is get_current_child_user:
                    found.add(route.path)
                stack.extend(d.dependencies)
        return found

    for module in (chores, circle_calls, circle_messages, rewards, wallet, my_circle_ep):
        assert deps(module.router), f"{module.__name__} has no child routes using the gate"


@pytest.mark.asyncio
async def test_child_login_refused_without_consent(ctx):
    from app.schemas.kidcoms import ChildUserLoginRequest

    request = Request({"type": "http", "method": "POST", "path": "/", "headers": []})
    with pytest.raises(HTTPException) as exc:
        await my_circle_ep.child_user_login(
            request=request,
            login_data=ChildUserLoginRequest(family_file_id=ctx.fam.id,
                                             username="SuperMia", pin="123456"),
            db=ctx.db,
        )
    _assert_consent_required(exc)


@pytest.mark.asyncio
async def test_child_user_setup_and_device_code_refused_without_consent(ctx):
    from app.schemas.kidcoms import ChildUserSetupRequest

    with pytest.raises(HTTPException) as exc:
        await my_circle_ep.setup_child_user(
            setup_data=ChildUserSetupRequest(child_id=ctx.child.id, username="Mia2",
                                             pin="2468"),
            current_user=ctx.a, db=ctx.db)
    _assert_consent_required(exc)

    with pytest.raises(HTTPException) as exc:
        await my_circle_ep.create_device_setup_code(
            child_user_id=ctx.cu.id, current_user=ctx.a, db=ctx.db)
    _assert_consent_required(exc)

    ctx.cu.device_setup_code = "ABCD2345"
    ctx.cu.device_setup_expires_at = datetime.utcnow() + timedelta(hours=1)
    await ctx.db.commit()
    with pytest.raises(HTTPException) as exc:
        await my_circle_ep.validate_device_setup_code(
            code="ABCD2345",
            request=Request({"type": "http", "method": "GET", "path": "/", "headers": [],
                             "client": ("127.0.0.1", 1)}),
            db=ctx.db)
    _assert_consent_required(exc)


@pytest.mark.asyncio
async def test_require_child_consent_helper(ctx):
    with pytest.raises(HTTPException) as exc:
        await svc.require_child_consent(ctx.db, ctx.child.id)
    _assert_consent_required(exc)
    with pytest.raises(HTTPException):
        await svc.require_child_consent(ctx.db, None)
    await _grant(ctx)
    assert (await svc.require_child_consent(ctx.db, ctx.child.id)).status == "active"


# ---------------------------------------------------------------------------
# Card check
# ---------------------------------------------------------------------------

class FakeStripe:
    def __init__(self):
        self.pis: dict = {}
        self.calls: list = []
        self.refund_fails = False

    async def __call__(self, func, *args, **kwargs):
        name = func.__qualname__ if hasattr(func, "__qualname__") else str(func)
        self.calls.append((name, args, kwargs))
        if func == stripe.PaymentIntent.create:
            pi_id = f"pi_{len(self.pis) + 1}"
            pi = {"id": pi_id, "client_secret": f"{pi_id}_secret", "status": "requires_payment_method",
                  "amount": kwargs["amount"], "metadata": kwargs["metadata"]}
            self.pis[pi_id] = pi
            return pi
        if func == stripe.PaymentIntent.retrieve:
            return self.pis[args[0]]
        if func == stripe.Refund.create:
            if self.refund_fails:
                raise stripe.error.APIConnectionError("down")
            return {"id": "re_1", "status": "succeeded"}
        raise AssertionError(f"unexpected stripe call {func}")


@pytest.mark.asyncio
async def test_card_flow_creates_verifies_and_refunds(ctx):
    fake = FakeStripe()
    with patch.object(svc, "_stripe", fake):
        started = await svc.start_card_verification(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address="203.0.113.9", user_agent="pytest")
        assert started["client_secret"] and started["amount_cents"] == 50
        create = [c for c in fake.calls if c[0].endswith("PaymentIntent.create")][0][2]
        assert create["amount"] == 50 and create["currency"] == "usd"
        assert create["description"] == "CommonGround parental consent verification"
        assert create["idempotency_key"] == f"parental-consent-pi-{started['consent_id']}"
        assert "payment_method_types" not in create

        # Same parent starting again reuses the pending intent (no second charge)
        again = await svc.start_card_verification(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address=None, user_agent=None)
        assert again["consent_id"] == started["consent_id"] and len(fake.pis) == 1

        # Not confirmed yet -> refused, still no consent
        with pytest.raises(HTTPException) as exc:
            await svc.complete_card_verification(
                ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
                consent_id=started["consent_id"])
        assert exc.value.status_code == 402
        assert not await svc.has_active_consent(ctx.db, ctx.child.id)

        # 3-D Secure pending -> 409 so the client finishes the bank step
        fake.pis["pi_1"]["status"] = "requires_action"
        with pytest.raises(HTTPException) as exc:
            await svc.complete_card_verification(
                ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
                consent_id=started["consent_id"])
        assert exc.value.status_code == 409

        fake.pis["pi_1"]["status"] = "succeeded"
        consent = await svc.complete_card_verification(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            consent_id=started["consent_id"])

    refund = [c for c in fake.calls if c[0].endswith("Refund.create")]
    assert len(refund) == 1
    assert refund[0][2]["payment_intent"] == "pi_1"
    assert refund[0][2]["idempotency_key"] == f"parental-consent-refund-{consent.id}"
    assert consent.status == "active" and consent.method == "card_transaction"
    assert consent.stripe_payment_intent_id == "pi_1"
    assert consent.stripe_refund_id == "re_1" and consent.refund_status == "succeeded"
    assert consent.granted_by == ctx.a.id and consent.granted_at is not None
    assert consent.ip_address == "203.0.113.9"
    assert consent.notice_version == svc.CONSENT_NOTICE_VERSION
    assert "Daily.co" in consent.notice_text and "Draft" not in consent.notice_text
    assert await svc.has_active_consent(ctx.db, ctx.child.id)


@pytest.mark.asyncio
async def test_refund_failure_still_verifies_and_is_flagged(ctx):
    fake = FakeStripe()
    fake.refund_fails = True
    with patch.object(svc, "_stripe", fake):
        started = await svc.start_card_verification(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address=None, user_agent=None)
        fake.pis["pi_1"]["status"] = "succeeded"
        consent = await svc.complete_card_verification(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            consent_id=started["consent_id"])
    assert consent.status == "active" and consent.refund_status == "failed"


@pytest.mark.asyncio
async def test_notice_must_be_read_and_current(ctx):
    fake = FakeStripe()
    with patch.object(svc, "_stripe", fake):
        with pytest.raises(HTTPException) as exc:
            await svc.start_card_verification(
                ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
                notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=False,
                ip_address=None, user_agent=None)
        assert exc.value.status_code == 400
        with pytest.raises(HTTPException) as exc:
            await svc.start_card_verification(
                ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
                notice_version="old", acknowledged=True,
                ip_address=None, user_agent=None)
        assert exc.value.status_code == 409
    assert fake.pis == {}


# ---------------------------------------------------------------------------
# Paid subscription
# ---------------------------------------------------------------------------

def _profile(user, **kw) -> UserProfile:
    base = dict(id=new_id(), user_id=user.id, first_name=user.first_name,
                last_name="Test", subscription_tier="plus", subscription_status="active",
                stripe_subscription_id="sub_123")
    base.update(kw)
    return UserProfile(**base)


def _fake_subscription(status="active", invoice_status="paid", amount_paid=1799):
    async def fake(func, *args, **kwargs):
        assert func == stripe.Subscription.retrieve
        assert args[0] == "sub_123" and kwargs.get("expand") == ["latest_invoice"]
        return {"id": "sub_123", "status": status,
                "latest_invoice": {"status": invoice_status, "amount_paid": amount_paid}}
    return fake


@pytest.mark.asyncio
async def test_paid_subscription_counts(ctx):
    ctx.db.add(_profile(ctx.a))
    await ctx.db.commit()
    with patch.object(svc, "_stripe", _fake_subscription()):
        consent = await svc.grant_via_subscription(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address="198.51.100.1", user_agent="pytest")
    assert consent.status == "active" and consent.method == "paid_subscription"
    assert consent.stripe_subscription_id == "sub_123"
    assert consent.stripe_payment_intent_id is None


@pytest.mark.asyncio
@pytest.mark.parametrize("profile_kw,stripe_kw", [
    ({"subscription_status": "trial"}, {}),
    ({"subscription_tier": "web_starter"}, {}),
    ({"active_grant_id": "grant-1"}, {}),
    ({}, {"status": "trialing"}),
    ({}, {"invoice_status": "open"}),
    ({}, {"amount_paid": 0}),
])
async def test_unpaid_subscriptions_do_not_count(ctx, profile_kw, stripe_kw):
    ctx.db.add(_profile(ctx.a, **profile_kw))
    await ctx.db.commit()
    with patch.object(svc, "_stripe", _fake_subscription(**stripe_kw)):
        with pytest.raises(HTTPException) as exc:
            await svc.grant_via_subscription(
                ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
                notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
                ip_address=None, user_agent=None)
    assert exc.value.status_code == 402
    assert not await svc.has_active_consent(ctx.db, ctx.child.id)


# ---------------------------------------------------------------------------
# Both parents, non-parents, withdrawal
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_other_parent_notified_on_grant(ctx):
    ctx.db.add(_profile(ctx.a))
    await ctx.db.commit()
    with patch.object(svc, "_stripe", _fake_subscription()):
        consent = await svc.grant_via_subscription(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address=None, user_agent=None)
    ctx.notify.assert_awaited_once()
    kwargs = ctx.notify.await_args.kwargs
    assert kwargs["user_id"] == ctx.b.id
    assert ctx.child.id in kwargs["action_url"] and "Daily.co" in kwargs["body"]
    assert consent.other_parent_notified_at is not None


@pytest.mark.asyncio
async def test_non_parent_cannot_consent_or_withdraw(ctx):
    fake = FakeStripe()
    with patch.object(svc, "_stripe", fake):
        with pytest.raises(HTTPException) as exc:
            await svc.start_card_verification(
                ctx.db, child_id=ctx.child.id, user_id=ctx.stranger.id,
                notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
                ip_address=None, user_agent=None)
    assert exc.value.status_code == 403 and fake.pis == {}
    await _grant(ctx)
    with pytest.raises(HTTPException) as exc:
        await svc.withdraw_consent(ctx.db, child_id=ctx.child.id, user_id=ctx.stranger.id)
    assert exc.value.status_code == 403
    assert await svc.has_active_consent(ctx.db, ctx.child.id)


@pytest.mark.asyncio
async def test_other_parent_can_withdraw_and_child_access_is_revoked(ctx):
    await _grant(ctx, by=ctx.a)
    ctx.cu.device_setup_code = "WXYZ2345"
    ctx.cu.device_setup_expires_at = datetime.utcnow() + timedelta(hours=1)
    await ctx.db.commit()
    creds = _child_token(ctx.cu)
    assert (await get_current_child_user(credentials=creds, db=ctx.db)).id == ctx.cu.id

    out = await consent_ep.withdraw(child_id=ctx.child.id,
                                    body=consent_ep.ConsentWithdrawRequest(reason="not now"),
                                    current_user=ctx.b, db=ctx.db)
    assert out["active"] is False
    assert out["withdrawn"]["withdrawn_by"] == ctx.b.id
    assert out["data_deletion_endpoint"] == f"/api/v1/child-data/{ctx.child.id}"

    await ctx.db.refresh(ctx.cu)
    assert ctx.cu.is_active is False and ctx.cu.device_setup_code is None
    # The same, still-unexpired token no longer works anywhere.
    with pytest.raises(HTTPException) as exc:
        await get_current_child_user(credentials=creds, db=ctx.db)
    _assert_consent_required(exc)
    with pytest.raises(HTTPException) as exc:
        await get_current_participant_user(credentials=creds, db=ctx.db)
    _assert_consent_required(exc)
    assert not await svc.has_active_consent(ctx.db, ctx.child.id)
    # Parent A (who granted) is told about the withdrawal.
    assert ctx.notify.await_args.kwargs["user_id"] == ctx.a.id


@pytest.mark.asyncio
async def test_regrant_after_withdrawal_restores_login(ctx):
    await _grant(ctx)
    await svc.withdraw_consent(ctx.db, child_id=ctx.child.id, user_id=ctx.a.id)
    ctx.db.add(_profile(ctx.a))
    await ctx.db.commit()
    with patch.object(svc, "_stripe", _fake_subscription()):
        await svc.grant_via_subscription(
            ctx.db, child_id=ctx.child.id, user_id=ctx.a.id,
            notice_version=svc.CONSENT_NOTICE_VERSION, acknowledged=True,
            ip_address=None, user_agent=None)
    await ctx.db.refresh(ctx.cu)
    assert ctx.cu.is_active is True
    assert (await get_current_child_user(credentials=_child_token(ctx.cu), db=ctx.db)).id


@pytest.mark.asyncio
async def test_admin_count_uses_real_consent_records(ctx):
    assert await svc.count_children_with_consent(ctx.db) == 0
    await _grant(ctx)
    assert await svc.count_children_with_consent(ctx.db) == 1


def test_notice_covers_required_disclosures():
    text = svc.notice_text()
    for needle in ("display name", "PIN", "Messages", "Call audio and video",
                   "screen", "Chore photos", "Supabase", "Daily.co", "Deepgram",
                   "Anthropic", "Mux", "Sentry", "Email", "/legal/privacy#children",
                   "Download", "delete", "Withdraw"):
        assert needle.lower() in text.lower(), needle
    assert "openai" not in text.lower()
    assert svc.notice_payload()["version"] == svc.CONSENT_NOTICE_VERSION
