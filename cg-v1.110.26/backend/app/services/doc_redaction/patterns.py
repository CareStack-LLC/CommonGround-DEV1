"""Layer 2: values recognisable by their shape alone (no knowledge of the family)."""
from __future__ import annotations

import re
from collections import Counter
from typing import List, Tuple

from .lexicon import DATE, STATE_ANY
from .model import Hit, Page, norm_text

_SUFFIX_WORDS = ["Street", "St", "Avenue", "Ave", "Av", "Boulevard", "Blvd", "Road", "Rd", "Drive", "Dr",
                 "Lane", "Ln", "Court", "Ct", "Way", "Place", "Pl", "Circle", "Cir", "Terrace", "Ter",
                 "Parkway", "Pkwy", "Highway", "Hwy", "Trail", "Trl", "Square", "Sq", "Loop", "Alley",
                 "Plaza", "Row", "Pike", "Crossing"]
_SUFFIX = "(?:" + "|".join(sorted({w for s in _SUFFIX_WORDS for w in (s, s.upper())}, key=len, reverse=True)) + ")"
_NOT_STREET = (r"(?!(?:AM|PM|A\.M|P\.M|The|THE|And|AND|Of|OF|In|IN|On|ON|At|AT|To|TO|For|FOR|By|BY|Or|OR|If|IF|"
               r"Per|PER|Section|SECTION|Family|FAMILY|Superior|SUPERIOR|Juvenile|JUVENILE|Supreme|SUPREME|"
               r"District|DISTRICT|Probate|PROBATE|Days?|DAYS?|Hours?|HOURS?|Weeks?|WEEKS?|Months?|MONTHS?|"
               r"Years?|YEARS?|Minutes?|MINUTES?)\b)")
_STREET = (rf"(?<![\w/\-:$.])\d{{1,6}}(?:-\d{{1,4}})?[A-Za-z]?[ \t]+"
           rf"(?:(?:N|S|E|W|NE|NW|SE|SW|North|South|East|West|NORTH|SOUTH|EAST|WEST)\.?[ \t]+)?"
           rf"(?:{_NOT_STREET}[A-Z0-9][A-Za-z0-9'.\-]*[ \t]+){{1,4}}?{_SUFFIX}\b\.?")
_UNIT = (r"(?:[ \t]*,?[ \t]*(?:Apt|APT|Apartment|APARTMENT|Suite|SUITE|Ste|STE|Unit|UNIT|Bldg|BLDG|Floor|FLOOR|"
         r"Rm|RM|Room|ROOM|No|NO|#)\.?[ \t]*#?[ \t]*[A-Za-z0-9\-]+(?![A-Za-z]))?")
_CITY = r"(?:[A-Z][A-Za-z.'\-]*[ \t]){0,3}[A-Z][A-Za-z.'\-]*"
_STZIP = rf"(?:,[ \t]*{STATE_ANY}\b\.?(?:,?[ \t]+\d{{5}}(?:-\d{{4}})?(?!\d))?|[ \t]+{STATE_ANY}[ \t]+\d{{5}}(?:-\d{{4}})?(?!\d))"
ADDRESS_RE = re.compile(_STREET + _UNIT + rf"(?:[ \t]*,?[ \t\n]+{_CITY}{_STZIP})?")
CITY_ST_ZIP_RE = re.compile(rf"(?<![A-Za-z]){_CITY},[ \t]*{STATE_ANY}[ \t]+\d{{5}}(?:-\d{{4}})?(?!\d)")
PO_BOX_RE = re.compile(r"\bP\.?\s?O\.?\s*Box\s+\d+\b", re.I)

