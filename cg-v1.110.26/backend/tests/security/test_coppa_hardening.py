"""COPPA hardening regressions (migration coppa_hardening_c4).

1. Circle calls honour the family's parent-approval mode (both_parents by
   default), the same rule as Circle chat and KidComs invites.
2. Age gates: parents and Circle contacts must confirm 18+; under-18 refused.
3. Device-setup lookup reveals no family id or name, is rate limited per IP,
   and codes are single use.
4. Sensitive child fields are encrypted at rest.
5. Chore proof photos: parents only, hidden after 30 days.
"""

from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import text
from starlette.requests import Request

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.core import field_crypto
from app.models.child import Child
from app.models.chore import Chore, ChoreStatus
from app.models.circle import CircleContact
from app.models.kidcoms import ChildUser, CirclePermission, CircleUser, KidComsSettings


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


async def _family_with_child(db):
    pa, pb = make_user("pa"), make_user("pb")
    fam = make_family(pa, pb)
    child = Child(
        id=new_id(),
        family_file_id=fam.id,
        first_name="Robin",
        last_name="Test",
        date_of_birth=date(2018, 5, 1),
    )
    db.add_all([pa, pb, fam, child])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, pa.id))
    await db.commit()
    return pa, pb, fam, child


async def _contact(db, fam, child, pa, *, relationship="grandparent", a=True, b=True):
    contact = CircleContact(
        id=new_id(),
        family_file_id=fam.id,
        child_id=child.id,
        contact_name="Gran",
        contact_email=f"gran-{new_id()[:6]}@test.com",
        relationship_type=relationship,
        added_by=pa.id,
        approved_by_parent_a_at=datetime.utcnow() if a else None,
        approved_by_parent_b_at=datetime.utcnow() if b else None,
        is_active=True,
        is_verified=True,
    )
    perm = CirclePermission(
        id=new_id(),
        circle_contact_id=contact.id,
        child_id=child.id,
        family_file_id=fam.id,
        can_video_call=True,
        can_voice_call=True,
    )
    db.add_all([contact, perm])
    await db.commit()
    return contact


# --- 1. Circle call approval ------------------------------------------------

@pytest.mark.asyncio
async def test_call_blocked_until_both_parents_approve_by_default(db):
    from app.services.circle_call import CircleCallService

    pa, _, fam, child = await _family_with_child(db)
    contact = await _contact(db, fam, child, pa, b=False)  # only parent A
    svc = CircleCallService()

    allowed, reason, _ = await svc.validate_call_permission(db, contact.id, child.id, "video")
    assert not allowed
    assert "Both parents" in reason

    contact.approved_by_parent_b_at = datetime.utcnow()
    await db.commit()
    allowed, _, _ = await svc.validate_call_permission(db, contact.id, child.id, "video")
    assert allowed


@pytest.mark.asyncio
async def test_call_explicit_both_parents_and_either_parent_modes(db):
    from app.services.circle_call import CircleCallService

    pa, _, fam, child = await _family_with_child(db)
    contact = await _contact(db, fam, child, pa, b=False)
    settings = KidComsSettings(id=new_id(), family_file_id=fam.id, circle_approval_mode="both_parents")
    db.add(settings)
    await db.commit()
    svc = CircleCallService()
    assert not (await svc.validate_call_permission(db, contact.id, child.id, "audio"))[0]

    settings.circle_approval_mode = "either_parent"
    await db.commit()
    assert (await svc.validate_call_permission(db, contact.id, child.id, "audio"))[0]


@pytest.mark.asyncio
async def test_call_blocked_for_unapproved_inactive_or_other_family(db):
    from app.services.circle_call import CircleCallService

    pa, _, fam, child = await _family_with_child(db)
    svc = CircleCallService()

    none_approved = await _contact(db, fam, child, pa, a=False, b=False)
    assert not (await svc.validate_call_permission(db, none_approved.id, child.id, "video"))[0]

    inactive = await _contact(db, fam, child, pa)
    inactive.is_active = False
    await db.commit()
    assert not (await svc.validate_call_permission(db, inactive.id, child.id, "video"))[0]

    # A permission row pointing at a child in another family is not enough.
    _, _, _, other_child = await _family_with_child(db)
    stray = await _contact(db, fam, child, pa)
    db.add(CirclePermission(
        id=new_id(), circle_contact_id=stray.id, child_id=other_child.id,
        family_file_id=fam.id, can_video_call=True,
    ))
    await db.commit()
    assert not (await svc.validate_call_permission(db, stray.id, other_child.id, "video"))[0]


