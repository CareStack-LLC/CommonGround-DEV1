"""Plan gates the pricing page promises, and the email on/off preference.

- PDF exports are Plus: /parent-reports/generate and /agreements/{id}/pdf
  were ungated on the server (only the UI hid them).
- Settings > Notifications "email off" was stored but never consulted, so
  every notification was still emailed. A child's help alert always is.
"""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.notification import Notification
from app.models.user import UserProfile


async def _free_family():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    db.add_all([a, b, fam])
    for u in (a, b):
        db.add(UserProfile(id=new_id(), user_id=u.id, first_name=u.first_name, last_name="T",
                           subscription_tier="web_starter", subscription_status="active"))
    await db.commit()
    return engine, db, a, fam


@pytest.mark.real_plans
@pytest.mark.asyncio
async def test_parent_report_requires_plus():
    from datetime import date

    from app.api.v1.endpoints.parent_reports import generate_parent_report

    engine, db, a, fam = await _free_family()
    with pytest.raises(HTTPException) as e:
        await generate_parent_report("communication", family_file_id=fam.id, date_start=date.today(),
                                     date_end=date.today(), current_user=a, db=db)
    assert e.value.status_code == 402
    await engine.dispose()


@pytest.mark.asyncio
async def test_email_off_is_respected_but_sos_always_sent():
    from app.services.notification_service import notification_service

    engine, db, a, fam = await _free_family()
    prof = (await db.execute(UserProfile.__table__.select().where(UserProfile.user_id == a.id))).first()
    await db.execute(UserProfile.__table__.update().where(UserProfile.id == prof.id).values(notification_email=False))
    await db.commit()
    with patch("app.services.notification_service.email_service") as es:
        es.send_generic_notification = AsyncMock()
        es.send_child_help_alert = AsyncMock(return_value=True)
        n = Notification(id=new_id(), user_id=a.id, notification_type="agreement_change", title="t", body="b")
        assert await notification_service._send_email_for(db, n) is False
        es.send_generic_notification.assert_not_called()
        sos = Notification(id=new_id(), user_id=a.id, notification_type="child_sos", title="t", body="b")
        assert await notification_service._send_email_for(db, sos) is True
        es.send_child_help_alert.assert_called_once()
    await engine.dispose()
