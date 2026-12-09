"""Activation must not invent a schedule or split from free-text agreements.

The comprehensive (18-section) builder stores answers as free text nested
under wizard keys, e.g. {"parenting_schedule": {"weekly_pattern": "..."}}.
The extractors read that as "no fields" and filled every default, creating
week-on/week-off Sunday 6 PM exchanges and locking a 50/50 split that the
parents never chose. The Child Support section (also "financial") could
likewise shadow the Expense Sharing section's real split.
"""

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement, AgreementSection
from app.services.agreement_activation import AgreementActivationService


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


async def _agreement(db, sections):
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="x", status="approved")
    db.add_all([a, b, fam, ag])
    for i, (num, typ, title, data) in enumerate(sections):
        db.add(AgreementSection(id=new_id(), agreement_id=ag.id, section_number=num, section_type=typ,
                                section_title=title, content="", display_order=i, structured_data=data))
    await db.commit()
    return ag


@pytest.mark.asyncio
async def test_nested_free_text_yields_no_schedule_or_split(db):
    ag = await _agreement(db, [
        ("4", "schedule", "Parenting Time Schedule", {"parenting_schedule": {"weekly_pattern": "2-2-3"}}),
        ("14", "financial", "Child Support", {"child_support": {"medical_expenses": "split evenly"}}),
        ("15", "financial", "Expense Sharing", {"child_support": {"school_expenses": "Mom pays"}}),
    ])
    svc = AgreementActivationService(db)
    assert await svc._extract_parenting_time(ag) is None
    assert await svc._extract_expenses(ag) is None


@pytest.mark.asyncio
async def test_structured_split_found_past_child_support_section(db):
    ag = await _agreement(db, [
        ("14", "financial", "Child Support", {"has_support": True, "amount": "500"}),
        ("15", "financial", "Expense Sharing", {"split_ratio": "60/40"}),
        ("3", "schedule", "Parenting Time Structure", {"schedule_pattern": "2-2-3", "transition_day": "Friday"}),
    ])
    svc = AgreementActivationService(db)
    assert (await svc._extract_expenses(ag)).split_ratio == "60/40"
    pt = await svc._extract_parenting_time(ag)
    assert pt.schedule_pattern == "2-2-3" and pt.transition_day == "Friday"