# --- 2. Age gates -----------------------------------------------------------

def _years_ago(years: int, days: int = 0) -> date:
    today = date.today()
    try:
        d = today.replace(year=today.year - years)
    except ValueError:  # 29 Feb
        d = today.replace(year=today.year - years, day=28)
    return d - timedelta(days=days)


def test_require_adult_rules():
    from app.services.auth import require_adult

    require_adult(True, _years_ago(18))  # 18 today
    require_adult(True, _years_ago(40))

    for attested, dob, code in [
        (False, _years_ago(40), 400),         # no attestation
        (True, None, 400),                    # no date of birth
        (True, _years_ago(18, days=-1), 403), # 18 tomorrow
        (True, _years_ago(12), 403),
        (True, date.today() + timedelta(days=1), 400),
    ]:
        with pytest.raises(HTTPException) as exc:
            require_adult(attested, dob)
        assert exc.value.status_code == code


@pytest.mark.asyncio
async def test_register_refuses_minor_before_creating_anything(db):
    from app.schemas.auth import RegisterRequest
    from app.services.auth import AuthService

    supabase = MagicMock()
    with patch("app.services.auth.get_supabase_client", return_value=supabase):
        svc = AuthService(db)
        for attested, dob in [(False, _years_ago(30)), (True, _years_ago(15))]:
            req = RegisterRequest(
                email="teen@test.com", password="abcd1234", first_name="T", last_name="N",
                age_attested=attested, date_of_birth=dob,
            )
            with pytest.raises(HTTPException):
                await svc.register_user(req)
    supabase.auth.sign_up.assert_not_called()


@pytest.mark.asyncio
async def test_oauth_new_account_needs_attestation(db):
    from app.schemas.auth import OAuthSyncRequest
    from app.services.auth import AuthService

    sid = new_id()
    admin = MagicMock()
    admin.auth.get_user.return_value = SimpleNamespace(user=SimpleNamespace(id=sid))
    with patch("app.services.auth.get_supabase_client", return_value=MagicMock()), \
         patch("app.core.supabase.get_supabase_admin_client", return_value=admin):
        svc = AuthService(db)
        req = OAuthSyncRequest(access_token="t", supabase_id=sid, email="new@test.com", first_name="N")
        with pytest.raises(HTTPException) as exc:
            await svc.oauth_sync(req)
        assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_circle_contact_must_attest_adult(db):
    from app.api.v1.endpoints import my_circle
    from app.schemas.kidcoms import CircleUserAcceptInviteRequest

    pa, _, fam, child = await _family_with_child(db)
    contact = await _contact(db, fam, child, pa, relationship="sibling")
    contact.is_verified = False
    cu = CircleUser(
        id=new_id(), circle_contact_id=contact.id, email=contact.contact_email,
        invite_token="tok-123", invite_expires_at=datetime.utcnow() + timedelta(days=1),
    )
    db.add(cu)
    await db.commit()

    with pytest.raises(HTTPException) as exc:
        await my_circle.accept_circle_invite(
            CircleUserAcceptInviteRequest(invite_token="tok-123", password="abcd1234", confirm_password="abcd1234"),
            db=db,
        )
    assert exc.value.status_code == 400
    assert "under 18" in exc.value.detail
    await db.refresh(cu)
    assert cu.invite_accepted_at is None and cu.invite_token == "tok-123"  # link still usable

    with patch.object(my_circle, "push_service", MagicMock(send_notification=AsyncMock())), \
         patch.object(my_circle, "_create_event_log", AsyncMock()), \
         patch.object(my_circle.ActivityService, "create_activity", AsyncMock()):
        await my_circle.accept_circle_invite(
            CircleUserAcceptInviteRequest(
                invite_token="tok-123", password="abcd1234", confirm_password="abcd1234", age_attested=True,
            ),
            db=db,
        )
    await db.refresh(cu)
    assert cu.age_attested_at is not None


def test_refusal_message_names_minor_relatives():
    from app.api.v1.endpoints.my_circle import circle_contact_age_refusal

    assert "under 18 can't be a Circle contact" in circle_contact_age_refusal("cousin")
    assert "18 or older" in circle_contact_age_refusal("grandparent")


# --- 3. Device-setup lookup -------------------------------------------------

def _request(ip: str = "203.0.113.7") -> Request:
    return Request({"type": "http", "headers": [], "client": (ip, 1234), "path": "/"})


