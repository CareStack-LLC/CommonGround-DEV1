"""Plans: the matrix, server-side gates, the free-tier ARIA cost path, downgrades.

* The plan matrix is pinned feature by feature, tier by tier.
* The frontend data file mirrors the backend matrix exactly.
* Gated endpoints refuse a lower plan with 402 ``plan_upgrade_required``.
* A family is covered by either parent's plan; a per-family flag only restricts.
* Web Starter: no AI call for a short clean message, one for a flagged message,
  and no rewrite is generated.
* A downgrade pauses (never deletes) KidSpace/Circle and tells the parents.
"""

import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import BackgroundTasks, HTTPException

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.models.user import UserProfile
from app.services import feature_gate as fg
from app.services.feature_gate import (
    FEATURE_MATRIX,
    PLAN_UPGRADE_REQUIRED,
    feature_gate,
    plan_matrix,
    required_tier,
)

pytestmark = pytest.mark.real_plans

FREE, PLUS, COMPLETE = "web_starter", "plus", "complete"

# ── 1. The matrix ──────────────────────────────────────────────────────────

EXPECTED = {
    # feature: (web_starter, plus, complete)
    "messaging": (True, True, True),
    "aria_safety_check": (True, True, True),
    "manual_calendar": (True, True, True),
    "silent_handoff": (True, True, True),
    "custody_tracker": (True, True, True),
    "clearfund_expense_log": (True, True, True),
    "agreement_builder": (True, True, True),
    "aria_rewrites": (False, True, True),
    "auto_scheduling": (False, True, True),
    "reminders": (False, True, True),
    "clearfund_payments": (False, True, True),
    "expense_approval": (False, True, True),
    "exports_pdf": (False, True, True),
    "quick_accords": (False, True, True),
    "parent_calls": (False, True, True),
    "kidspace": (False, True, True),
    "kidspace_calls": (False, True, True),
    "kidspace_games": (False, True, True),
    "kidspace_library": (False, True, True),
    "screen_time": (False, True, True),
    "circle": (False, False, True),
    "watch_together": (False, False, True),
    "supervised_visits": (False, False, True),
    "court_reports": (False, False, True),
    "professional_access": (False, False, True),
    "priority_support": (False, False, True),
    "circle_contacts_limit": (0, 0, 5),
    "family_files_limit": (1, 1, 3),
    "attachment_quota_mb": (25, 2048, 10240),
    "attachment_types": ("images", "any", "any"),
    "messages_per_minute": (10, 30, 30),
    "uploads_per_day": (10, 100, 200),
}


def test_matrix_has_exactly_the_expected_features():
    assert set(FEATURE_MATRIX) == set(EXPECTED)


@pytest.mark.parametrize("feature", sorted(EXPECTED))
@pytest.mark.parametrize("tier_index,tier", list(enumerate([FREE, PLUS, COMPLETE])))
def test_matrix_value_per_feature_per_tier(feature, tier_index, tier):
    assert fg.value_for(tier, feature) == EXPECTED[feature][tier_index]


def test_legacy_codes_resolve():
    assert fg.canonical_tier("family_plus") == COMPLETE
    assert fg.canonical_tier("starter") == FREE
    assert fg.canonical_tier(None) == FREE
    assert fg.tier_allows(PLUS, "kidcoms_access")  # -> kidspace
    assert not fg.tier_allows(PLUS, "theater_mode")  # -> watch_together
    assert required_tier("court_reporting") == COMPLETE


def test_unknown_feature_is_denied():
    assert not fg.tier_allows(COMPLETE, "no_such_feature")
    with pytest.raises(ValueError):
        fg.require_feature("no_such_feature")


# ── 2. Frontend mirror ─────────────────────────────────────────────────────

FRONTEND_MATRIX = Path(__file__).resolve().parents[3] / "frontend" / "lib" / "plans" / "plan-matrix.json"


def test_frontend_plan_matrix_equals_backend():
    """Regenerate with: python -m app.services.feature_gate > ../frontend/lib/plans/plan-matrix.json"""
    assert FRONTEND_MATRIX.exists(), FRONTEND_MATRIX
    assert json.loads(FRONTEND_MATRIX.read_text()) == json.loads(json.dumps(plan_matrix()))


