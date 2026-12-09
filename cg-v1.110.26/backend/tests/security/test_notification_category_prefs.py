"""Settings > Notifications: per-category toggles persist and are honoured.

They used to collapse into one email on/off and one push on/off. Now each
category is stored, NotificationService (email) and push sending skip a
category the user turned off, and a child's help alert is always delivered.
"""

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from tests.security._fixtures import make_session, make_user, new_id

from app.models.notification import Notification
from app.models.user import UserProfile
from app.schemas.user import NotificationPreferences
from app.services.notification_prefs import category_for


async def _user():
    engine, db = await make_session()
    a = make_user("a")
    db.add(a)
    db.add(UserProfile(id=new_id(), user_id=a.id, first_name="a", last_name="T"))
    await db.commit()
    return engine, db, a


def test_category_mapping():
    assert category_for("coparent_message") == "messages"
    assert category_for("exchange_reminder") == "exchanges"
    assert category_for("agreement_change") == "agreements"
    assert category_for("kidcoms_call") == "kidspace"
    assert category_for("other", "/payments/abc") == "payments"
    assert category_for("other", "https://x.com/schedule?ff=1") == "schedule"
    assert category_for("other", "/family-files/1/aria", {"kind": "weekly_digest"}) == "aria"
    assert category_for("other", "/family-files/1/exchanges") == "exchanges"
    assert category_for("other", None, {"category": "marketing"}) == "marketing"
    assert category_for("other", "/dashboard") is None


@pytest.mark.asyncio
async def test_prefs_round_trip_per_category():
    from app.api.v1.endpoints.users import get_notification_preferences, update_notification_preferences

    engine, db, a = await _user()
    got = await get_notification_preferences(current_user=a, db=db)
    assert got.email_payments and got.push_kidspace and not got.email_marketing  # defaults on; marketing opt-in
    saved = await update_notification_preferences(
        NotificationPreferences(email_payments=False, push_schedule=False, email_marketing=False),
        current_user=a, db=db,
    )
    assert saved.email_payments is False and saved.email_messages is True
    got = await get_notification_preferences(current_user=a, db=db)
    assert got.email_payments is False and got.push_schedule is False and got.email_marketing is False
    assert got.email_messages and got.push_payments and got.email_exchanges
    prof = (await db.execute(select(UserProfile).where(UserProfile.user_id == a.id))).scalar_one()
    assert prof.notification_email is True and prof.notification_push is True
    await engine.dispose()


@pytest.mark.asyncio
async def test_email_skips_off_category_but_sends_others_and_sos():
    from app.api.v1.endpoints.users import update_notification_preferences
    from app.services.notification_service import notification_service

    engine, db, a = await _user()
    await update_notification_preferences(NotificationPreferences(email_payments=False), current_user=a, db=db)
    with patch("app.services.notification_service.email_service") as es:
        es.send_generic_notification = AsyncMock()
        es.send_child_help_alert = AsyncMock(return_value=True)
        pay = Notification(id=new_id(), user_id=a.id, notification_type="other", title="t", body="b",
                           action_url="/payments/1")
        assert await notification_service._send_email_for(db, pay) is False
        es.send_generic_notification.assert_not_called()
        agr = Notification(id=new_id(), user_id=a.id, notification_type="agreement_change", title="t", body="b")
        assert await notification_service._send_email_for(db, agr) is True
        es.send_generic_notification.assert_called_once()
    await engine.dispose()


@pytest.mark.asyncio
async def test_all_off_still_delivers_child_sos_email_and_push():
    from app.api.v1.endpoints.users import update_notification_preferences
    from app.services.notification_service import notification_service
    from app.services.push import push_service

    engine, db, a = await _user()
    off = {k: False for k in NotificationPreferences.model_fields}
    await update_notification_preferences(NotificationPreferences(**off), current_user=a, db=db)
    with patch("app.services.notification_service.email_service") as es:
        es.send_generic_notification = AsyncMock()
        es.send_child_help_alert = AsyncMock(return_value=True)
        sos = Notification(id=new_id(), user_id=a.id, notification_type="child_sos", title="Help", body="b",
                           metadata_json={"child_name": "Kid"})
        assert await notification_service._send_email_for(db, sos) is True
        n = Notification(id=new_id(), user_id=a.id, notification_type="other", title="t", body="b")
        assert await notification_service._send_email_for(db, n) is False

    sent = []

    async def fake_send(db_, subs, payload):
        sent.append(payload["title"])
        return 1, 0

    with patch.object(type(push_service), "is_configured", new=property(lambda self: True)), \
         patch.object(push_service, "_send_to_subscriptions", side_effect=fake_send), \
         patch("app.services.push.select") as sel:
        # one fake active subscription
        from types import SimpleNamespace
        result = SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: [object()]))
        real_execute = db.execute

        async def execute(stmt, *a_, **k_):
            if getattr(stmt, "_is_push_sub", False):
                return result
            return await real_execute(stmt, *a_, **k_)

        marker = SimpleNamespace(_is_push_sub=True)
        sel.return_value = SimpleNamespace(where=lambda *a_: SimpleNamespace(where=lambda *b_: marker))
        with patch.object(db, "execute", side_effect=execute):
            assert await push_service.send_notification(db, a.id, "Msg", "b", url="/messages") == 0
            assert await push_service.send_notification(db, a.id, "SOS", "b", url="/kids",
                                                        data={"type": "child_sos"}) == 1
    assert sent == ["SOS"]
    await engine.dispose()


@pytest.mark.asyncio
async def test_push_category_toggle():
    from app.api.v1.endpoints.users import update_notification_preferences
    from app.services.notification_prefs import allows

    engine, db, a = await _user()
    await update_notification_preferences(NotificationPreferences(push_exchanges=False), current_user=a, db=db)
    assert await allows(db, a.id, "push", "exchange_reminder") is False
    assert await allows(db, a.id, "email", "exchange_reminder") is True
    assert await allows(db, a.id, "push", "other", "/messages") is True
    await engine.dispose()


def test_marketing_is_opt_in_by_default():
    from app.services.notification_prefs import resolve

    assert resolve(None, "email", "marketing") is False
    assert resolve({}, "push", "marketing") is False
    assert resolve({"email": {"marketing": True}}, "email", "marketing") is True
    assert resolve(None, "email", "messages") is True
