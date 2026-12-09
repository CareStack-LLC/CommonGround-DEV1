"""ClearFund ledger/balance regressions found by the core walkthrough.

- record_funding capped the funding row at the parent's share but wrote the
  UNCAPPED typed amount to the ledger, so balances went negative.
- Balances counted declined / not-yet-approved / recurring-template expenses
  as money owed.
- GET /clearfund/ledger had no access check (and returned nothing for family
  files); POST /clearfund/ledger/prepayment had no access check either.
"""

from decimal import Decimal

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user

from app.models.clearfund import Obligation, ObligationFunding
from app.schemas.clearfund import FundingCreate
from app.services.clearfund import ClearFundService, LedgerService


@pytest_asyncio.fixture
async def env(monkeypatch):
    from app.services.notification_service import notification_service
    monkeypatch.setattr(notification_service, "_dispatch_email", lambda *a, **k: None)
    engine, db = await make_session()
    a, b, x = make_user("a"), make_user("b"), make_user("x")
    fam = make_family(a, b)
    db.add_all([a, b, x, fam])
    await db.commit()
    yield db, a, b, x, fam
    await db.close()
    await engine.dispose()


async def _obligation(db, fam, creator, total, a_share, status="open"):
    ob = Obligation(family_file_id=fam.id, source_type="request", purpose_category="medical",
                    title=f"exp {status}", child_ids=[], total_amount=Decimal(total),
                    petitioner_share=Decimal(a_share), respondent_share=Decimal(total) - Decimal(a_share),
                    petitioner_percentage=50, status=status, created_by=creator.id)
    db.add(ob)
    await db.flush()
    db.add_all([
        ObligationFunding(obligation_id=ob.id, parent_id=fam.parent_a_id, amount_required=Decimal(a_share),
                          amount_funded=Decimal("0")),
        ObligationFunding(obligation_id=ob.id, parent_id=fam.parent_b_id,
                          amount_required=Decimal(total) - Decimal(a_share), amount_funded=Decimal("0")),
    ])
    await db.commit()
    return ob


@pytest.mark.asyncio
async def test_overpayment_ledger_records_applied_amount(env):
    db, a, b, x, fam = env
    ob = await _obligation(db, fam, a, "100", "50")
    svc = ClearFundService(db)
    await svc.record_funding(ob.id, FundingCreate(amount=Decimal("999")), b)
    entries, total = await LedgerService(db).get_ledger_entries(fam.id, a)
    assert total == 1 and entries[0].amount == Decimal("50")
    assert entries[0].confirmation_status == "pending_confirmation"
    with pytest.raises(HTTPException) as e:  # share already fully reported
        await svc.record_funding(ob.id, FundingCreate(amount=Decimal("1")), b)
    assert e.value.status_code == 400
    await svc.confirm_reported_payment(entries[0].id, a)  # self-reported: A confirms
    with pytest.raises(HTTPException) as e:  # share already fully paid
        await svc.record_funding(ob.id, FundingCreate(amount=Decimal("1")), b)
    assert e.value.status_code == 400
    bal = await svc.get_balance_summary(fam.id, a)
    assert bal.respondent_balance == Decimal("0")
    assert bal.petitioner_balance == Decimal("50")


@pytest.mark.asyncio
async def test_balance_ignores_declined_pending_and_templates(env):
    db, a, b, x, fam = env
    await _obligation(db, fam, a, "100", "50")
    for st in ("declined", "pending_approval", "template", "cancelled"):
        await _obligation(db, fam, a, "1000", "500", status=st)
    bal = await ClearFundService(db).get_balance_summary(fam.id, b)
    assert bal.petitioner_balance == Decimal("50") and bal.respondent_balance == Decimal("50")
    assert bal.petitioner_owes_respondent == Decimal("50")


@pytest.mark.asyncio
async def test_ledger_and_prepayment_require_family_membership(env):
    db, a, b, x, fam = env
    ledger = LedgerService(db)
    with pytest.raises(HTTPException) as e:
        await ledger.get_ledger_entries(fam.id, x)
    assert e.value.status_code == 403
    with pytest.raises(HTTPException) as e:
        await ledger.record_prepayment(fam.id, Decimal("1000"), "fake credit", x)
    assert e.value.status_code == 403
    entry = await ledger.record_prepayment(fam.id, Decimal("20"), "paid ahead", a)
    assert entry.family_file_id == fam.id and entry.obligee_id == b.id