def test_plans_endpoint_matrix_and_prices():
    from app.api.v1.endpoints.subscriptions import HARDCODED_PLANS

    prices = {p.plan_code: float(p.price_monthly) for p in HARDCODED_PLANS}
    assert prices == {FREE: 0.0, PLUS: 17.99, COMPLETE: 34.99}
    for plan in HARDCODED_PLANS:
        assert plan.features == fg.features_for_tier(plan.plan_code)


# ── Fixtures ───────────────────────────────────────────────────────────────

def _profile(user, tier, status="active"):
    return UserProfile(
        id=new_id(), user_id=user.id, first_name=user.first_name, last_name="Test",
        subscription_tier=tier, subscription_status=status,
    )


@pytest_asyncio.fixture
async def world():
    fg.reset_plan_rates()
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.parent_b_joined_at = datetime.utcnow()
    pa, pb = _profile(a, FREE), _profile(b, FREE)
    db.add_all([a, b, fam, pa, pb])
    await db.commit()
    yield SimpleNamespace(db=db, a=a, b=b, fam=fam, pa=pa, pb=pb)
    await db.close()
    await engine.dispose()


async def _set_tier(w, profile, tier, status="active"):
    profile.subscription_tier = tier
    profile.subscription_status = status
    await w.db.commit()


def _assert_upgrade(exc, feature, plan):
    assert exc.value.status_code == 402, exc.value.detail
    assert exc.value.detail["code"] == PLAN_UPGRADE_REQUIRED
    assert exc.value.detail["feature"] == feature
    assert exc.value.detail["required_plan"] == plan


# ── 3. Whose plan applies ──────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_family_is_covered_by_either_parents_plan(world):
    assert await fg.family_tier(world.db, world.fam.id) == FREE
    await _set_tier(world, world.pb, COMPLETE)
    assert await fg.family_tier(world.db, world.fam.id) == COMPLETE
    # Parent A (free) acting on the family gets the family's plan ...
    assert await feature_gate.resolve_tier(world.db, world.a, world.fam.id) == COMPLETE
    # ... but not outside it.
    assert await feature_gate.resolve_tier(world.db, world.a, None) == FREE


@pytest.mark.asyncio
async def test_lapsed_subscription_is_free(world):
    await _set_tier(world, world.pa, COMPLETE, status="past_due")
    assert await fg.family_tier(world.db, world.fam.id) == FREE


@pytest.mark.asyncio
async def test_flag_never_grants_beyond_plan(world):
    from app.services import feature_flags

    await feature_flags.set_family_flag(world.db, world.fam.id, "supervised_visits", True, None)
    with pytest.raises(HTTPException) as exc:
        await feature_gate.ensure_family_feature(world.db, world.a, world.fam.id, "supervised_visits", flag="supervised_visits")
    _assert_upgrade(exc, "supervised_visits", COMPLETE)

    await _set_tier(world, world.pa, COMPLETE)
    await feature_flags.set_family_flag(world.db, world.fam.id, "supervised_visits", False, None)
    with pytest.raises(HTTPException) as exc:
        await feature_gate.ensure_family_feature(world.db, world.a, world.fam.id, "supervised_visits", flag="supervised_visits")
    assert exc.value.status_code == 403


# ── 4. Gated endpoints return plan_upgrade_required ────────────────────────

@pytest.mark.asyncio
async def test_quick_accords_needs_plus(world):
    from app.api.v1.endpoints import quick_accords

    with pytest.raises(HTTPException) as exc:
        await quick_accords.create_quick_accord(world.fam.id, SimpleNamespace(), world.a, world.db)
    _assert_upgrade(exc, "quick_accords", PLUS)


@pytest.mark.asyncio
async def test_parent_calls_need_plus(world):
    from app.api.v1.endpoints import parent_calls

    with pytest.raises(HTTPException) as exc:
        await parent_calls.initiate_call(
            SimpleNamespace(family_file_id=world.fam.id, call_type="video"), world.db, world.a
        )
    _assert_upgrade(exc, "parent_calls", PLUS)


