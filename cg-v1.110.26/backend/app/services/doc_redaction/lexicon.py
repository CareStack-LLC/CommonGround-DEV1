"""Word lists, name-shape parsing and date helpers shared by the detection layers."""
from __future__ import annotations

import re
from datetime import date
from typing import List, Optional, Tuple

MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august",
               "september", "october", "november", "december"]
MONTHS = (r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|"
          r"Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)")
# A written date: 3/3/2018, 03-03-18, 2018-03-03, March 3, 2018, 3rd day of March, 2018
DATE = (rf"(?:\d{{1,2}}\s?[/\-.]\s?\d{{1,2}}\s?[/\-.]\s?(?:\d{{4}}|\d{{2}})(?!\d)"
        rf"|\d{{4}}\s?[/\-.]\s?\d{{1,2}}\s?[/\-.]\s?\d{{1,2}}(?!\d)"
        rf"|{MONTHS}\.?\s+\d{{1,2}}(?:st|nd|rd|th)?\s*,?\s*\d{{4}}"
        rf"|\d{{1,2}}(?:st|nd|rd|th)?\s+(?:day\s+of\s+)?{MONTHS}\.?\s*,?\s*\d{{4}})")
DATE_RE = re.compile(DATE, re.I)

US_STATES = ("AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|"
             "NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY")
STATE_NAMES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia",
    "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
    "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts",
    "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana",
    "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico",
    "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
    "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota",
    "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
    "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
}
# a state as written: CA, California, CALIFORNIA
STATE_ANY = ("(?:" + US_STATES + "|"
             + "|".join(sorted((n.replace(" ", "[ ]") for name in STATE_NAMES.values()
                                for n in (name, name.upper())), key=len, reverse=True)) + ")")


# Words that are never (part of) a person's name when they follow a form label
# or a title, and that must not be fuzzy-matched to a name on OCR pages.
_COMMON = """
a an the and or of to in on at by for from with without within into per as is are was were be been
being has have had do does did will would shall should may might must can could not no nor none yes
if then than that this these those there here it its his her their our your my we you he she they
them him who whom whose which what when where why how all any both each either neither every some
such same other another more most less least many much few several one two three four five six
seven eight nine ten first second third fourth fifth last next odd even alternate alternating
petitioner respondent plaintiff defendant claimant party parties parent parents mother father
child children minor minors court courts superior supreme district family juvenile probate
california county state city judge judicial officer commissioner referee clerk deputy attorney
attorneys counsel pro per tem se self represented name names address street mailing zip code
telephone phone fax email e-mail branch number case date dates time times day days week weeks
weekend weekends weekday weekdays month months year years hour hours a.m p.m am pm noon midnight
monday tuesday wednesday thursday friday saturday sunday january february march april june july
august september october november december jan feb mar apr jun jul aug sep sept oct nov dec
order orders ordered request requests requested custody visitation parenting plan schedule
schedules legal physical joint sole primary supervised unsupervised reasonable exchange exchanges
pickup pick drop dropoff transportation school holiday holidays vacation summer winter spring
fall break christmas thanksgiving easter halloween birthday birthdays new eve mothers fathers
memorial labor independence veterans presidents see attached
attachment page pages form forms item items section sections paragraph exhibit applicable n/a na
unknown tbd none signature signed type print declaration under penalty perjury true correct
hearing dept department room division filed filing marriage matter parentage dissolution
support amount payment payments pay paid shall each neither stipulation judgment findings
after before during until between through beginning ending start end starting begins ends
supervisor therapist counselor provider monitor mediator evaluator professional nonprofessional
person persons people agency services service center program class classes care daycare
doctor medical dental health insurance education religious religion travel passport out
home house residence location place police station church park library office building
also only other others further additional following above below herein hereby thereof
approved denied granted adopted mandatory optional rev council use notice rights reserved
mr mrs ms miss dr hon honorable esq jr sr ii iii iv
mondays tuesdays wednesdays thursdays fridays saturdays sundays overnight overnights visit visits
abduction prevention abuse protective restraining violence domestic substance alcohol drug drugs
testing test counseling therapy treatment mediation evaluation investigation report reports
support passports communication communications calls call video virtual electronic contact
make decision decisions making rights responsibilities access records information notify
right refusal relocation move moving transfer transfers return returns returning exchange
""".split()
COMMON_WORDS = frozenset(w.upper() for w in _COMMON)

# First names that are also everyday words: matched only when capitalised.
AMBIGUOUS_NAMES = frozenset("""
may will mark grace hope faith joy april june august summer autumn rose bill sue pat art rich
grant dawn eve frank guy chase hunter page penny rob bob don dean drew earl gene jack jay kay
lane lee long love young white black brown green gray king prince price rich rush sage sky star
sunny wade ward west wood miles major max miles olive ivy iris lily holly ruby pearl amber
christian angel jesus destiny harmony honor justice trinity chance cash colt reed read
law best bell hill field brooks rivers stone woods park parks day banks page church
bishop pope church cook baker carter fisher hunter mason miller porter potter taylor walker
""".split())

