#!/usr/bin/env python3
"""Fill missing from/to parent on existing custody exchanges.

Uses exactly the fill-in the app applies to new exchanges
(``app.services.custody_exchange._ensure_exchange_parents``): the creator's
``exchange_type`` gives the direction ("pickup" = the creator receives the
children; "dropoff"/"both" = the creator hands them over), and a half-filled
exchange gets the family's other parent on the empty side. Without both
parents an exchange can never complete and sends no reminders.

DRY RUN BY DEFAULT: prints a per-family summary and changes nothing. Pass
--apply to write. Refuses ENVIRONMENT=production unless --allow-production.
Do not point this at production without the owner's say-so.

    cd backend
    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/mydb \\
        python -m scripts.backfill_exchange_parents            # dry run
    DATABASE_URL=... python -m scripts.backfill_exchange_parents --apply
    DATABASE_URL=... python -m scripts.backfill_exchange_parents --family <id>
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from collections import defaultdict
from typing import Any, Dict, Optional

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _async_url(url: str) -> str:
    url = url.strip()
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+asyncpg://", 1)
    if url.startswith("postgresql://") and "+asyncpg" not in url:
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


async def backfill(db, *, apply: bool = False, family_file_id: Optional[str] = None) -> Dict[str, Dict[str, Any]]:
    """Return {family_file_id: {"missing", "filled", "skipped", "reasons": {...}}}.

    Commits only when ``apply`` is True; otherwise rolls back.
    """
    from sqlalchemy import or_, select

    from app.models.custody_exchange import CustodyExchange
    from app.models.family_file import FamilyFile
    from app.services.custody_exchange import _ensure_exchange_parents

    q = select(CustodyExchange).where(
        CustodyExchange.family_file_id.isnot(None),
        or_(CustodyExchange.from_parent_id.is_(None), CustodyExchange.to_parent_id.is_(None)),
    )
    if family_file_id:
        q = q.where(CustodyExchange.family_file_id == family_file_id)
    exchanges = (await db.execute(q)).scalars().all()

    fams = {
        f.id: f
        for f in (await db.execute(
            select(FamilyFile).where(FamilyFile.id.in_({e.family_file_id for e in exchanges}))
        )).scalars().all()
    } if exchanges else {}

    summary: Dict[str, Dict[str, Any]] = defaultdict(
        lambda: {"missing": 0, "filled": 0, "skipped": 0, "reasons": defaultdict(int)}
    )
    for ex in exchanges:
        row = summary[ex.family_file_id]
        row["missing"] += 1
        await _ensure_exchange_parents(db, ex)
        if ex.from_parent_id and ex.to_parent_id:
            row["filled"] += 1
            continue
        row["skipped"] += 1
        fam = fams.get(ex.family_file_id)
        if fam is None:
            reason = "family file not found"
        elif not fam.parent_a_id or not fam.parent_b_id:
            reason = "family has only one parent"
        elif str(ex.created_by) not in (str(fam.parent_a_id), str(fam.parent_b_id)):
            reason = "creator is not a parent of the family"
        else:
            reason = "other"
        row["reasons"][reason] += 1

    if apply:
        await db.commit()
    else:
        await db.rollback()
    return {k: {**v, "reasons": dict(v["reasons"])} for k, v in summary.items()}


def print_summary(summary: Dict[str, Dict[str, Any]], apply: bool) -> None:
    mode = "APPLIED" if apply else "DRY RUN (nothing written; pass --apply to write)"
    print(f"Exchange parent backfill: {mode}")
    if not summary:
        print("No family-file exchanges are missing a parent.")
        return
    print(f"{'family_file_id':38} {'missing':>7} {'filled':>7} {'skipped':>7}  reasons")
    tot = {"missing": 0, "filled": 0, "skipped": 0}
    for fid, row in sorted(summary.items()):
        reasons = ", ".join(f"{k}: {v}" for k, v in row["reasons"].items())
        print(f"{fid:38} {row['missing']:7} {row['filled']:7} {row['skipped']:7}  {reasons}")
        for k in tot:
            tot[k] += row[k]
    print(f"{'TOTAL (' + str(len(summary)) + ' families)':38} {tot['missing']:7} {tot['filled']:7} {tot['skipped']:7}")


async def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply", action="store_true", help="write the changes (default: dry run)")
    p.add_argument("--family", help="only this family file id")
    p.add_argument("--allow-production", action="store_true", help="permit ENVIRONMENT=production")
    args = p.parse_args(argv)

    if os.environ.get("ENVIRONMENT", "").lower() == "production" and not args.allow_production:
        print("Refusing to run with ENVIRONMENT=production (pass --allow-production if the owner approved).")
        return 2
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("Set DATABASE_URL to the database you mean.")
        return 2

    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
    from sqlalchemy.orm import sessionmaker

    import app.models  # noqa: F401  (register every table)

    engine = create_async_engine(_async_url(url))
    try:
        async with sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)() as db:
            summary = await backfill(db, apply=args.apply, family_file_id=args.family)
        print_summary(summary, args.apply)
    finally:
        await engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
