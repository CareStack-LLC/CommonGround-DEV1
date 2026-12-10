"""Layer 1: values we already know about the family, in every common written form."""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from datetime import date
from typing import Iterable, List, Optional

from .lexicon import AMBIGUOUS_NAMES, COMMON_WORDS, MONTH_NAMES, STATE_NAMES, edit_distance_le1
from .model import Hit, KnownEntities, KnownPerson, Page, norm_text

_B = r"(?<![A-Za-z0-9])"
_E = r"(?![A-Za-z0-9])"
_TITLES = {"dr", "mr", "mrs", "ms", "miss", "hon", "honorable", "judge", "esq", "atty", "attorney",
           "commissioner", "md", "phd", "jr", "sr", "ii", "iii", "iv"}
_STREET_EQUIV = [
    ("street", "st"), ("avenue", "ave", "av"), ("boulevard", "blvd"), ("road", "rd"), ("drive", "dr"),
    ("lane", "ln"), ("court", "ct"), ("place", "pl"), ("circle", "cir"), ("terrace", "ter"),
    ("parkway", "pkwy"), ("highway", "hwy"), ("apartment", "apt", "unit"), ("suite", "ste"),
    ("north", "n"), ("south", "s"), ("east", "e"), ("west", "w"),
]
_EQUIV = {w: grp for grp in _STREET_EQUIV for w in grp}


@dataclass
class Matcher:
    regex: "re.Pattern[str]"
    kind: str
    variant: str = ""
    person: Optional[KnownPerson] = None
    role: Optional[str] = None


def _tok(t: str) -> str:
    out = []
    for ch in norm_text(t.strip()):
        if ch in "'-":
            out.append(r"['\- ]?")
        elif ch == ".":
            out.append(r"\.?")
        elif ch.isspace():
            out.append(r"\s+")
        else:
            out.append(re.escape(ch))
    return "".join(out)


def _single(t: str) -> str:
    """A name used on its own. Everyday words and very short names only match
    when capitalised, so "may" / "will" in a sentence are left alone."""
    bare = norm_text(t.strip())
    if len(bare) < 2:
        return ""
    if len(bare) <= 2 or bare.lower() in AMBIGUOUS_NAMES or bare.upper() in COMMON_WORDS:
        forms = {bare[:1].upper() + bare[1:].lower(), bare.upper(), bare}
        forms.discard(bare.lower())
        return _B + "(?-i:" + "|".join(sorted(re.escape(f) for f in forms)) + ")" + _E
    return _B + _tok(bare) + _E


_MID = r"(?:\s+(?!(?:and|or|vs?|versus)\b)\"?(?-i:[A-Z])[A-Za-z'\-]*\.?\"?){0,2}?"


def clean_name_tokens(tokens: Iterable[str]) -> List[str]:
    out = []
    for t in tokens:
        for piece in t.replace(",", " ").split():
            bare = piece.strip(".,;:()\"")
            if bare and bare.lower() not in _TITLES:
                out.append(bare)
    return out


def person_matchers(tokens: List[str], *, person: Optional[KnownPerson] = None, kind: str = "PERSON",
                    role: Optional[str] = None, extra: Iterable[str] = (), singles: bool = True,
                    surname_kind: str = "SURNAME") -> List[Matcher]:
    """Regexes for one person's name: First [Middle] Last, "Last, First",
    "F. Last", and (optionally) the first or last name alone."""
    toks = clean_name_tokens(tokens)
    out: List[Matcher] = []
    flags = re.I

    def add(rx: str, variant: str, k: str = kind):
        if rx:
            out.append(Matcher(re.compile(rx, flags), k, variant, person, role))

    first, last = (toks[0], toks[-1]) if len(toks) >= 2 else ("", "")
    if first and last and len(last) >= 2:
        if len(first) >= 2:
            add(_B + _tok(first) + _MID + r"\s+" + _tok(last) + r"(?:,?\s+(?:Jr|Sr|II|III|IV)\b\.?)?" + _E, "full")
            # "Doe, Jane" may wrap a line; without the comma both names must be on one line
            add(_B + _tok(last) + r"(?:\s*,\s*|[ \t]+)" + _tok(first) + r"(?:[ \t]+(?-i:[A-Z])\.?(?![A-Za-z]))?" + _E,
                "reverse")
        add(_B + "(?-i:" + re.escape(first[0].upper()) + r")\.?\s+" + _tok(last) + _E, "initial")
    if singles:
        if len(toks) == 1:
            add(_single(toks[0]), "single")
        else:
            add(_single(first), "single")
            add(_single(last), "surname", surname_kind)
            for mid in toks[1:-1]:  # middle names and nicknames written inside the name
                if len(mid) >= 3:
                    add(_single(mid), "single")
        # each half of a hyphenated / apostrophised name on its own (Delacroix-Nwosu -> Nwosu)
        for i, t in enumerate(toks):
            parts = [x for x in re.split(r"[-' ]", norm_text(t)) if x]
            if len(parts) > 1:
                for part in parts:
                    if len(part) >= 3:
                        is_last = len(toks) > 1 and i == len(toks) - 1
                        add(_single(part), "surname" if is_last else "single", surname_kind if is_last else kind)
    for name in extra:
        for piece in clean_name_tokens([name]):
            add(_single(piece), "single")
    return out