async def _child_user(db, fam, child, code="ABCD2345", hours=24):
    cu = ChildUser(
        id=new_id(), child_id=child.id, family_file_id=fam.id, username="SuperRobin",
        avatar_id="fox", device_setup_code=code,
        device_setup_expires_at=datetime.utcnow() + timedelta(hours=hours),
    )
    db.add(cu)
    await db.commit()
    return cu


@pytest.fixture(autouse=True)
def _no_redis():
    from app.api.v1.endpoints import my_circle

    my_circle._device_setup_attempts.clear()
    with patch("app.core.redis_client.get_redis", AsyncMock(return_value=None)):
        yield


@pytest.mark.asyncio
async def test_lookup_reveals_no_family_id_or_name_and_code_is_single_use(db):
    from app.api.v1.endpoints import my_circle

    _, _, fam, child = await _family_with_child(db)
    cu = await _child_user(db, fam, child)

    res = await my_circle.validate_device_setup_code("abcd2345", _request(), db=db)
    body = res.model_dump()
    assert set(body) == {"confirmation_token", "initial", "avatar_id", "expires_in"}
    assert body["initial"] == "R"
    assert fam.id not in str(body) and "Robin" not in str(body)

    # Looking up again does not consume it.
    await my_circle.validate_device_setup_code("ABCD2345", _request(), db=db)

    redeemed = await my_circle.redeem_device_setup_code(
        my_circle.DeviceSetupRedeemRequest(confirmation_token=res.confirmation_token), db=db
    )
    assert redeemed.family_file_id == fam.id
    await db.refresh(cu)
    assert cu.device_setup_code is None

    with pytest.raises(HTTPException):
        await my_circle.redeem_device_setup_code(
            my_circle.DeviceSetupRedeemRequest(confirmation_token=res.confirmation_token), db=db
        )
    with pytest.raises(HTTPException) as exc:
        await my_circle.validate_device_setup_code("ABCD2345", _request(), db=db)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_expired_code_and_forged_token_refused(db):
    from app.api.v1.endpoints import my_circle
    from app.core.security import create_access_token

    _, _, fam, child = await _family_with_child(db)
    cu = await _child_user(db, fam, child, hours=-1)
    with pytest.raises(HTTPException) as exc:
        await my_circle.validate_device_setup_code("ABCD2345", _request(), db=db)
    assert exc.value.status_code == 404

    # A token for the child but with the wrong type (e.g. a child login token)
    # or a stale code fingerprint cannot redeem.
    cu.device_setup_expires_at = datetime.utcnow() + timedelta(hours=1)
    await db.commit()
    for claims in (
        {"sub": cu.id, "type": "child_user"},
        {"sub": cu.id, "type": "device_setup_confirm", "code_fp": "nope"},
    ):
        with pytest.raises(HTTPException):
            await my_circle.redeem_device_setup_code(
                my_circle.DeviceSetupRedeemRequest(confirmation_token=create_access_token(claims)), db=db
            )


@pytest.mark.asyncio
async def test_lookup_rate_limited_per_ip(db):
    from app.api.v1.endpoints import my_circle

    for _ in range(my_circle.DEVICE_SETUP_MAX_ATTEMPTS):
        with pytest.raises(HTTPException) as exc:
            await my_circle.validate_device_setup_code("ZZZZ9999", _request("198.51.100.1"), db=db)
        assert exc.value.status_code == 404
    with pytest.raises(HTTPException) as exc:
        await my_circle.validate_device_setup_code("ZZZZ9999", _request("198.51.100.1"), db=db)
    assert exc.value.status_code == 429
    # Another IP is unaffected.
    with pytest.raises(HTTPException) as exc:
        await my_circle.validate_device_setup_code("ZZZZ9999", _request("198.51.100.2"), db=db)
    assert exc.value.status_code == 404


# --- 4. Field encryption ----------------------------------------------------

@pytest.mark.asyncio
async def test_child_medical_fields_encrypted_at_rest(db):
    _, _, fam, child = await _family_with_child(db)
    child.allergies = "peanuts"
    child.therapist_phone = "555-0100"
    child.insurance_policy_number = "POL-778899"
    await db.commit()

    raw = (await db.execute(
        text("SELECT allergies, therapist_phone, insurance_policy_number, first_name FROM children WHERE id = :i"),
        {"i": child.id},
    )).one()
    for value in raw[:3]:
        assert value.startswith(field_crypto.TOKEN_PREFIX)
        assert "peanuts" not in value and "555" not in value and "778899" not in value
    assert raw[3] == "Robin"  # non-sensitive fields untouched

    child_id = child.id
    db.expire_all()
    loaded = (await db.execute(
        Child.__table__.select().where(Child.id == child_id)
    )).one()
    assert loaded.allergies == "peanuts"
    assert loaded.therapist_phone == "555-0100"


