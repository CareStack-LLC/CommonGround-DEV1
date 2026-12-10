"""Stable, typed, role-preserving labels and the in-memory label map.

The map (label -> real value) exists only inside one extraction call. It is
never logged, stored or sent anywhere; ``repr`` shows counts only.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from .known import KnownMatchers, Matcher, clean_name_tokens, person_matchers, phone_digits
from .lexicon import parse_date
from .model import Hit, KnownEntities, KnownPerson, norm_text

LABEL_RE = re.compile(
    r"\[(?:PETITIONER|RESPONDENT|PARENT_[AB]|OTHER_PARTY|CASE_NUMBER"
    r"|(?:CHILD|OTHER_PERSON|JUDGE|ATTORNEY|SURNAME|FIRM|ADDRESS|ZIP|PHONE|EMAIL|DOB_CHILD|DOB|CASE_NUMBER|SSN"
    r"|ACCOUNT|ID|BAR_NUMBER)_\d{1,3})\]"
)
_NUMBERED = {"FIRM": "FIRM", "ADDRESS": "ADDRESS", "ZIP": "ZIP", "PHONE": "PHONE", "EMAIL": "EMAIL",
             "SSN": "SSN", "ACCOUNT": "ACCOUNT", "ID": "ID", "BAR_NUMBER": "BAR_NUMBER", "SURNAME": "SURNAME"}
_ROLE_ORDER = {"petitioner": 1, "respondent": 1, "other_party": 1, "child": 2, "judge": 3, "attorney": 4,
               "other": 5, "caption": 6}


@dataclass
class Entry:
    label: str
    kind: str
    role: Optional[str] = None
    surfaces: List[str] = field(default_factory=list)
    tokens: List[str] = field(default_factory=list)
    iso: Optional[str] = None
    known: Optional[KnownPerson] = None
    fixed_value: Optional[str] = None

    @property
    def value(self) -> Optional[str]:
        if self.fixed_value:
            return self.fixed_value
        if not self.surfaces:
            if self.known is not None and self.kind == "PERSON":
                return " ".join(t for t in self.known.name_tokens() if t) or None
            return None
        if self.kind != "PERSON":
            return self.surfaces[0]
        best, best_score = self.surfaces[0], (-1, 0)
        for s in self.surfaces:
            score = (min(len(clean_name_tokens([s])), 5), 0 if "," in s else 1)
            if score > best_score:
                best, best_score = s, score
        return best

    def __repr__(self) -> str:  # never show values
        return f"<Entry {self.label}>"


def _person_tokens(surface: str) -> List[str]:
    s = norm_text(surface).strip()
    if "," in s:
        head, _, tail = s.partition(",")
        tail_toks = clean_name_tokens([tail])
        if tail_toks and len(head.split()) <= 2:  # "DOE, JANE Q" -> Jane Q Doe
            return tail_toks + clean_name_tokens([head])
    return clean_name_tokens([s])


class LabelMap:
    def __init__(self, known: Optional[KnownEntities] = None, matchers: Optional[KnownMatchers] = None):
        self.known = known or KnownEntities()
        self.matchers = matchers or KnownMatchers(self.known)
        self.entries: Dict[str, Entry] = {}
        self._by_key: Dict[Tuple[str, object], Entry] = {}
        self._n: Counter = Counter()
        self._role_hint: Dict[int, str] = {}
        self._n["CHILD"] = len(self.known.children)

    def __repr__(self) -> str:
        return f"<LabelMap {dict(self.counts())}>"

    def counts(self) -> Counter:
        return Counter(e.kind for e in self.entries.values() if e.surfaces)

    def get(self, label: str) -> Optional[Entry]:
        e = self.entries.get(label.strip("[]"))
        return e if e and e.value else None

    def hint_role(self, person: KnownPerson, role: str) -> None:
        """A known parent was seen next to PETITIONER: / RESPONDENT: in the document."""
        if role in ("petitioner", "respondent") and person.role in ("parent_a", "parent_b"):
            if role not in self._role_hint.values():
                self._role_hint.setdefault(id(person), role)

    # -- label creation -----------------------------------------------------
    def _new(self, label: str, kind: str, key, **kw) -> Entry:
        e = Entry(label=label, kind=kind, **kw)
        self.entries[label] = e
        self._by_key[(kind, key)] = e
        return e

    def _numbered(self, prefix: str) -> str:
        self._n[prefix] += 1
        return f"{prefix}_{self._n[prefix]}"

    def _person_label(self, role: Optional[str]) -> str:
        if role == "petitioner" and "PETITIONER" not in self.entries:
            return "PETITIONER"
        if role == "respondent" and "RESPONDENT" not in self.entries:
            return "RESPONDENT"
        if role == "other_party" and "OTHER_PARTY" not in self.entries:
            return "OTHER_PARTY"
        if role == "child":
            return self._numbered("CHILD")
        if role == "judge":
            return self._numbered("JUDGE")
        if role in ("attorney", "caption"):
            return self._numbered("ATTORNEY")
        return self._numbered("OTHER_PERSON")

    def _known_entry(self, p: KnownPerson) -> Entry:
        e = self._by_key.get(("PERSON", id(p)))
        if e:
            return e
        k = self.known
        if any(p is c for c in k.children):
            label = f"CHILD_{[i for i, c in enumerate(k.children) if c is p][0] + 1}"
        elif any(p is x for x in k.parents):
            role = self._role_hint.get(id(p)) or (p.role if p.role in ("petitioner", "respondent") else None)
            label = role.upper() if role and role.upper() not in self.entries else ""
            if not label:
                idx = [i for i, x in enumerate(k.parents) if x is p][0]
                label = "PARENT_A" if idx == 0 else "PARENT_B" if idx == 1 else self._numbered("OTHER_PERSON")
                if label in self.entries:
                    label = self._numbered("OTHER_PERSON")
        else:
            label = self._person_label(p.role)
        return self._new(label, "PERSON", id(p), role=p.role, known=p,
                         tokens=clean_name_tokens(p.name_tokens()))

    def _unknown_person(self, surface: str, role: Optional[str]) -> Entry:
        known = self.matchers.person_for(surface)
        if known is not None:
            return self._known_entry(known)
        toks = [t.lower() for t in _person_tokens(surface)]
        real = [t for t in toks if len(t) > 1] or toks
        for e in self.entries.values():
            if e.kind != "PERSON" or e.known is not None or not e.tokens:
                continue
            et = [t for t in e.tokens if len(t) > 1] or e.tokens
            if not real:
                continue
            if len(real) == 1 and len(et) == 1:
                same = real == et
            elif len(real) == 1:
                same = real[0] in (et[0], et[-1])
            elif len(et) == 1:
                same = et[0] in (real[0], real[-1])
            else:
                same = real[0] == et[0] and real[-1] == et[-1]
            if same:
                if len(toks) > len(e.tokens):
                    e.tokens = toks
                return e
        return self._new(self._person_label(role), "PERSON", ("u", tuple(toks), len(self.entries)),
                         role=role, tokens=toks)

    # -- assignment ---------------------------------------------------------
    def assign(self, hit: Hit, surface: str) -> str:
        """Give ``hit`` its label (same real value -> same label) and remember the value."""
        e = self._entry_for(hit, surface)
        if hit.layer != "fuzzy" and surface not in e.surfaces:
            e.surfaces.append(surface)
        hit.label = e.label
        return e.label

    def _entry_for(self, hit: Hit, surface: str) -> Entry:
        if hit.label and hit.label in self.entries:
            return self.entries[hit.label]
        kind = hit.kind
        p = hit.known if isinstance(hit.known, KnownPerson) else None
        if kind == "PERSON":
            return self._known_entry(p) if p else self._unknown_person(surface, hit.role)
        if kind == "SURNAME":
            name = clean_name_tokens(p.name_tokens())[-1] if p else surface
            key = norm_text(name).lower()
            e = self._by_key.get(("SURNAME", key))
            if not e:
                e = self._new(self._numbered("SURNAME"), "SURNAME", key)
                if p and norm_text(surface).lower() != key:
                    e.fixed_value = name  # an OCR misread: put the real surname back
            return e
        if kind == "DOB":
            d = (p.dob if p and p.dob else None) or parse_date(norm_text(surface))
            key = d.isoformat() if d else re.sub(r"\W+", "", surface.lower())
            e = self._by_key.get(("DOB", key))
            if e:
                return e
            child_label = ""
            if p and any(p is c for c in self.known.children):
                child_label = self._known_entry(p).label
            elif hit.owner is not None and hit.owner.label.startswith("CHILD_"):
                child_label = hit.owner.label
            label = "DOB_" + child_label if child_label and ("DOB_" + child_label) not in self.entries \
                else self._numbered("DOB")
            return self._new(label, "DOB", key, iso=d.isoformat() if d else None)
        if kind == "CASE_NUMBER":
            key = re.sub(r"[^A-Za-z0-9]", "", surface).upper()
            e = self._by_key.get((kind, key))
            if e:
                return e
            self._n[kind] += 1
            return self._new("CASE_NUMBER" if self._n[kind] == 1 else f"CASE_NUMBER_{self._n[kind]}", kind, key)
        if kind == "PHONE":
            key = phone_digits(surface) or re.sub(r"\D", "", surface)
        elif kind == "EMAIL":
            key = re.sub(r"\s", "", surface).lower()
        else:
            key = re.sub(r"[^A-Za-z0-9]", "", norm_text(surface)).lower()
        e = self._by_key.get((kind, key))
        return e or self._new(self._numbered(_NUMBERED.get(kind, kind)), kind, key)

    # -- second pass --------------------------------------------------------
    def propagation_matchers(self) -> List[Tuple[Matcher, str]]:
        """Matchers for people found by context, so every other mention of
        them in the document set is labelled too. Returns (matcher, label)."""
        out: List[Tuple[Matcher, str]] = []
        for e in list(self.entries.values()):
            if e.kind != "PERSON" or e.known is not None or not e.tokens:
                continue
            first_alone = e.role in ("child", "petitioner", "respondent", "other_party")
            for m in person_matchers(e.tokens, role=e.role, singles=True):
                if m.variant == "single" and len(e.tokens) >= 2 and not first_alone:
                    continue
                out.append((m, "" if m.kind == "SURNAME" else e.label))
        return out

    def literal_values(self) -> List[Tuple[str, str]]:
        """(kind, surface) for every value in the map: used by the outbound check only."""
        out = []
        for e in self.entries.values():
            for s in e.surfaces:
                out.append((e.kind, s))
            if e.fixed_value:
                out.append((e.kind, e.fixed_value))
        return out


def role_rank(hit: Hit) -> int:
    if hit.kind == "PERSON":
        if hit.layer == "known":
            return 0
        return _ROLE_ORDER.get(hit.role or "other", 5)
    return 10 if hit.owner is None else 11
