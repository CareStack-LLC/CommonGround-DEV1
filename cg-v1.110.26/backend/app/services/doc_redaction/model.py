"""Shared types for document redaction. No FastAPI / database imports here."""
from __future__ import annotations

import unicodedata
from dataclasses import dataclass, field
from datetime import date
from typing import Dict, List, Optional, Tuple

Rect = Tuple[float, float, float, float]


class DocRedactionError(Exception):
    """The document was NOT sent to the AI. ``str(exc)`` is safe to show a user
    and to store; ``reason`` is a short machine code. Neither holds document text."""

    user_message = (
        "We couldn't prepare this document safely, so it was not sent for AI reading. "
        "Please enter the details by hand."
    )

    def __init__(self, reason: str, counts: Optional[Dict[str, int]] = None):
        super().__init__(self.user_message)
        self.reason = reason
        self.counts = dict(counts or {})


class UnreadableDocumentError(DocRedactionError):
    """A scan / photo (or a page of one) could not be read well enough to redact."""

    user_message = (
        "We couldn't read this scan safely, so it was not sent for AI reading. "
        "Please enter the details by hand."
    )


class OcrUnavailableError(UnreadableDocumentError):
    """Local OCR is not installed, so scanned pages cannot be redacted."""


class OutboundLeakError(DocRedactionError):
    """The last check before sending found a personal detail still present."""

    user_message = (
        "We couldn't remove every personal detail from this document, so it was not "
        "sent for AI reading. Please enter the details by hand."
    )


class RedactionDisabledError(DocRedactionError):
    """DOC_REDACTION_ENABLED is off: court documents are not sent to the AI at all."""

    user_message = (
        "AI reading of court documents is turned off. Please enter the details by hand."
    )


# apostrophe look-alikes, including what PDF fonts and OCR turn U+2019 into
_QUOTES = {c: "'" for c in "\u2018\u2019\u201a\u2032`\u00b4\u02bc\u02b9\u00b7\uff07\u201b\ufffd"}
_QUOTES.update({c: '"' for c in "\u201c\u201d\u201e\u2033\u00ab\u00bb"})
_QUOTES.update({c: "-" for c in "\u2010\u2011\u2012\u2013\u2014\u2212"})
_QUOTES["\u00a0"] = " "


def norm_char(c: str) -> str:
    """Length-preserving normalisation (accents, curly quotes, dashes)."""
    if c < "\x80":
        return c
    if c in _QUOTES:
        return _QUOTES[c]
    d = "".join(ch for ch in unicodedata.normalize("NFKD", c) if not unicodedata.combining(ch))
    return d if len(d) == 1 else c


def norm_text(s: str) -> str:
    return "".join(norm_char(c) for c in s)


@dataclass
class Word:
    text: str
    rect: Optional[Rect]
    line: int = 0


@dataclass
class Page:
    """One page as text: ``text`` (as written) and ``norm`` (same length, normalised).

    Words on a line are joined by a space, or a TAB when the gap is wide (a new
    column / form cell); lines are joined by a newline."""

    index: int
    kind: str  # "text" (PDF text layer) | "ocr" | "plain" (no geometry, e.g. Word)
    words: List[Word]
    width: float = 0.0
    height: float = 0.0
    text: str = ""
    norm: str = ""
    starts: List[int] = field(default_factory=list)  # char offset of each word

    def word_at(self, pos: int) -> int:
        """Index of the word covering char ``pos`` (or the next one)."""
        lo, hi = 0, len(self.starts) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if self.starts[mid] <= pos:
                lo = mid
            else:
                hi = mid - 1
        if self.words and pos >= self.starts[lo] + len(self.words[lo].text) and lo + 1 < len(self.words):
            return lo + 1
        return lo

    def words_in(self, start: int, end: int) -> List[int]:
        out = []
        for i, s in enumerate(self.starts):
            e = s + len(self.words[i].text)
            if s < end and e > start:
                out.append(i)
        return out

    def rects_in(self, start: int, end: int) -> List[Rect]:
        """One rectangle per line for the words touched by a char span."""
        by_line: Dict[int, List[Rect]] = {}
        for i in self.words_in(start, end):
            w = self.words[i]
            if w.rect:
                by_line.setdefault(w.line, []).append(w.rect)
        return [
            (min(r[0] for r in rs), min(r[1] for r in rs), max(r[2] for r in rs), max(r[3] for r in rs))
            for rs in by_line.values()
        ]


