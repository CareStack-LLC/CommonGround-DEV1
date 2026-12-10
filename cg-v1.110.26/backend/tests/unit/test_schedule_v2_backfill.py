"""Switching existing (v1) families to schedule_v2 keeps their schedule.

Families are made the v1 way (legacy agreement activation with schedule_v2
off, or recurring handoffs typed in by hand), aged three weeks, then
schedule_v2 is turned on and the backfill runs.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
import pytest_asyncio
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement, AgreementSection
from app.models.child import Child
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.custody_interval import CustodyInterval
from app.services import feature_flags
from app.services.agreement_activation import AgreementActivationService
from app.services.custody_exchange import CustodyExchangeService
from app.services.schedule_engine import backfill, tracker
from app.services.schedule_engine import sync as schedule_sync

TZ = "America/Chicago"
AGE = timedelta(days=21)


def _local(dt):
    return dt.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ)).replace(tzinfo=None)


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


async def _family(db):
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = TZ
    kid = Child(id=new_id(), family_file_id=fam.id, first_name="Kid", last_name="T",
                date_of_birth=date(2017, 3, 1), status="active")
    db.add_all([a, b, fam, kid])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", False, None)  # v1 family
    return a, b, fam, kid


async def _age(db, fam):
    """Pretend the family has been running for three weeks."""
    rows = (await db.execute(select(CustodyExchange).where(CustodyExchange.family_file_id == fam.id))).scalars().all()
    for ex in rows:
        ex.scheduled_time -= AGE
        for inst in (await db.execute(select(CustodyExchangeInstance).where(
                CustodyExchangeInstance.exchange_id == ex.id))).scalars().all():
            inst.scheduled_time -= AGE
    await db.commit()


async def _instances(db, fam, status=None):
    q = (select(CustodyExchangeInstance, CustodyExchange)
         .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
         .where(CustodyExchange.family_file_id == fam.id))
    if status:
        q = q.where(CustodyExchangeInstance.status == status)
    return (await db.execute(q.order_by(CustodyExchangeInstance.scheduled_time))).all()


async def _legacy_agreement_family(db, pattern):
    a, b, fam, kid = await _family(db)
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active",
                   agreement_version="v2_standard", effective_date=datetime.utcnow())
    db.add_all([ag, AgreementSection(
        id=new_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
        section_type="parenting_time", content="", display_order=3,
        structured_data={"schedule_pattern": pattern, "transition_day": "Monday", "transition_time": "6:00 PM",
                         "primary_residence": "equal",
                         "holiday_schedule": [{"holiday_name": "Easter", "arrangement": "always_parent_b"}]})])
    await db.commit()
    result = await AgreementActivationService(db).activate_agreement(ag, a.id)
    assert result.exchanges_created and schedule_sync.load_rules(ag) is None  # legacy path
    ag.effective_date -= AGE
    await _age(db, fam)
    return a, b, fam, kid, ag


@pytest.mark.asyncio
@pytest.mark.parametrize("pattern", ["week_on_week_off", "2-2-3", "every_other_weekend"])
async def test_agreement_family_keeps_its_handoffs(db, pattern):
    a, b, fam, kid, ag = await _legacy_agreement_family(db, pattern)
    now = datetime.utcnow()
    legacy = await _instances(db, fam)
    past = [(i, s) for i, s in legacy if i.scheduled_time < now]
    future_times = sorted(i.scheduled_time for i, _ in legacy if i.scheduled_time >= now)
    assert past and future_times
    past[0][0].status = "completed"
    if len(past) > 1:
        past[1][0].status = "missed"
    await db.commit()
    legacy_start = _local(min(s.scheduled_time for _, s in legacy)).date()

    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
    res = await backfill.ensure_v2_schedule(db, fam)
    await db.commit()
    assert res.status == "backfilled" and res.source == "agreement", res.line()
    rules = schedule_sync.load_rules(ag)
    assert rules is not None and rules.timezone == TZ
    assert [h.name for h in rules.holidays] == ["Easter"]
    assert rules.anchor_date >= legacy_start and (rules.anchor_date - legacy_start).days < 7

    # History untouched: past legacy handoffs keep their outcome.
    st = {i.id: i.status for i, _ in await _instances(db, fam)}
    assert st[past[0][0].id] == "completed"
    if len(past) > 1:
        assert st[past[1][0].id] == "missed"
    # No duplicates: legacy future handoffs cancelled, v2 ones only from now.
    live = [(i, s) for i, s in await _instances(db, fam) if i.status != "cancelled"]
    future_live = [i.scheduled_time for i, _ in live if i.scheduled_time >= now]
    assert len(future_live) == len(set(future_live))
    assert all(s.title.startswith("Scheduled handoff") for i, s in live if i.scheduled_time >= now)
    assert not [i for i, s in live if i.scheduled_time < now and s.title.startswith("Scheduled handoff")]
    # ...and every handoff the family had coming is still there, same time.
    assert set(future_times) <= set(future_live), sorted(set(future_times) - set(future_live))[:3]
    # Legacy series stop rolling.
    for s in (await db.execute(select(CustodyExchange).where(
            CustodyExchange.agreement_id == ag.id, CustodyExchange.is_recurring.is_(True)))).scalars():
        assert s.recurrence_end_date is not None

    # The tracker has a plan for every night since the family started.
    days = await tracker.compute_days(db, fam, legacy_start, schedule_sync.local_today(TZ) + timedelta(days=60))
    assert all(v.planned_parent_id for v in days if v.day > legacy_start)

    # Idempotent.
    n_iv = len((await db.execute(select(CustodyInterval))).scalars().all())
    n_inst = len(await _instances(db, fam))
    again = await backfill.ensure_v2_schedule(db, fam)
    await db.commit()
    assert again.status == "already"
    assert len((await db.execute(select(CustodyInterval))).scalars().all()) == n_iv
    assert len(await _instances(db, fam)) == n_inst


async def _manual(db, fam, a, b, frm, to, first_local, pattern="biweekly", days=(5,)):
    utc = first_local.replace(tzinfo=ZoneInfo(TZ)).astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
    return await CustodyExchangeService.create_exchange(
        db=db, case_id=fam.id, created_by=a.id, exchange_type="both", scheduled_time=utc, title="Hand typed",
        from_parent_id=frm.id, to_parent_id=to.id, child_ids=[], is_recurring=True,
        recurrence_pattern=pattern, recurrence_days=list(days))


@pytest.mark.asyncio
async def test_family_without_agreement_gets_rotation_from_recurring_handoffs(db):
    a, b, fam, kid = await _family(db)
    today = datetime.utcnow().date()
    fri = today + timedelta(days=(4 - today.weekday()) % 7 + 7)
    await _manual(db, fam, a, b, a, b, datetime.combine(fri, time(18)))
    await _manual(db, fam, a, b, b, a, datetime.combine(fri + timedelta(days=7), time(18)))
    await db.commit()
    await _age(db, fam)
    before = sorted(i.scheduled_time for i, _ in await _instances(db, fam) if i.scheduled_time >= datetime.utcnow())

    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
    res = await backfill.ensure_v2_schedule(db, fam)
    await db.commit()
    assert res.status == "backfilled" and res.source == "recurring_exchanges", res.line()
    rules = schedule_sync.load_family_rules(fam)
    assert rules.pattern == "week_on_week_off" and rules.exchange_time == time(18)
    live = sorted(i.scheduled_time for i, _ in await _instances(db, fam)
                  if i.status == "scheduled" and i.scheduled_time >= datetime.utcnow())
    assert live == sorted(set(live)) and set(before) <= set(live)
    # It keeps rolling with the nightly roller (no agreement needed).
    from app.services.schedule_roller import roll_schedule_v2

    summary = await roll_schedule_v2(db)
    assert not summary.errors and summary.exchanges_scanned >= 1


@pytest.mark.asyncio
async def test_irregular_handoffs_are_left_alone(db):
    a, b, fam, kid = await _family(db)
    today = datetime.utcnow().date()
    await _manual(db, fam, a, b, a, b, datetime.combine(today + timedelta(days=2), time(17)), pattern="weekly",
                  days=(3,))
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
    n = len(await _instances(db, fam, "scheduled"))
    res = await backfill.ensure_v2_schedule(db, fam)
    await db.commit()
    assert res.status == "skipped" and "alternate" in res.reason
    assert len(await _instances(db, fam, "scheduled")) == n
    assert (await backfill.ensure_v2_schedule(db, fam)).status == "skipped"  # not retried


@pytest.mark.asyncio
async def test_dry_run_writes_nothing(db):
    a, b, fam, kid, ag = await _legacy_agreement_family(db, "2-2-3")
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
    ag_id = ag.id
    res = await backfill.ensure_v2_schedule(db, fam, dry_run=True)
    assert res.status == "would_backfill" and res.legacy_instances_cancelled > 0
    await db.rollback()
    ag = (await db.execute(select(Agreement).where(Agreement.id == ag_id))).scalar_one()
    assert schedule_sync.load_rules(ag) is None
    assert not (await db.execute(select(CustodyInterval))).scalars().all()


@pytest.mark.asyncio
async def test_legacy_day_record_backfill_follows_the_real_schedule(db):
    """custody-time /backfill used a fixed 2026-01-01 reference week; now the plan."""
    from app.models.custody_day_record import CustodyDayRecord
    from app.services.custody_time import CustodyTimeService

    a, b, fam, kid, ag = await _legacy_agreement_family(db, "week_on_week_off")
    legacy = await _instances(db, fam)
    first = _local(min(i.scheduled_time for i, _ in legacy))  # first legacy handoff (Monday 6 PM)
    start = first.date() - timedelta(days=3)
    n = await CustodyTimeService.backfill_from_schedule(db, fam.id, kid.id, start, start + timedelta(days=27))
    await db.commit()
    assert n == 28
    recs = {r.record_date: r.custodial_parent_id for r in (await db.execute(
        select(CustodyDayRecord).where(CustodyDayRecord.child_id == kid.id))).scalars()}
    # The custody week turns over on the handoff day, every 7 days.
    d0 = first.date()
    assert recs[d0] != recs[d0 - timedelta(days=1)]
    assert all(recs[d0 + timedelta(days=k)] == recs[d0] for k in range(7))
    assert recs[d0 + timedelta(days=7)] == recs[d0 - timedelta(days=1)]
