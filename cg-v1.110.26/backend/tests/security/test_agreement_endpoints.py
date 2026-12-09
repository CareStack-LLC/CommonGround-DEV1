"""Agreement endpoint regressions found by the core walkthrough.

- POST /agreements/{id}/accept-default had no authorization at all (any
  signed-in user could accept/activate another family's agreement) and also
  500'd on every call (``select`` / ``Agreement`` were never imported).
- GET /agreements/{id}/versions 500'd on every call (response model field
  change_summary has no matching model attribute).
- create_default_agreement passed a non-existent ``created_by`` column, so
  the "start with a Good Faith agreement" option never created anything.
"""

from datetime import datetime

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement, AgreementVersion


@pytest_asyncio.fixture
async def env():
    engine, db = await make_session()
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="Good Faith", status="pending_approval",
                   agreement_version="good_faith", is_default=True, petitioner_approved=True)
    db.add_all([a, b, x, fam, ag])
    await db.commit()
    yield db, a, b, x, fam, ag
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_accept_default_rejects_outsider_and_creator(env):
    from app.api.v1.endpoints.agreements import accept_default_agreement

    db, a, b, x, fam, ag = env
    with pytest.raises(HTTPException) as e:
        await accept_default_agreement(ag.id, current_user=x, db=db)
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        await accept_default_agreement(ag.id, current_user=a, db=db)
    assert e.value.status_code == 403
    await db.refresh(ag)
    assert ag.status == "pending_approval" and not ag.respondent_approved


@pytest.mark.asyncio
async def test_accept_default_by_co_parent_activates(env):
    from app.api.v1.endpoints.agreements import accept_default_agreement

    db, a, b, x, fam, ag = env
    out = await accept_default_agreement(ag.id, current_user=b, db=db)
    assert out["status"] == "active"
    await db.refresh(ag)
    assert ag.respondent_approved


@pytest.mark.asyncio
async def test_versions_endpoint_serializes(env):
    from app.api.v1.endpoints.agreements import get_agreement_versions

    db, a, b, x, fam, ag = env
    db.add(AgreementVersion(id=new_id(), agreement_id=ag.id, version_number=1, created_by=a.id,
                            data={}, version_notes="both approved",
                            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    await db.commit()
    out = await get_agreement_versions(ag.id, current_user=b, db=db)
    assert len(out) == 1 and out[0].change_summary == "both approved"
    with pytest.raises(HTTPException):
        await get_agreement_versions(ag.id, current_user=x, db=db)


@pytest.mark.asyncio
async def test_create_default_agreement_works(env):
    from app.services.agreement import AgreementService

    db, a, b, x, fam, ag = env
    created = await AgreementService(db).create_default_agreement(family_file_id=fam.id, user=a)
    assert created.is_default and created.petitioner_approved


@pytest.mark.asyncio
async def test_submit_notifies_co_parent(env):
    from unittest.mock import AsyncMock, patch

    from app.api.v1.endpoints.agreements import submit_for_approval

    db, a, b, x, fam, ag = env
    ag.status = "draft"
    await db.commit()
    with patch("app.api.v1.endpoints.agreements.AgreementService") as svc, \
            patch("app.services.notification_service.notification_service.create",
                  new_callable=AsyncMock) as create:
        svc.return_value.submit_for_approval = AsyncMock(return_value=ag)
        await submit_for_approval(ag.id, current_user=a, db=db)
    assert create.await_args.kwargs["user_id"] == b.id