def build_page(index: int, words: List[Word], kind: str, width: float = 0.0, height: float = 0.0) -> Page:
    """Order words into lines (by geometry when there is any) and build the text."""
    if words and all(w.rect for w in words):
        ordered = sorted(words, key=lambda w: ((w.rect[1] + w.rect[3]) / 2, w.rect[0]))
        lines: List[List[Word]] = []
        for w in ordered:
            cy = (w.rect[1] + w.rect[3]) / 2
            h = max(w.rect[3] - w.rect[1], 1.0)
            if lines:
                last = lines[-1]
                ly0 = min(x.rect[1] for x in last)
                ly1 = max(x.rect[3] for x in last)
                lh = max(ly1 - ly0, 1.0)
                if ly0 + 0.2 * lh <= cy <= ly1 - 0.2 * lh or abs(cy - (ly0 + ly1) / 2) < 0.35 * min(h, lh):
                    last.append(w)
                    continue
            lines.append([w])
        for ln in lines:
            ln.sort(key=lambda w: w.rect[0])
    else:
        lines = []
        cur: List[Word] = []
        last_line = None
        for w in words:
            if last_line is not None and w.line != last_line:
                lines.append(cur)
                cur = []
            cur.append(w)
            last_line = w.line
        if cur:
            lines.append(cur)

    page = Page(index=index, kind=kind, words=[], width=width, height=height)
    parts: List[str] = []
    pos = 0
    for li, ln in enumerate(lines):
        if li:
            parts.append("\n")
            pos += 1
        prev: Optional[Word] = None
        for w in ln:
            if prev is not None:
                sep = " "
                if prev.rect and w.rect:
                    gap = w.rect[0] - prev.rect[2]
                    if gap > max(14.0, 1.8 * (w.rect[3] - w.rect[1])):
                        sep = "\t"
                parts.append(sep)
                pos += 1
            w.line = li
            page.words.append(w)
            page.starts.append(pos)
            parts.append(w.text)
            pos += len(w.text)
            prev = w
    page.text = "".join(parts)
    page.norm = norm_text(page.text)
    return page


def plain_page(index: int, text: str) -> Page:
    words = []
    for li, line in enumerate(text.splitlines()):
        for tok in line.split():
            words.append(Word(tok, None, li))
    return build_page(index, words, "plain")


@dataclass
class Hit:
    """A detected personal value: a char span on one page."""

    doc: int
    page: int
    start: int
    end: int
    kind: str  # PERSON, SURNAME, FIRM, ADDRESS, ZIP, PHONE, EMAIL, DOB, CASE_NUMBER, SSN, ACCOUNT, ID, BAR_NUMBER
    layer: str  # known | context | pattern | propagated
    role: Optional[str] = None  # petitioner, respondent, other_party, child, judge, attorney, other
    known: Optional[object] = None  # KnownPerson for the known layer
    owner: Optional["Hit"] = None  # for a DOB: the child's name hit on the same row
    label: str = ""

    @property
    def length(self) -> int:
        return self.end - self.start


@dataclass
class KnownPerson:
    role: str  # parent_a | parent_b | petitioner | respondent | child | judge | attorney | other
    first: str = ""
    last: str = ""
    middle: str = ""
    other_names: List[str] = field(default_factory=list)  # preferred / nick names
    dob: Optional[date] = None
    phones: List[str] = field(default_factory=list)
    emails: List[str] = field(default_factory=list)
    addresses: List[str] = field(default_factory=list)
    full: str = ""  # used when the name is stored as one string (attorney, judge)

    def name_tokens(self) -> List[str]:
        if self.first or self.last:
            return [t for t in (self.first, self.middle, self.last) if t and t.strip()]
        return self.full.split()


@dataclass
class KnownEntities:
    """Everything we already know about the family. Lives in memory only."""

    parents: List[KnownPerson] = field(default_factory=list)
    children: List[KnownPerson] = field(default_factory=list)
    others: List[KnownPerson] = field(default_factory=list)
    addresses: List[str] = field(default_factory=list)
    phones: List[str] = field(default_factory=list)
    emails: List[str] = field(default_factory=list)
    case_numbers: List[str] = field(default_factory=list)

    def people(self) -> List[KnownPerson]:
        return [*self.parents, *self.children, *self.others]
