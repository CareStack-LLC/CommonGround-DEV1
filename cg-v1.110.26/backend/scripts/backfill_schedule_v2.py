"""One-off: give families from before schedule_v2 their v2 schedule.

DRY RUN BY DEFAULT: prints what it would do for each family and writes
nothing. With --apply it backfills (one transaction per family). The same
backfill also runs lazily the first time a family opens a v2 page and from the
nightly roller, so this script is optional - use it to see the switch-over
before turning it on, or to retry families marked "skipped" (--force).

    DATABASE_URL=postgresql+asyncpg://... python -m scripts.backfill_schedule_v2
    DATABASE_URL=... python -m scripts.backfill_schedule_v2 --apply [--family ID] [--force]

Refuses a non-local database unless --i-know-this-is-production is passed
(never run it against production without the owner's go-ahead).
See app/services/schedule_engine/backfill.py for what it does.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from urllib.parse import urlparse


async def run(apply: bool, family: str | None, force: bool) -> int:
    from sqlalchemy import select

    import app.models  # noqa: F401
    from app.core.database import AsyncSessionLocal
    from app.models.family_file import FamilyFile
    from app.services import feature_flags
    from app.services.schedule_engine.backfill import ensure_v2_schedule

    async with AsyncSessionLocal() as db:
        q = select(FamilyFile.id).where(FamilyFile.status == "active")
        if family:
            q = q.where(FamilyFile.id == family)
        ids = [r[0] for r in (await db.execute(q)).all()]

    counts: dict = {}
    for fid in ids:
        async with AsyncSessionLocal() as db:
            fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == fid))).scalar_one()
            if not await feature_flags.is_enabled(db, fid, "schedule_v2"):
                print(f"{fid} flag-off         (schedule_v2 is off for this family; left alone)")
                counts["flag-off"] = counts.get("flag-off", 0) + 1
                continue
            try:
                res = await ensure_v2_schedule(db, fam, dry_run=not apply, force=force)
                if apply:
                    await db.commit()
                else:
                    await db.rollback()
            except Exception as exc:  # report and carry on
                await db.rollback()
                print(f"{fid} ERROR {type(exc).__name__}: {exc}")
                counts["error"] = counts.get("error", 0) + 1
                continue
            print(res.line())
            counts[res.status] = counts.get(res.status, 0) + 1
    print(("APPLIED" if apply else "DRY RUN (nothing written; pass --apply)") + f": {counts}")
    return 1 if counts.get("error") else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="write the backfill (default: dry run)")
    ap.add_argument("--family", help="only this family file id")
    ap.add_argument("--force", action="store_true", help="retry families previously marked skipped")
    ap.add_argument("--i-know-this-is-production", action="store_true", dest="prod_ok")
    args = ap.parse_args()
    host = urlparse(os.environ.get("DATABASE_URL", "").replace("+asyncpg", "")).hostname
    if host not in ("localhost", "127.0.0.1") and not args.prod_ok:
        sys.exit(f"Refusing to run against {host!r}: pass --i-know-this-is-production to confirm.")
    return asyncio.run(run(args.apply, args.family, args.force))


if __name__ == "__main__":
    sys.exit(main())
