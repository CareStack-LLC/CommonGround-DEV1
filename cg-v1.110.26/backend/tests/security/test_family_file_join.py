"""Joining a family file as parent B needs a matching invitation and an open seat.

Regression: POST /family-files/{id}/accept let ANY signed-in user join a file
that had no invitation on record, and replace an already-joined parent B.
"""

import pytest
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user


async def _setup(invited_email=None, with_b=None):
    engine, db = await make_session()
    a = make_user("a")
    users = [a] + ([with_b] if with_b else [])
    db.add_all(users)
    fam = make_family(a, with_b)
    fam.parent_b_email = invited_email
    db.add(fam)
    await db.commit()
    return engine, db, a, fam


async def _accept(db, fam, user):
    from app.services.family_file import FamilyFileService

    return await FamilyFileService(db).accept_invitation(fam.id, user)


@pytest.mark.asyncio
async def test_no_invitation_means_nobody_can_join():
    engine, db, a, fam = await _setup(invited_email=None)
    outsider = make_user("x")
    db.add(outsider)
    await db.commit()
    with pytest.raises(HTTPException) as e:
        await _accept(db, fam, outsider)
    assert e.value.status_code == 403
    await db.refresh(fam)
    assert fam.parent_b_id is None
    await engine.dispose()


@pytest.mark.asyncio
async def test_wrong_email_cannot_join_and_invitee_can_case_insensitively():
    invitee = make_user("b")
    engine, db, a, fam = await _setup(invited_email=None)
    db.add(invitee)
    fam.parent_b_email = invitee.email.upper()
    outsider = make_user("x")
    db.add(outsider)
    await db.commit()
    with pytest.raises(HTTPException) as e:
        await _accept(db, fam, outsider)
    assert e.value.status_code == 403
    joined = await _accept(db, fam, invitee)
    assert joined.parent_b_id == invitee.id
    await engine.dispose()


@pytest.mark.asyncio
async def test_joined_seat_cannot_be_taken_and_parent_a_cannot_join():
    b = make_user("b")
    engine, db, a, fam = await _setup(with_b=b)
    fam.parent_b_email = b.email
    await db.commit()
    other = make_user("other")
    other.email = b.email.replace("@", "+x@")
    db.add(other)
    await db.commit()
    for user in (other, a):
        with pytest.raises(HTTPException):
            await _accept(db, fam, user)
    await db.refresh(fam)
    assert fam.parent_b_id == b.id
    await engine.dispose()
