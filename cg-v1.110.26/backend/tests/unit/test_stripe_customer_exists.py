"""customer_exists() lets checkout replace customer ids from another Stripe account."""
import pytest
import stripe

from app.services.stripe_service import StripeService


@pytest.mark.asyncio
async def test_missing_customer_returns_false(monkeypatch):
    def retrieve(cid):
        raise stripe.error.InvalidRequestError("No such customer", "id", code="resource_missing")
    monkeypatch.setattr(stripe.Customer, "retrieve", retrieve)
    assert await StripeService().customer_exists("cus_other_account") is False


@pytest.mark.asyncio
async def test_deleted_and_live_customers(monkeypatch):
    objs = {
        "cus_deleted": stripe.StripeObject.construct_from({"id": "cus_deleted", "deleted": True}, "k"),
        "cus_live": stripe.StripeObject.construct_from({"id": "cus_live"}, "k"),
    }
    monkeypatch.setattr(stripe.Customer, "retrieve", lambda cid: objs[cid])
    svc = StripeService()
    assert await svc.customer_exists("cus_deleted") is False
    assert await svc.customer_exists("cus_live") is True
    assert await svc.customer_exists(None) is False


@pytest.mark.asyncio
async def test_other_stripe_errors_propagate(monkeypatch):
    def retrieve(cid):
        raise stripe.error.InvalidRequestError("bad", "id", code="parameter_invalid_empty")
    monkeypatch.setattr(stripe.Customer, "retrieve", retrieve)
    with pytest.raises(stripe.error.InvalidRequestError):
        await StripeService().customer_exists("cus_x")
