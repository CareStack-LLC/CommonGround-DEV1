"""Read the KidSpace library draft (scripts/content/kids_library_draft.json).

Used by seed_kidspace_media.py and seed_kidspace_books.py through their
``--from-draft --approved-only`` option. Only entries the owner has marked
``"status": "approved"`` are returned. Entries whose licence is not verified
are skipped even when approved, so an unverified licence can't reach children
by accident; fix the licence (and set ``licence_verified`` to true) first.

No database or network access here, so this module is safe to unit test.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field
from typing import Optional

logger = logging.getLogger(__name__)

DEFAULT_DRAFT_PATH = os.path.join(
    os.path.dirname(__file__), "content", "kids_library_draft.json"
)

AGE_BANDS = {"3-5": (3, 5), "6-8": (6, 8), "9-12": (9, 12)}


@dataclass
class DraftEntry:
    id: str
    title: str
    type: str  # "book" | "video"
    source: str
    source_url: str
    file_url: Optional[str]
    poster_url: Optional[str]
    licence: str
    attribution: str
    age_min: int
    age_max: int
    description: str
    pages: Optional[int] = None
    minutes: Optional[float] = None
    advisories: list[str] = field(default_factory=list)

    @property
    def description_with_credit(self) -> str:
        """KidSpace rows have no licence column yet, so the credit the licence
        requires travels in the description shown to families."""
        return f"{self.description}\n\nCredit: {self.attribution}"


class DraftError(ValueError):
    pass


def load_approved(
    kind: str, path: Optional[str] = None, approved_only: bool = True
) -> list[DraftEntry]:
    """Return approved entries of one type ("book" or "video") from the draft."""
    if kind not in ("book", "video"):
        raise DraftError(f"Unknown entry type: {kind}")
    if not approved_only:
        # Drafts are never imported wholesale: the owner approves each title.
        raise DraftError("--from-draft needs --approved-only")

    with open(path or DEFAULT_DRAFT_PATH, encoding="utf-8") as fh:
        doc = json.load(fh)
    entries = doc.get("entries")
    if not isinstance(entries, list):
        raise DraftError("Draft file has no 'entries' list")

    out: list[DraftEntry] = []
    seen: set[str] = set()
    for raw in entries:
        if raw.get("type") != kind or raw.get("status") != "approved":
            continue
        title = (raw.get("title") or "").strip()
        if not title:
            raise DraftError(f"Approved entry {raw.get('id')!r} has no title")
        if not raw.get("licence_verified"):
            logger.warning("  [skip] %s: approved, but its licence isn't verified", title)
            continue
        if not raw.get("attribution"):
            logger.warning("  [skip] %s: approved, but it has no attribution text", title)
            continue
        if not raw.get("file_url"):
            logger.warning("  [skip] %s: approved, but it has no file_url to import", title)
            continue
        band = raw.get("age_band")
        if band not in AGE_BANDS:
            raise DraftError(f"{title}: unknown age_band {band!r}")
        if title in seen:
            raise DraftError(f"Duplicate approved title: {title}")
        seen.add(title)
        age_min, age_max = AGE_BANDS[band]
        length = raw.get("length") or {}
        out.append(
            DraftEntry(
                id=raw["id"],
                title=title,
                type=kind,
                source=raw.get("source", ""),
                source_url=raw["source_url"],
                file_url=raw["file_url"],
                poster_url=raw.get("poster_url"),
                licence=raw["licence"],
                attribution=raw["attribution"],
                age_min=age_min,
                age_max=age_max,
                description=raw.get("description") or "",
                pages=length.get("pages"),
                minutes=length.get("minutes"),
                advisories=list(raw.get("advisories") or []),
            )
        )
    return out