# (kind, regex, group, needs_digit)
PATTERNS: List[Tuple[str, "re.Pattern[str]", int]] = [
    ("SSN", re.compile(r"(?<![\d\-])\d{3}[- ]\d{2}[- ]\d{4}(?![\d\-])"), 0),
    ("SSN", re.compile(r"(?:\bSSN|\bsocial\s+security(?:\s+(?:number|no\.?))?)\s*[:#]?\s*"
                       r"((?:\d[\d\- ]{2,10}\d)|(?:[xX*]{3}-?[xX*]{2}-?\d{4}))", re.I), 1),
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+\-]+\s?@\s?[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}"), 0),
    ("PHONE", re.compile(r"(?<![\d\-/.])(?:\+?1[\s.\-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.\-])\d{3}[\s.\-]\d{4}(?![\d\-])"), 0),
    ("PHONE", re.compile(r"\b(?:TELEPHONE|PHONE|FAX|TEL|CELL|MOBILE)\b[^\n:\d]{0,14}:?[ \t]*"
                         r"(\(?\d{3}\)?[\d()\-. ]{3,12}\d)(?!\d)", re.I), 1),
    ("ADDRESS", ADDRESS_RE, 0),
    ("ADDRESS", PO_BOX_RE, 0),
    ("ZIP", re.compile(r"\bZIP(?:\s+CODE)?\s*:?\s*(\d{5}(?:-\d{4})?)(?!\d)", re.I), 1),
    ("ZIP", re.compile(r"\bCITY[^\n:]{0,24}\bZIP(?:\s+CODE)?\s*:[^\n\d]{0,40}?(\d{5}(?:-\d{4})?)(?!\d)", re.I), 1),
    # a ZIP (or ZIP+4) after a state, abbreviated or spelled out, is always part of an address
    ("ZIP", re.compile(rf"(?<![A-Za-z]){STATE_ANY}\.?,?[ \t\n]+(\d{{5}}(?:\s?-\s?\d{{4}})?)(?![\d\-])"), 1),
    ("DOB", re.compile(r"(?:\bD\.?O\.?B\b\.?|\bdate\s+of\s+birth|\bbirth\s?-?\s?date|\bbirthday|\bborn(?:\s+on)?)"
                       rf"\s*[:\-]?\s*(?:is\s+|on\s+)?({DATE})", re.I), 1),
    ("CASE_NUMBER", re.compile(r"\bCASE[ \t]*(?:NUMBER|NO\b\.?|#)[ \t]*:?[ \t]*#?[ \t]*"
                               r"((?=[A-Z0-9\-/.]*\d)(?!FL-\d{3}\b)[A-Z0-9][A-Z0-9\-/.]{2,24}[A-Z0-9])", re.I), 1),
    # other courts' wording: "Docket No.", "Cause No.", "Index No.", Hawaii "FC-D No.", "File No." ...
    ("CASE_NUMBER", re.compile(r"(?<![A-Za-z])(?:DOCKET|CAUSE|CIVIL|INDEX|MATTER|FILE|ACTION|FC-?[A-Z]{1,3}|D\.?R\.?)"
                               r"[ \t]*(?:NUMBER|NO\b\.?|#)[ \t]*:?[ \t]*#?[ \t]*"
                               r"((?=[A-Z0-9\-/.]*\d)(?!FL-\d{3}\b)[A-Z0-9][A-Z0-9\-/.]{2,24}[A-Z0-9])", re.I), 1),
    # digit-led court formats such as 1FDV-24-0000317
    ("CASE_NUMBER", re.compile(r"(?<![A-Za-z0-9\-])\d{1,2}[A-Z]{2,6}-\d{2,4}-\d{4,8}(?![A-Za-z0-9])"), 0),
    ("CASE_NUMBER", re.compile(r"(?<![A-Za-z0-9\-])\d{2}[A-Z]{2,6}\d{4,8}(?![A-Za-z0-9])"), 0),
    ("CASE_NUMBER", re.compile(r"(?<![A-Za-z0-9\-])[A-Z]{1,4}-?\d{2}-\d{4,8}(?![A-Za-z0-9])"), 0),
    ("CASE_NUMBER", re.compile(r"(?<![A-Za-z0-9\-])[A-Z]{2,3}\d{6,8}(?![A-Za-z0-9])"), 0),
    ("BAR_NUMBER", re.compile(r"(?:\bSTATE\s+BAR\s+(?:NUMBER|NO\b\.?|#)|\bSBN\b|\bBAR\s+(?:NUMBER|NO\b\.?|#))"
                              r"\s*:?\s*#?\s*(\d{4,8})(?!\d)", re.I), 1),
    ("ID", re.compile(r"(?:\bdriver'?s?\s+licen[sc]e|\bD\.?L\.?|\bstate\s+I\.?D\.?|\bI\.?D\.?|\bpassport|\blicen[sc]e)"
                      r"\s*(?:number|no\b\.?|#)?\s*[:#]?\s*((?=[A-Z0-9\-]*\d)[A-Z0-9][A-Z0-9\-]{4,14})(?![A-Za-z0-9])", re.I), 1),
    ("ID", re.compile(r"(?<![A-Za-z0-9\-])[A-Z]\d{7}(?![A-Za-z0-9])"), 0),
    ("ACCOUNT", re.compile(r"(?:\baccount|\bacct|\brouting|\bcard|\bpolicy|\bmember(?:ship)?)\s*(?:number|no\b\.?|#)\s*[:#]?\s*"
                           r"((?=[A-Z0-9\-*]*\d)[A-Z0-9*][A-Z0-9\-* ]{3,22}[A-Z0-9])", re.I), 1),
    ("ACCOUNT", re.compile(r"(?<![\d\-])\d{4}[ \-]\d{4}[ \-]\d{4}[ \-]\d{1,7}(?![\d\-])"), 0),
    ("ACCOUNT", re.compile(r"(?<![\d\-/.])\d{9,19}(?![\d\-/.])"), 0),
]

# Long numbers written in groups (cards, accounts). OCR may split or mis-space
# a group ("4417-8820-1 193-5506"), so this is checked by counting digits.
_GROUPED = re.compile(r"(?<![\d\-/.$])\d{1,6}(?:[ ]?[\-.][ ]?\d{1,6}|[ ]\d{1,6}){2,7}(?![\d\-/])")


def _grouped_numbers(text: str):
    for m in _GROUPED.finditer(text):
        groups = re.findall(r"\d+", m.group(0))
        digits = sum(len(g) for g in groups)
        if 12 <= digits <= 19 and sum(len(g) >= 3 for g in groups) >= 3 and re.search(r"[\-.]", m.group(0)):
            yield m.start(), m.end()


def _matches(text: str):
    """(kind, start, end) for every pattern match in normalised text."""
    for kind, rx, grp in PATTERNS:
        for m in rx.finditer(text):
            yield kind, m.start(grp), m.end(grp)
    for s, e in _grouped_numbers(text):
        yield "ACCOUNT", s, e


def pattern_hits(page: Page, doc: int = 0) -> List[Hit]:
    hits = []
    for kind, s, e in _matches(page.norm):
        while e > s and page.norm[e - 1] in " \t\n.,;":
            e -= 1
        if e > s:
            hits.append(Hit(doc, page.index, s, e, kind, "pattern"))
    return hits


def scan_patterns(text: str) -> Counter:
    """Counts by type of pattern matches in ``text`` (used by the outbound check)."""
    found: Counter = Counter()
    for kind, _s, _e in _matches(norm_text(text)):
        found[kind] += 1
    return found