# one name word: Doe, McDonald, O'Rourke, Delacroix-O'Rourke, DOE, O'ROURKE, or an initial
_P = r"(?:[A-Z]'[A-Z][a-z]+|[A-Z][a-z]*(?:[A-Z][a-z]+)+|[A-Z][a-z]+)"
_C = r"(?:[A-Z]'[A-Z]+|[A-Z]{2,})"
_TOK = rf"(?:{_P}(?:[-'](?!s\b)(?:{_P}|[a-z]+))*|{_C}(?:[-']{_C})*|[A-Z]\.?(?![A-Za-z']))"
# words separated by one space; a quoted nickname may sit inside: Bartholomew "Bart" O'Rourke
NAME = rf"{_TOK}(?:,?[ ]{_TOK}|[ ]\"{_TOK}\"){{0,5}}"
NAME_RE = re.compile(NAME)
_TOKEN_RE = re.compile(_TOK)
_SUFFIXES = {"JR", "SR", "II", "III", "IV"}


def is_common(word: str) -> bool:
    return word.strip(".,;:()'\"").upper() in COMMON_WORDS


# Form vocabulary and function words: a name never continues through these.
_STRICT = """
a an the and or of to in on at by for from with is are was were be has have had will shall
should may must can not no nor if that this who whom which when where petitioner respondent
plaintiff defendant claimant party parties parent other mother father child children minor court
superior county state judge judicial officer attorney attorneys name address street mailing city
zip code telephone phone fax email e-mail branch number case date time dept department hearing
pro per tem self represented none n/a na unknown tbd see attached same above signature type print
birthdate birth dob age born custody visitation order ordered esq md phd psyd lcsw lmft mft jd sbn
""".split()
STRICT_STOP = frozenset(w.upper() for w in _STRICT)


def parse_name(text: str, start: int, end: Optional[int] = None, *, min_tokens: int = 1,
               max_tokens: int = 5) -> Optional[Tuple[int, int, List[str]]]:
    """A person-name-shaped run of capitalised words beginning at ``start``
    (single spaces only: never across a TAB or a newline).

    The first word must not be an everyday / form word; later words stop at
    form vocabulary. Returns (start, end, tokens) or None."""
    end = len(text) if end is None else end
    m = NAME_RE.match(text, start, end)
    if not m:
        return None
    tokens: List[str] = []
    ends: List[int] = []
    for t in _TOKEN_RE.finditer(text, m.start(), m.end()):
        bare = t.group(0).rstrip(".")
        up = bare.upper()
        if up in _SUFFIXES and tokens:
            tokens.append(bare)
            ends.append(t.end())
            break
        if not tokens:
            if len(bare) > 1 and up in COMMON_WORDS and bare.lower() not in AMBIGUOUS_NAMES:
                return None
        elif len(bare) > 1 and up in STRICT_STOP:
            break
        if len(tokens) >= max_tokens:
            break
        tokens.append(bare)
        ends.append(t.end())
    # "Respondent LJ Both jointly": everyday words do not end a name
    while len(tokens) > 1 and tokens[-1].upper() in COMMON_WORDS and tokens[-1].lower() not in AMBIGUOUS_NAMES \
            and tokens[-1].upper() not in _SUFFIXES:
        tokens.pop()
        ends.pop()
    real = [t for t in tokens if len(t) > 1 and t.upper() not in _SUFFIXES]
    if not real or len(real) < min(min_tokens, 2) or len(tokens) < min_tokens:
        return None
    if len(real) == 1 and (real[0].lower() in AMBIGUOUS_NAMES or real[0].upper() in COMMON_WORDS):
        return None
    return m.start(), ends[-1], tokens


def parse_date(s: str) -> Optional[date]:
    """Best-effort parse of a written (US-style) date."""
    s = s.strip()
    try:
        m = re.fullmatch(r"(\d{4})\s?[/\-.]\s?(\d{1,2})\s?[/\-.]\s?(\d{1,2})", s)
        if m:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        m = re.fullmatch(r"(\d{1,2})\s?[/\-.]\s?(\d{1,2})\s?[/\-.]\s?(\d{4}|\d{2})", s)
        if m:
            y = int(m.group(3))
            if y < 100:
                y += 2000 if y <= (date.today().year % 100) else 1900
            return date(y, int(m.group(1)), int(m.group(2)))
        m = re.fullmatch(r"([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})", s)
        if m:
            return date(int(m.group(3)), _month(m.group(1)), int(m.group(2)))
        m = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?\s+(?:day\s+of\s+)?([A-Za-z]{3,9})\.?\s*,?\s*(\d{4})", s, re.I)
        if m:
            return date(int(m.group(3)), _month(m.group(2)), int(m.group(1)))
    except (ValueError, KeyError):
        return None
    return None


def _month(name: str) -> int:
    n = name.lower()[:3]
    for i, full in enumerate(MONTH_NAMES):
        if full.startswith(n):
            return i + 1
    raise KeyError(name)


def edit_distance_le1(a: str, b: str) -> bool:
    """True when a and b differ by at most one insert / delete / substitution."""
    if a == b:
        return True
    la, lb = len(a), len(b)
    if abs(la - lb) > 1:
        return False
    if la > lb:
        a, b, la, lb = b, a, lb, la
    i = 0
    while i < la and a[i] == b[i]:
        i += 1
    if la == lb:
        return a[i + 1:] == b[i + 1:]
    return a[i:] == b[i + 1:]
