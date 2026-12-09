"""/parent-reports/generate/monthly was unreachable: /generate/{report_type}
was declared first and captured "monthly" (422). It also lacked the Plus
gate that the other PDF exports have."""

import pytest
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.user import UserProfile


def test_monthly_route_is_matched_before_the_generic_one():
    from app.api.v1.endpoints.parent_reports import router

    paths = [r.path for r in router.routes]
    assert paths.index("/generate/monthly") < paths.index("/generate/{report_type}")


@pytest.mark.real_plans
@pytest.mark.asyncio
async def test_monthly_report_requires_plus():
    from app.api.v1.endpoints.parent_reports import generate_monthly_report

    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    db.add_all([a, b, fam])
    for u in (a, b):
        db.add(UserProfile(id=new_id(), user_id=u.id, first_name=u.first_name, last_name="T",
                           subscription_tier="web_starter", subscription_status="active"))
    await db.commit()
    with pytest.raises(HTTPException) as e:
        await generate_monthly_report(family_file_id=fam.id, month=1, year=2026, current_user=a, db=db)
    assert e.value.status_code == 402
    await engine.dispose()