def date_regex(d: date) -> str:
    m, dd, y = d.month, d.day, d.year
    yy = f"{y % 100:02d}"
    sep = r"\s?[/\-.]\s?"
    mon = MONTH_NAMES[m - 1]
    mon_rx = f"(?:{mon}|{mon[:3]}{'|sept' if m == 9 else ''})"
    ordn = r"(?:st|nd|rd|th)?"
    return "|".join([
        rf"(?<!\d)0?{m}{sep}0?{dd}{sep}(?:{y}|{yy})(?!\d)",
        rf"(?<!\d){y}{sep}0?{m}{sep}0?{dd}(?!\d)",
        rf"(?<!\d){m:02d}{dd:02d}{y}(?!\d)",
        rf"{_B}{mon_rx}\.?\s+0?{dd}{ordn}\s*,?\s*{y}(?!\d)",
        rf"(?<!\d)0?{dd}{ordn}\s+(?:day\s+of\s+)?{mon_rx}\.?\s*,?\s*{y}(?!\d)",
    ])


def phone_digits(s: str) -> str:
    d = re.sub(r"\D", "", s or "")
    return d[-10:] if len(d) >= 10 else ""


def phone_regex(digits10: str) -> str:
    a, b, c = digits10[:3], digits10[3:6], digits10[6:]
    return rf"(?<!\d)(?:\+?1[\s.\-]?)?\(?{a}\)?[\s.\-]*{b}[\s.\-]*{c}(?!\d)"


_UNIT_WORDS = {"apartment", "apt", "unit", "suite", "ste", "no", "number", "bldg", "building"}
_STATE_EQUIV = {}
for _abbr, _name in STATE_NAMES.items():
    _alts = [_abbr, r"\s+".join(_name.split())]
    _STATE_EQUIV[_abbr.lower()] = _alts
_STATE_BY_NAME = {name.lower(): abbr for abbr, name in STATE_NAMES.items()}


def _address_tokens(addr: str) -> List[str]:
    text = norm_text(addr)
    for name, abbr in _STATE_BY_NAME.items():  # "California" and "CA" are the same token
        text = re.sub(rf"(?<![A-Za-z]){name}(?![A-Za-z])", abbr, text, flags=re.I)
    return re.findall(r"[A-Za-z0-9]+", text)


def _address_rx(toks: List[str]) -> str:
    parts = []
    sep = r"[\s,.#\-]*"
    for i, t in enumerate(toks):
        low = t.lower()
        if low in _UNIT_WORDS:  # Apt 3B / Apartment 3B / Unit 3B / #3B / 3B
            parts.append("(?:(?:" + "|".join(sorted(_UNIT_WORDS)) + r")\b" + sep + ")?")
            continue
        grp = _EQUIV.get(low)
        if grp:
            parts.append("(?:" + "|".join(grp) + ")" + sep)
        elif i > 0 and low in _STATE_EQUIV:
            parts.append("(?:" + "|".join(_STATE_EQUIV[low]) + ")" + sep)
        else:
            parts.append(re.escape(t) + sep)
    body = "".join(parts)
    while body.endswith(sep):
        body = body[: -len(sep)]
    return _B + body + _E


def address_regexes(addr: str) -> List[tuple]:
    """(kind, regex) for a known address: the whole address, the street line on
    its own, and the pieces that identify it by themselves (ZIP, house number,
    street name). Abbreviations and spelled-out words match each other."""
    toks = _address_tokens(addr)
    if len("".join(toks)) < 6 or len(toks) < 2:
        return []
    if not any(ch.isdigit() for ch in addr):
        # a place name with no street number ("Lincoln Elementary"): skip ones made
        # only of everyday words ("at school", "police station"), which are not personal
        if len("".join(toks)) < 8 or all(t.upper() in COMMON_WORDS for t in toks):
            return []
        return [("ADDRESS", _address_rx(toks))]
    out = [("ADDRESS", _address_rx(toks))]
    segments = [seg for seg in norm_text(addr).split(",") if seg.strip()]
    street = _address_tokens(segments[0]) if segments else []
    if len(segments) > 1 and len(street) >= 2 and any(ch.isdigit() for ch in segments[0]):
        out.append(("ADDRESS", _address_rx(street)))
        unit = _address_tokens(segments[1])
        if unit and (unit[0].lower() in _UNIT_WORDS or any(ch.isdigit() for ch in segments[1])) and len(segments) > 2:
            out.append(("ADDRESS", _address_rx(street + unit)))
    if street and street[0].isdigit():
        if len(street[0]) >= 4:
            out.append(("ADDRESS", r"(?<![\d\-/.$:])" + street[0] + r"(?![\d\-/:]|\.\d)"))
        for t in street[1:]:
            low = t.lower()
            if len(t) >= 5 and low not in _EQUIV and low not in _UNIT_WORDS and t.upper() not in COMMON_WORDS \
                    and not t.isdigit():
                out.append(("ADDRESS", _single(t)))
    m = re.search(r"(?<!\d)(\d{5})(?:-(\d{4}))?\s*$", norm_text(addr))
    if m:
        out.append(("ZIP", r"(?<![\d\-])" + m.group(1) + r"(?:\s?-\s?\d{4})?(?![\d])"))
    return [(k, rx) for k, rx in out if rx]