@pytest.mark.asyncio
async def test_kidspace_session_needs_plus_and_theater_needs_complete(world):
    from app.api.v1.endpoints import kidcoms

    data = SimpleNamespace(family_file_id=world.fam.id, session_type="video_call", invited_contact_ids=[], child_id=new_id())
    with pytest.raises(HTTPException) as exc:
        await kidcoms.create_session(data, world.a, world.db)
    _assert_upgrade(exc, "kidspace_calls", PLUS)

    await _set_tier(world, world.pa, PLUS)
    data.session_type = "theater"
    with pytest.raises(HTTPException) as exc:
        await kidcoms.create_session(data, world.a, world.db)
    _assert_upgrade(exc, "watch_together", COMPLETE)

    data.session_type = "video_call"
    data.invited_contact_ids = [new_id()]
    with pytest.raises(HTTPException) as exc:
        await kidcoms.create_session(data, world.a, world.db)
    _assert_upgrade(exc, "circle", COMPLETE)


@pytest.mark.asyncio
async def test_circle_contacts_need_complete(world):
    from app.api.v1.endpoints import circle

    await _set_tier(world, world.pa, PLUS)  # Plus has KidSpace but no Circle
    with pytest.raises(HTTPException) as exc:
        await circle.create_circle_contact(SimpleNamespace(family_file_id=world.fam.id, child_id=None), world.a, world.db)
    _assert_upgrade(exc, "circle", COMPLETE)


@pytest.mark.asyncio
async def test_supervised_visits_need_complete(world):
    from app.api.v1.endpoints import supervision

    with pytest.raises(HTTPException) as exc:
        await supervision.propose_profile(world.fam.id, SimpleNamespace(), world.db, world.a)
    _assert_upgrade(exc, "supervised_visits", COMPLETE)


@pytest.mark.asyncio
async def test_exports_need_plus_and_court_packages_complete(world, monkeypatch):
    from app.api.v1.endpoints import exports

    # Family files get a 410 pointing at /parent-reports before the plan gate
    # (test_exports_family_file.py); bypass it to test the gate for legacy cases.
    async def _not_a_family_file(db, case_id):
        return None

    monkeypatch.setattr(exports, "_reject_family_file", _not_a_family_file)

    with pytest.raises(HTTPException) as exc:
        await exports.create_export(SimpleNamespace(case_id=world.fam.id, package_type="investigation"), world.db, world.a)
    _assert_upgrade(exc, "exports_pdf", PLUS)

    await _set_tier(world, world.pa, PLUS)
    with pytest.raises(HTTPException) as exc:
        await exports.create_export(SimpleNamespace(case_id=world.fam.id, package_type="court"), world.db, world.a)
    _assert_upgrade(exc, "court_reports", COMPLETE)


@pytest.mark.asyncio
async def test_court_forms_need_complete(world):
    from app.api.v1.endpoints import court_forms

    with pytest.raises(HTTPException) as exc:
        court_forms.require_court_reporting(world.a)
    _assert_upgrade(exc, "court_reports", COMPLETE)


@pytest.mark.asyncio
async def test_auto_scheduling_needs_plus(world):
    from app.api.v1.endpoints import schedule_v2

    with pytest.raises(HTTPException) as exc:
        await schedule_v2._require_schedule_v2(world.db, world.fam.id)
    _assert_upgrade(exc, "auto_scheduling", PLUS)


@pytest.mark.asyncio
async def test_professional_invites_need_complete(world):
    from app.api.v1.endpoints import family_files

    with pytest.raises(HTTPException) as exc:
        await family_files.invite_firm_from_directory(world.fam.id, new_id(), None, world.a, world.db)
    _assert_upgrade(exc, "professional_access", COMPLETE)


@pytest.mark.asyncio
async def test_card_payments_need_plus(world):
    from decimal import Decimal

    from app.api.v1.endpoints import wallet
    from app.models.clearfund import Obligation

    ob = Obligation(
        id=new_id(), family_file_id=world.fam.id, source_type="request", purpose_category="medical",
        title="Dentist", total_amount=Decimal("100"), petitioner_share=Decimal("50"),
        respondent_share=Decimal("50"), status="open", created_by=world.a.id,
    )
    world.db.add(ob)
    await world.db.commit()
    with pytest.raises(HTTPException) as exc:
        await wallet.pay_obligation(
            SimpleNamespace(obligation_id=ob.id, payment_source="card"), world.a, world.db
        )
    _assert_upgrade(exc, "clearfund_payments", PLUS)


