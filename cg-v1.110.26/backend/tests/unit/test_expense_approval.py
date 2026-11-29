"""Expense approval: the other parent approves before an expense can be paid."""

from decimal import Decimal

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user

from app.schemas.clearfund import ObligationCreate
from app.services import feature_flags
from app.services.clearfund import ClearFundService


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    db.add_all([a, b, fam])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "expense_approval", True, None)

    async def quiet(*args, **kwargs):
        return None

    import app.services.clearfund as cf
    monkeypatch.setattr(cf.realtime_service, "broadcast_obligation_created", quiet, raising=False)
    monkeypatch.setattr(ClearFundService, "_notify_other_parent", quiet)
    yield {"db": db, "a": a, "b": b, "fam": fam}
    await db.close()
    await engine.dispose()


def _data(fam_id, source="request"):
    return ObligationCreate(case_id=fam_id, source_type=source, purpose_category="medical",
                            title="Dentist", total_amount=Decimal("120"), child_ids=[])


@pytest.mark.asyncio
async def test_request_waits_for_other_parent(ctx):
    svc = ClearFundService(ctx["db"])
    ob = await svc.create_obligation(_data(ctx["fam"].id), ctx["a"])
    assert ob.status == "pending_approval"
    with pytest.raises(HTTPException) as exc:
        await svc.respond_to_obligation(ob.id, ctx["a"], True)
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException):
        await svc.respond_to_obligation(ob.id, ctx["b"], False)  # needs a reason
    ob = await svc.respond_to_obligation(ob.id, ctx["b"], True)
    assert ob.status == "open"


@pytest.mark.asyncio
async def test_declined_expense_cannot_be_paid(ctx):
    from app.services.wallet_service import wallet_service

    svc = ClearFundService(ctx["db"])
    ob = await svc.create_obligation(_data(ctx["fam"].id), ctx["a"])
    with pytest.raises(ValueError, match="approved"):
        await wallet_service.pay_obligation(
            db=ctx["db"], wallet=None, payer_id=ctx["b"].id, obligation_id=ob.id,
            amount=Decimal("60"), payment_source="card", payment_method_id="pm_x")
    ob = await svc.respond_to_obligation(ob.id, ctx["b"], False, "Not agreed in advance")
    assert ob.status == "declined" and "Not agreed" in (ob.notes or "")


@pytest.mark.asyncio
async def test_court_ordered_expense_skips_approval(ctx):
    svc = ClearFundService(ctx["db"])
    ob = await svc.create_obligation(_data(ctx["fam"].id, source="court_order"), ctx["a"])
    assert ob.status == "open"


@pytest.mark.asyncio
async def test_approval_note_is_kept_in_the_record(ctx):
    svc = ClearFundService(ctx["db"])
    ob = await svc.create_obligation(_data(ctx["fam"].id), ctx["a"])
    ob = await svc.respond_to_obligation(ob.id, ctx["b"], True, "  Thanks, booked for Tuesday ")
    assert ob.status == "open"
    assert "Approved: Thanks, booked for Tuesday" in (ob.notes or "")

    plain = await svc.create_obligation(_data(ctx["fam"].id), ctx["a"])
    plain = await svc.respond_to_obligation(plain.id, ctx["b"], True)
    assert plain.status == "open" and not plain.notes