def test_round_trip_and_wrong_key_fails(monkeypatch):
    token = field_crypto.encrypt_value("asthma")
    assert token != "asthma"
    assert field_crypto.decrypt_value(token) == "asthma"
    # Fresh IV each time.
    assert field_crypto.encrypt_value("asthma") != token

    from cryptography.fernet import Fernet

    monkeypatch.setenv("FIELD_ENCRYPTION_KEY", Fernet.generate_key().decode())
    field_crypto.reset_cipher_cache()
    try:
        with pytest.raises(field_crypto.FieldDecryptionError):
            field_crypto.decrypt_value(token)
    finally:
        monkeypatch.delenv("FIELD_ENCRYPTION_KEY")
        field_crypto.reset_cipher_cache()


def test_rotation_keeps_old_data_readable(monkeypatch):
    from cryptography.fernet import Fernet

    old_token = field_crypto.encrypt_value("ADHD plan")
    new_key = Fernet.generate_key().decode()
    monkeypatch.setenv(
        "FIELD_ENCRYPTION_KEY", f"{new_key},{field_crypto.derived_key_for_rotation()}"
    )
    field_crypto.reset_cipher_cache()
    try:
        assert field_crypto.decrypt_value(old_token) == "ADHD plan"
        rotated = field_crypto.reencrypt_value(old_token)
        assert Fernet(new_key.encode()).decrypt(rotated.encode()).decode() == "ADHD plan"
    finally:
        monkeypatch.delenv("FIELD_ENCRYPTION_KEY")
        field_crypto.reset_cipher_cache()


# --- 5. Chore proof photos --------------------------------------------------

async def _chore_with_photo(db, fam, child, pa, *, expires_in_days):
    chore = Chore(
        id=new_id(), family_file_id=fam.id, child_id=child.id, assigned_by=pa.id,
        title="Dishes", status=ChoreStatus.COMPLETED,
        completion_photo_url="https://stale.example/old",
        completion_photo_bucket="chore-proofs", completion_photo_key="k/1.jpg",
        completion_photo_expires_at=datetime.utcnow() + timedelta(days=expires_in_days),
    )
    db.add(chore)
    await db.commit()
    return chore


@pytest.mark.asyncio
async def test_parent_sees_fresh_photo_until_it_expires(db):
    from app.api.v1.endpoints import chores

    pa, _, fam, child = await _family_with_child(db)
    live = await _chore_with_photo(db, fam, child, pa, expires_in_days=29)
    old = await _chore_with_photo(db, fam, child, pa, expires_in_days=-1)

    storage = MagicMock()
    storage.return_value.get_signed_url = AsyncMock(return_value="https://signed.example/x")
    with patch.object(chores, "SupabaseStorageService", storage):
        result = await chores.list_chores_for_family(
            family_file_id=fam.id, child_id=None, status_filter=None, current_user=pa, db=db
        )
    by_id = {c.id: c for c in result}
    assert by_id[live.id].completion_photo_url == "https://signed.example/x"
    assert by_id[old.id].completion_photo_url is None


@pytest.mark.asyncio
async def test_outsider_and_child_do_not_get_photo_link(db):
    from app.api.v1.endpoints import chores

    pa, _, fam, child = await _family_with_child(db)
    await _chore_with_photo(db, fam, child, pa, expires_in_days=10)

    outsider = make_user("x")
    db.add(outsider)
    await db.commit()
    with pytest.raises(HTTPException) as exc:
        await chores.list_chores_for_family(
            family_file_id=fam.id, child_id=None, status_filter=None, current_user=outsider, db=db
        )
    assert exc.value.status_code == 403

    mine = await chores.list_my_chores(current_child=SimpleNamespace(child_id=child.id), db=db)
    assert mine[0].completion_photo_url is None
    assert mine[0].has_completion_photo is True


def test_retention_is_30_days():
    from app.api.v1.endpoints import chores

    assert chores.CHORE_PROOF_RETENTION == timedelta(days=30)
    assert chores._proof_photo_expired(SimpleNamespace(completion_photo_expires_at=None))