@pytest.mark.asyncio
async def test_family_file_limit(world):
    with pytest.raises(HTTPException) as exc:
        await feature_gate.enforce_family_file_limit(world.db, world.a)
    _assert_upgrade(exc, "family_files_limit", COMPLETE)
    await _set_tier(world, world.pa, COMPLETE)
    await feature_gate.enforce_family_file_limit(world.db, world.a)  # 1 of 3: fine


@pytest.mark.asyncio
async def test_free_attachments_are_images_only(world):
    with pytest.raises(HTTPException) as exc:
        await feature_gate.enforce_attachment_plan(world.db, world.a, world.fam.id, "document", 1000)
    _assert_upgrade(exc, "attachment_types", PLUS)
    await feature_gate.enforce_attachment_plan(world.db, world.a, world.fam.id, "image", 1000)
    with pytest.raises(HTTPException) as exc:
        await feature_gate.enforce_attachment_plan(world.db, world.a, world.fam.id, "image", 26 * 1024 * 1024)
    _assert_upgrade(exc, "attachment_quota_mb", PLUS)


def test_free_message_rate_limit():
    fg.reset_plan_rates()
    for _ in range(10):
        fg.enforce_plan_rate("u-free", FREE, "messages_per_minute")
    with pytest.raises(HTTPException) as exc:
        fg.enforce_plan_rate("u-free", FREE, "messages_per_minute")
    assert exc.value.status_code == 429
    for _ in range(11):
        fg.enforce_plan_rate("u-plus", PLUS, "messages_per_minute")


# ── Child and Circle surfaces (no parent user) ─────────────────────────────

async def _child_user(w):
    from app.models.child import Child
    from app.models.kidcoms import ChildUser

    child = Child(id=new_id(), family_file_id=w.fam.id, first_name="Kid", last_name="Test", date_of_birth=datetime(2017, 1, 1).date())
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=w.fam.id, username=f"kid{new_id()[:6]}", is_active=True)
    w.db.add_all([child, cu, consent_for(child.id, w.fam.id, w.a.id)])
    await w.db.commit()
    return cu


@pytest.mark.asyncio
async def test_child_login_paused_below_plus(world, monkeypatch):
    from fastapi.security import HTTPAuthorizationCredentials

    from app.core import security

    cu = await _child_user(world)

    async def _not_revoked(*a, **k):
        return False

    monkeypatch.setattr(security, "_token_revoked", _not_revoked)
    token = security.create_access_token({"sub": cu.id, "type": "child_user"})
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    with pytest.raises(HTTPException) as exc:
        await security.get_current_child_user(creds, world.db)
    _assert_upgrade(exc, "kidspace", PLUS)

    await _set_tier(world, world.pb, PLUS)  # either parent's plan unpauses
    assert (await security.get_current_child_user(creds, world.db)).id == cu.id


@pytest.mark.asyncio
async def test_circle_surface_needs_complete(world):
    await _set_tier(world, world.pa, PLUS)
    with pytest.raises(HTTPException) as exc:
        await fg.ensure_circle_surface(world.db, world.fam.id)
    _assert_upgrade(exc, "circle", COMPLETE)
    await _set_tier(world, world.pa, COMPLETE)
    await fg.ensure_circle_surface(world.db, world.fam.id)


# ── 5. Free-tier ARIA cost path ────────────────────────────────────────────

def test_free_tier_llm_trigger():
    from app.services.aria_heat_window import should_trigger_llm

    # short, clean: paid plans would ask the LLM at 5+ words; free does not
    assert should_trigger_llm(0.0, 0, True, word_count=8, has_regex_signal=False)
    assert not should_trigger_llm(0.0, 0, True, word_count=8, has_regex_signal=False, free_tier=True)
    # flagged or long: free asks the LLM
    assert should_trigger_llm(0.0, 1, False, word_count=3, has_regex_signal=True, free_tier=True)
    assert should_trigger_llm(0.0, 0, False, word_count=60, has_regex_signal=False, free_tier=True)