def address_regex(addr: str) -> str:
    rx = address_regexes(addr)
    return rx[0][1] if rx else ""


class KnownMatchers:
    """Compiled matchers for everything in a KnownEntities."""

    def __init__(self, known: Optional[KnownEntities]):
        self.known = known or KnownEntities()
        self.matchers: List[Matcher] = []
        self._fuzzy: List[tuple] = []  # (token_lower, kind, person)
        k = self.known
        for p in k.people():
            toks = p.name_tokens()
            ms = person_matchers(toks, person=p, role=p.role, extra=p.other_names)
            self.matchers.extend(ms)
            clean = clean_name_tokens(toks)
            for i, t in enumerate(clean):
                if len(t) >= 4 and t.upper() not in COMMON_WORDS and (i == 0 or i == len(clean) - 1):
                    self._fuzzy.append((t.lower(), "SURNAME" if (i and len(clean) > 1) else "PERSON", p))
            if p.dob:
                self.matchers.append(Matcher(re.compile(date_regex(p.dob), re.I), "DOB", "dob", p, p.role))
            for ph in p.phones:
                self._phone(ph)
            for em in p.emails:
                self._email(em)
            for ad in p.addresses:
                self._address(ad)
        for ph in k.phones:
            self._phone(ph)
        for em in k.emails:
            self._email(em)
        for ad in k.addresses:
            self._address(ad)
        for cn in k.case_numbers:
            body = re.sub(r"[^A-Za-z0-9]", "", cn or "")
            if len(body) >= 4:
                rx = _B + r"[\s\-./]?".join(re.escape(c) for c in body) + _E
                self.matchers.append(Matcher(re.compile(rx, re.I), "CASE_NUMBER", "case"))

    def _phone(self, ph: str):
        d = phone_digits(ph)
        if d:
            self.matchers.append(Matcher(re.compile(phone_regex(d)), "PHONE", "phone"))

    def _email(self, em: str):
        em = (em or "").strip()
        if "@" in em:
            rx = _B + re.escape(em).replace("@", r"\s?@\s?") + _E
            self.matchers.append(Matcher(re.compile(rx, re.I), "EMAIL", "email"))

    def _address(self, ad: str):
        for kind, rx in address_regexes(ad or ""):
            self.matchers.append(Matcher(re.compile(rx, re.I), kind, "address"))

    def find(self, page: Page, doc: int = 0) -> List[Hit]:
        hits = []
        for m in self.matchers:
            for mt in m.regex.finditer(page.norm):
                if mt.end() > mt.start():
                    hits.append(Hit(doc, page.index, mt.start(), mt.end(), m.kind, "known",
                                    role=m.role, known=m.person))
        if page.kind == "ocr":
            hits.extend(self.fuzzy(page, doc))
        return hits

    def fuzzy(self, page: Page, doc: int = 0) -> List[Hit]:
        """OCR misreads: a word one edit away from a known name (and not an
        everyday word) is treated as that name."""
        hits = []
        if not self._fuzzy:
            return hits
        for i, w in enumerate(page.words):
            core = re.sub(r"[^A-Za-z0-9]", "", norm_text(w.text))
            if len(core) < 4 or core.upper() in COMMON_WORDS:
                continue
            low = core.lower()
            for tok, kind, person in self._fuzzy:
                if low != tok and edit_distance_le1(low, tok):
                    s = page.starts[i]
                    hits.append(Hit(doc, page.index, s, s + len(w.text), kind, "fuzzy",
                                    role=person.role, known=person))
                    break
        return hits

    def scan(self, text: str) -> Counter:
        """Counts by type of known values still present in ``text``."""
        found: Counter = Counter()
        t = norm_text(text)
        for m in self.matchers:
            n = sum(1 for _ in m.regex.finditer(t))
            if n:
                found[m.kind] += n
        return found

    def person_for(self, text: str) -> Optional[KnownPerson]:
        """The known person whose full name appears in ``text`` (if any)."""
        t = norm_text(text)
        for m in self.matchers:
            if m.kind == "PERSON" and m.variant in ("full", "reverse") and m.regex.search(t):
                return m.person
        return None
