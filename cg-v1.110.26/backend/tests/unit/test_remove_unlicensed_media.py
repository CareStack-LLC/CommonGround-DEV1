"""scripts/content/remove_unlicensed_media.py hides the dropped KidSpace titles."""

import importlib.util
from pathlib import Path

import pytest

from tests.security._fixtures import make_session, new_id

from app.models.kidspace_media import KidSpaceBook, KidSpaceMovie

_PATH = Path(__file__).resolve().parents[2] / "scripts" / "content" / "remove_unlicensed_media.py"
_spec = importlib.util.spec_from_file_location("remove_unlicensed_media", _PATH)
rum = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rum)


def _movie(title, featured=False):
    return KidSpaceMovie(id=new_id(), title=title, is_visible=True, is_approved=True,
                         is_featured=featured)


def _book(title):
    return KidSpaceBook(id=new_id(), title=title, is_visible=True, is_approved=True)


@pytest.mark.asyncio
async def test_dry_run_changes_nothing_then_real_run_deactivates():
    engine, db = await make_session()
    try:
        keep_m, keep_b = _movie("Flip the Frog: Fiddlesticks"), _book("Heidi")
        db.add_all([
            _movie("Betty Boop: Snow-White", featured=True), _movie("Popeye: Big Bad Sinbad"),
            _book("The Jungle Book"), _book("The Adventures of Tom Sawyer"), keep_m, keep_b,
        ])
        await db.commit()

        lines = await rum.deactivate(db, dry_run=True)
        assert len(lines) == 4
        assert all(m.is_approved for m in (await db.execute(
            KidSpaceMovie.__table__.select())).all())

        lines = await rum.deactivate(db, dry_run=False)
        assert len(lines) == 4
        from sqlalchemy import select
        movies = {m.title: m for m in (await db.execute(select(KidSpaceMovie))).scalars()}
        books = {b.title: b for b in (await db.execute(select(KidSpaceBook))).scalars()}
        for t in ("Betty Boop: Snow-White", "Popeye: Big Bad Sinbad"):
            assert not movies[t].is_approved and not movies[t].is_visible
            assert not movies[t].is_featured
        for t in ("The Jungle Book", "The Adventures of Tom Sawyer"):
            assert not books[t].is_approved and not books[t].is_visible
        assert movies["Flip the Frog: Fiddlesticks"].is_approved
        assert books["Heidi"].is_approved

        again = await rum.deactivate(db, dry_run=False)
        assert all("already inactive" in line for line in again)
    finally:
        await db.close()
        await engine.dispose()