@pytest_asyncio.fixture
async def aria_world(world, monkeypatch):
    """The send path with an AI provider; the AI calls are counted, not made.

    Runs the V1 pipeline (the V2 pipeline needs Postgres-only tables); the V2
    pipeline's free-tier trigger is covered by test_free_tier_llm_trigger.
    """
    from app.core.config import settings
    from app.services.aria import aria_service

    world.fam.aria_enabled = True
    world.fam.aria_mode = "standard"
    world.fam.aria_provider = "claude"
    await world.db.commit()
    monkeypatch.setattr(settings, "ARIA_V2_ENABLED", False, raising=False)
    calls = {"llm": 0, "rewrite": 0}

    async def _llm(content, context=None):
        calls["llm"] += 1
        return {"toxicity_score": 0.0, "categories": [], "triggers": [], "explanation": "", "suggestions": []}

    async def _rewrite(*args, **kwargs):
        calls["rewrite"] += 1
        return "A calmer version."

    async def _noop(*args, **kwargs):
        return None

    monkeypatch.setattr(aria_service, "analyze_with_ai", _llm)
    monkeypatch.setattr(aria_service, "generate_contextual_rewrite", _rewrite)
    monkeypatch.setattr(aria_service, "log_event", _noop)
    world.calls = calls
    return world


async def _send(w, content):
    from app.api.v1.endpoints import messages as messages_endpoint
    from app.schemas.message import MessageCreate

    data = MessageCreate(family_file_id=w.fam.id, recipient_id=w.b.id, content=content)
    return await messages_endpoint.send_message(
        message_data=data, background_tasks=BackgroundTasks(), db=w.db, current_user=w.a,
    )


@pytest.mark.asyncio
async def test_free_short_clean_message_makes_no_ai_call(aria_world):
    await _send(aria_world, "Pickup is at 5 on Friday, see you then.")
    assert aria_world.calls == {"llm": 0, "rewrite": 0}


@pytest.mark.asyncio
async def test_free_flagged_message_gets_ai_check_but_no_rewrite(aria_world):
    resp = await _send(aria_world, "You never listen to me")
    assert aria_world.calls["llm"] == 1
    assert aria_world.calls["rewrite"] == 0
    assert resp.status_code == 202
    body = json.loads(resp.body)
    assert body["suggested_rewrite"] is None
    assert body["rewrite_available"] is False
    assert body["upgrade"]["code"] == PLAN_UPGRADE_REQUIRED
    assert body["upgrade"]["required_plan"] == PLUS
    assert body["categories"]


@pytest.mark.asyncio
async def test_plus_flagged_message_gets_rewrite(aria_world):
    await _set_tier(aria_world, aria_world.pa, PLUS)
    resp = await _send(aria_world, "You never listen to me")
    assert aria_world.calls["rewrite"] == 1
    body = json.loads(resp.body)
    assert body["rewrite_available"] is True
    assert "upgrade" not in body


@pytest.mark.asyncio
async def test_free_threat_still_blocked(aria_world):
    with pytest.raises(HTTPException) as exc:
        await _send(aria_world, "I will kill you if you show up")
    assert exc.value.status_code == 400


# ── 6. Downgrades pause, never delete ──────────────────────────────────────

@pytest.mark.asyncio
async def test_downgrade_notifies_parents_and_keeps_data(world):
    from sqlalchemy import select

    from app.models.kidcoms import ChildUser
    from app.models.notification import Notification
    from app.services.plan_changes import on_plan_change

    await _set_tier(world, world.pa, COMPLETE)
    cu = await _child_user(world)

    world.pa.subscription_tier = FREE
    world.pa.subscription_status = "cancelled"
    lost = await on_plan_change(world.db, world.a.id, COMPLETE)
    await world.db.commit()
    assert set(lost) == {"kidspace", "circle", "supervised_visits"}

    notes = (await world.db.execute(select(Notification))).scalars().all()
    assert {n.user_id for n in notes} == {world.a.id, world.b.id}
    assert all(n.metadata_json["kind"] == "plan_paused" for n in notes)
    # nothing deleted or switched off: the login is simply refused until upgrade
    row = (await world.db.execute(select(ChildUser).where(ChildUser.id == cu.id))).scalar_one()
    assert row.is_active is True


@pytest.mark.asyncio
async def test_downgrade_covered_by_other_parent_is_silent(world):
    from app.services.plan_changes import on_plan_change

    await _set_tier(world, world.pb, COMPLETE)
    await _set_tier(world, world.pa, COMPLETE)
    world.pa.subscription_tier = FREE
    assert await on_plan_change(world.db, world.a.id, COMPLETE) == []
