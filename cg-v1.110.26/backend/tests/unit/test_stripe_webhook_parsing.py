"""Webhook parsing must work with dict-style Stripe objects and newer API shapes."""
import stripe

from app.services.stripe_service import StripeService, _invoice_subscription_id


def _event(event_type, obj):
    return stripe.Event.construct_from(
        {"id": "evt_1", "type": event_type, "livemode": False, "created": 1,
         "data": {"object": obj}},
        "sk_test_x",
    )


def test_stripe_objects_support_get():
    # The whole codebase relies on obj.get(...); stripe>=15 removed it.
    obj = stripe.StripeObject.construct_from({"a": 1}, "sk_test_x")
    assert obj.get("a") == 1


def test_subscription_period_from_items_on_new_api_versions():
    sub = {
        "id": "sub_1", "object": "subscription", "customer": "cus_1", "status": "active",
        "cancel_at_period_end": False, "metadata": {"user_id": "u1"},
        "items": {"object": "list", "data": [{
            "id": "si_1", "current_period_start": 100, "current_period_end": 200,
            "price": {"id": "price_1", "product": "prod_1"},
        }]},
    }
    result = StripeService.handle_webhook_event(
        StripeService.__new__(StripeService), _event("customer.subscription.updated", sub)
    )
    assert result["current_period_start"] == 100
    assert result["current_period_end"] == 200
    assert result["price_id"] == "price_1"
    assert result["metadata"] == {"user_id": "u1"}


def test_invoice_subscription_id_old_and_new_shapes():
    old = stripe.StripeObject.construct_from({"subscription": "sub_old"}, "k")
    new = stripe.StripeObject.construct_from(
        {"subscription": None, "parent": {"subscription_details": {"subscription": "sub_new"}}}, "k"
    )
    assert _invoice_subscription_id(old) == "sub_old"
    assert _invoice_subscription_id(new) == "sub_new"
