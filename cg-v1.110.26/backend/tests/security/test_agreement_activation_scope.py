"""Activating one family's agreement must not touch any other family's agreements.

Regression: AgreementService.activate_agreement filtered on case_id only. Family-file
agreements have case_id=NULL, so the query matched every family-file agreement on
the platform and marked them all inactive.
"""

from datetime import datetime

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement
from app.models.custody_exchange import CustodyExchange
from app.services.agreement import AgreementService


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


def _agreement(family_file_id=None, case_id=None, status="active") -> Agreement:
    return Agreement(
        id=new_id(),
        family_file_id=family_file_id,
        case_id=case_id,
        title="SharedCare Agreement",
        status=status,
    )


@pytest_asyncio.fixture
async def two_families(db):
    a1, b1, a2, b2 = (make_user(n) for n in ("a1", "b1", "a2", "b2"))
    fam1, fam2 = make_family(a1, b1), make_family(a2, b2)
    db.add_all([a1, b1, a2, b2, fam1, fam2])

    old_same = _agreement(family_file_id=fam1.id)
    new_same = _agreement(family_file_id=fam1.id, status="approved")
    other_family = _agreement(family_file_id=fam2.id)
    db.add_all([old_same, new_same, other_family])

    old_exchange = CustodyExchange(
        id=new_id(),
        family_file_id=fam1.id,
        agreement_id=old_same.id,
        created_by=a1.id,
        exchange_type="pickup",
        child_ids=[],
        pickup_child_ids=[],
        dropoff_child_ids=[],
        scheduled_time=datetime.utcnow(),
        duration_minutes=30,
        is_recurring=True,
        status="active",
        notes_visible_to_coparent=True,
    )
    db.add(old_exchange)
    await db.commit()
    return {
        "old_same": old_same,
        "new_same": new_same,
        "other_family": other_family,
        "old_exchange": old_exchange,
    }


@pytest.mark.asyncio
async def test_only_same_family_agreements_are_returned(db, two_families):
    service = AgreementService(db)
    others = await service._other_active_agreements(two_families["new_same"])
    ids = {a.id for a in others}
    assert ids == {two_families["old_same"].id}
    assert two_families["other_family"].id not in ids


@pytest.mark.asyncio
async def test_unscoped_agreement_matches_nothing(db, two_families):
    service = AgreementService(db)
    orphan = _agreement(status="approved")
    db.add(orphan)
    await db.commit()
    assert await service._other_active_agreements(orphan) == []


@pytest.mark.asyncio
async def test_activation_leaves_other_families_active(db, two_families, monkeypatch):
    service = AgreementService(db)
    new_same = two_families["new_same"]

    async def fake_get(agreement_id, user):
        return new_same

    monkeypatch.setattr(service, "get_agreement", fake_get)
    await service.activate_agreement(new_same.id, user=None)

    await db.refresh(two_families["other_family"])
    await db.refresh(two_families["old_same"])
    await db.refresh(two_families["old_exchange"])
    assert new_same.status == "active"
    assert two_families["other_family"].status == "active"
    assert two_families["old_same"].status == "inactive"
    assert two_families["old_exchange"].status == "superseded"
