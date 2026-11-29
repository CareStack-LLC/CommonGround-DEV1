"""
Deactivate unlicensed or unsuitable KidSpace titles in an existing database.

The seed scripts no longer create these titles (see
docs/content/KIDS_LIBRARY_DRAFT.md, "Audit: what ships today"), but databases
that were seeded earlier still hold them. This script hides them from children
without deleting anything, so an admin can still see what was there:

  Movies (kidspace_movies): every title starting "Betty Boop" or "Popeye"
  Books  (kidspace_books):  "The Adventures of Tom Sawyer", "The Jungle Book"

For each match it sets is_approved = false, is_visible = false and, for movies,
is_featured = false. No schema change, no migration. Safe to re-run.

Usage:
  cd backend
  source .venv/bin/activate
  DATABASE_URL=postgresql+asyncpg://... python scripts/content/remove_unlicensed_media.py --dry-run
  DATABASE_URL=postgresql+asyncpg://... python scripts/content/remove_unlicensed_media.py

--dry-run prints every row it would change and writes nothing.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from typing import Optional

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker

from app.models.kidspace_media import KidSpaceBook, KidSpaceMovie

MOVIE_TITLE_PREFIXES = ("Betty Boop", "Popeye")
BOOK_TITLES = ("The Adventures of Tom Sawyer", "The Jungle Book")


def movie_filter():
    return or_(*[KidSpaceMovie.title.ilike(f"{p}%") for p in MOVIE_TITLE_PREFIXES])


def book_filter():
    return KidSpaceBook.title.in_(BOOK_TITLES)


def _needs_change(row, *, movie: bool) -> bool:
    if row.is_approved or row.is_visible:
        return True
    return movie and bool(row.is_featured)


async def deactivate(db: AsyncSession, *, dry_run: bool) -> list[str]:
    """Deactivate the listed titles. Returns one line per row changed (or that
    would be changed with dry_run). Commits unless dry_run."""
    lines: list[str] = []

    movies = (await db.execute(select(KidSpaceMovie).where(movie_filter()))).scalars().all()
    for m in movies:
        if not _needs_change(m, movie=True):
            lines.append(f"movie  {m.id}  {m.title!r}: already inactive")
            continue
        lines.append(
            f"movie  {m.id}  {m.title!r}: is_approved {m.is_approved}->False, "
            f"is_visible {m.is_visible}->False, is_featured {m.is_featured}->False"
        )
        if not dry_run:
            m.is_approved = False
            m.is_visible = False
            m.is_featured = False

    books = (await db.execute(select(KidSpaceBook).where(book_filter()))).scalars().all()
    for b in books:
        if not _needs_change(b, movie=False):
            lines.append(f"book   {b.id}  {b.title!r}: already inactive")
            continue
        lines.append(
            f"book   {b.id}  {b.title!r}: is_approved {b.is_approved}->False, "
            f"is_visible {b.is_visible}->False"
        )
        if not dry_run:
            b.is_approved = False
            b.is_visible = False

    if dry_run:
        await db.rollback()
    else:
        await db.commit()
    return lines


async def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Deactivate unlicensed KidSpace titles.")
    ap.add_argument("--dry-run", action="store_true", help="print changes, write nothing")
    args = ap.parse_args(argv)

    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("DATABASE_URL not set", file=sys.stderr)
        return 2
    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+asyncpg://", 1)

    engine = create_async_engine(db_url, connect_args={"statement_cache_size": 0})
    Session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with Session() as db:
            lines = await deactivate(db, dry_run=args.dry_run)
    finally:
        await engine.dispose()

    prefix = "[dry run] would change" if args.dry_run else "changed"
    if not lines:
        print("No matching titles found.")
    for line in lines:
        print(f"{prefix}: {line}" if "already inactive" not in line else line)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
