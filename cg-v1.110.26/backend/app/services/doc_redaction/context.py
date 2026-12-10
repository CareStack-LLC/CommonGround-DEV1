"""Layer 3: people we do not know, found from the words around them.

Rule-based and best-effort: form labels (PETITIONER:, ATTORNEY FOR, NAME:,
CASE NUMBER: ...), titles (Hon., Dr., Judge), role words (therapist, supervisor),
minor-children tables, signature blocks and caption blocks. ``extra_detectors``
is the hook for an optional local NER (e.g. Presidio); nothing is registered by
default and nothing here calls a network service.
"""
from __future__ import annotations

import re
from typing import Callable, List, Optional, Tuple

from .lexicon import DATE, DATE_RE, is_common, parse_name
from .model import Hit, Page

# Optional local detectors: f(page, doc_index) -> list[Hit]. Must run in-process.
extra_detectors: List[Callable[[Page, int], List[Hit]]] = []

_NEXT_LABEL = re.compile(r"[A-Z][A-Za-z/.'()\- ]{2,40}:")

# (regex, kind, role, value-type). The value starts right after the match.
_FIELDS: List[Tuple["re.Pattern[str]", str, Optional[str], str]] = [
    (re.compile(r"\bPETITIONER(?:\s*/\s*PLAINTIFF)?\s*:", re.I), "PERSON", "petitioner", "name"),
    (re.compile(r"\bPLAINTIFF(?:\s*/\s*PETITIONER)?\s*:", re.I), "PERSON", "petitioner", "name"),
    (re.compile(r"\bRESPONDENT(?:\s*/\s*DEFENDANT)?\s*:", re.I), "PERSON", "respondent", "name"),
    (re.compile(r"\bDEFENDANT(?:\s*/\s*RESPONDENT)?\s*:", re.I), "PERSON", "respondent", "name"),
    (re.compile(r"\bOTHER\s+(?:PARENT|PARTY)(?:\s*/\s*(?:PARENT|PARTY))?\s*:", re.I), "PERSON", "other_party", "name"),
    (re.compile(r"\b(?:CLAIMANT|PROTECTED\s+PERSON|RESTRAINED\s+PERSON|GUARDIAN(?:\s+AD\s+LITEM)?)\s*:", re.I),
     "PERSON", "other", "name"),
    (re.compile(r"\bATTORNEY\s+FOR\s*(?:\(\s*name\s*\))?\s*:", re.I), "PERSON", "other", "name"),
    (re.compile(r"\b(?:JUDGE|JUDICIAL\s+OFFICER|COMMISSIONER|REFEREE|MAGISTRATE)\s*(?:\(\s*name\s*\))?\s*:", re.I),
     "PERSON", "judge", "name"),
    (re.compile(r"\b(?:Child'?s?\s+(?:full\s+)?name|Name\s+of\s+(?:minor\s+)?child|Minor'?s?\s+name)\s*:", re.I),
     "PERSON", "child", "name"),
    (re.compile(r"\b(?:ATTORNEY|COUNSEL|LAWYER)(?:\s+NAME)?\s*:", re.I), "PERSON", "attorney", "name"),
    (re.compile(r"\b(?:Supervisor|Therapist|Counsel[l]?or|Psychologist|Provider|Monitor|Mediator|Evaluator|"
                r"Pediatrician|Physician|Doctor|Dentist|Teacher|Caregiver|Babysitter|Nanny|Supervised\s+by|"
                r"Name\s+of\s+[A-Za-z ]{3,40}?)(?:'s)?(?:\s+name)?\s*:", re.I), "PERSON", "other", "name"),
    (re.compile(r"\bFIRM\s+NAME\s*:", re.I), "FIRM", None, "free"),
    (re.compile(r"(?<![A-Za-z])(?<!BRANCH )(?<!COURT )(?<!FIRM )(?<!FORM )(?<!FILE )(?<!PRINT )(?<!PRINTED )NAME\s*:", re.I), "PERSON", "caption", "name"),
    (re.compile(r"(?<!E-MAIL )(?<!EMAIL )(?<![A-Za-z])(?:(?:STREET|MAILING|HOME|RESIDENCE|WORK|BUSINESS)\s+)?ADDRESS"
                r"(?:\s*\([^)\n]{0,40}\))?\s*:", re.I), "ADDRESS", None, "free"),
    (re.compile(r"\bCASE\s*(?:NUMBER|NO\b\.?|#)\s*:?", re.I), "CASE_NUMBER", None, "case"),
]
_CASE_VALUE = re.compile(r"(?=[A-Za-z0-9\-/.]*\d)(?!FL-\d{3}\b)[A-Za-z0-9][A-Za-z0-9\-/.]{2,24}[A-Za-z0-9]")

_TITLE_RULES: List[Tuple["re.Pattern[str]", str]] = [
    (re.compile(r"\b(?:Hon\.|Hon\b|Honorable|HONORABLE|Judge|JUDGE|Justice|Commissioner|COMMISSIONER|Referee|Magistrate)"
                r"[ ]+(?:Pro[ ]Tem[ ]+)?"), "judge"),
    (re.compile(r"\b(?:Atty\.?|Attorney|ATTORNEY)[ ]+(?!for\b|FOR\b|or\b|OR\b)"), "attorney"),
    (re.compile(r"\b(?:Dr\.?|DR\.?|Doctor|Mr\.?|MR\.?|Mrs\.?|MRS\.?|Ms\.?|MS\.?|Miss|Mx\.?|Officer|Deputy|Detective|"
                r"Sgt\.?|Coach|Pastor|Rev\.|Reverend)[ ]+"), "other"),
]
_ROLE_WORDS = (r"(?:therapists?|counsel[l]?ors?|psychologists?|psychiatrists?|pediatricians?|physicians?|dentists?|"
               r"supervisors?|monitors?|mediators?|evaluators?|providers?|teachers?|tutors?|nann(?:y|ies)|babysitters?|"
               r"caregivers?|grandmother|grandfather|grandparents?|grandma|grandpa|aunt|uncle|cousin|stepmother|"
               r"stepfather|step-?parent|girlfriend|boyfriend|fiancee?|spouse|wife|husband|partner|sister|brother|"
               r"friend|neighbou?r|mother|father|petitioner|respondent|plaintiff|defendant|attorneys?|lawyers?|counsel|"
               r"supervised[ ]by|accompanied[ ]by|transported[ ]by|picked[ ]up[ ]by|dropped[ ]off[ ]by|care[ ]of|c/o)")
_ROLE_RE = re.compile(rf"\b{_ROLE_WORDS}(?:[ ](?:is|are|shall[ ]be|will[ ]be|named))?[,:]?[ ]\(?(?:Dr\.?[ ]|Mr\.?[ ]|Mrs\.?[ ]|Ms\.?[ ])?",
                      re.I)
_ROLE_OF = {"petitioner": "petitioner", "plaintiff": "petitioner", "respondent": "respondent",
            "defendant": "respondent", "attorney": "attorney", "attorneys": "attorney", "lawyer": "attorney",
            "lawyers": "attorney", "counsel": "attorney"}
_AFTER_ROLE = re.compile(r"[ ]?,?[ ]?\(?[\"']?(Petitioner|Respondent|Plaintiff|Defendant|PETITIONER|RESPONDENT|"
                         r"PLAINTIFF|DEFENDANT)\b")
_AFTER_CRED = re.compile(r",?[ ](Esq\b\.?|ESQ\b\.?|M\.?D\b\.?|Ph\.?D\b\.?|Psy\.?D\b\.?|LCSW\b|LMFT\b|MFT\b|J\.?D\b\.?|"
                         r"Attorney[ ]at[ ]Law|\(SBN|SBN\b|State[ ]Bar)")
_WORD_START = re.compile(r"(?<![A-Za-z'\-.])[A-Z]")
_VERSUS = re.compile(r"[ \n]+(?:v\.?|vs\.?|versus|and|&)[ \n]+", re.I)
_IN_RE = re.compile(r"\bIn[ ]re(?:[ ]the)?[ ](?:Marriage|Matter|Parentage|Custody|Guardianship|Domestic[ ]Partnership)"
                    r"[ ]of:?[ \n]+", re.I)
_CHILD_INTRO = re.compile(r"\b(?:minor[ ]child(?:ren)?|child(?:ren)?(?:[ ]of[ ]the[ ](?:parties|marriage))?)"
                          r"(?:,|:)?[ ](?:namely[ ]|are[ ]|is[ ]|named[ ]|,[ ])*", re.I)
_BORN = re.compile(rf"[ ]?[,(]?[ ]?(?:born(?:[ ]on)?|DOB|D\.O\.B\.?|date[ ]of[ ]birth|birthdate)[ :]*({DATE})", re.I)
_AGED = re.compile(r"[ ]?[,(]?[ ]?(?:age[d]?[ :]+\d{1,2}\b|\d{1,2}[ ]years[ ]old)", re.I)
_TABLE_HEAD = re.compile(r"child'?s?\s+name|name\s+of\s+child|minor\s+child(?:ren)?\b.*\bname|\bname\b.*\b(?:birth|age)\b",
                         re.I)
_TABLE_ROW = re.compile(r"[ \t]*(?:\(?[a-z0-9]{1,2}[.)][ \t]+)?")
_SIGNATURE = re.compile(r"\(\s*TYPE\s+OR\s+PRINT\s+NAME[^)\n]*\)|\(\s*PRINT(?:ED)?\s+NAME[^)\n]*\)|\bPrint(?:ed)?\s+name\s*:?", re.I)
_CAPTION_BLOCK = re.compile(r"ATTORNEY\s+OR\s+PARTY\s+WITHOUT\s+ATTORNEY[^\n]*", re.I)
_BLOCK_END = re.compile(r"TELEPHONE|PHONE|FAX|E-?MAIL|ATTORNEY\s+FOR|SUPERIOR\s+COURT|STATE\s+BAR|NAME\s*:|ADDRESS\s*:|CITY\s*:", re.I)


def _line_bounds(text: str, pos: int) -> Tuple[int, int]:
    s = text.rfind("\n", 0, pos) + 1
    e = text.find("\n", pos)
    return s, (len(text) if e < 0 else e)


def _skip_ws(text: str, pos: int, end: int) -> int:
    while pos < end and text[pos] in " \t":
        pos += 1
    return pos


def _segment_end(text: str, pos: int, line_end: int) -> int:
    """Where a form value starting at ``pos`` ends: next column, next label or end of line."""
    end = line_end
    tab = text.find("\t", pos, line_end)
    if tab >= 0:
        end = tab
    m = _NEXT_LABEL.search(text, pos + 1, end)
    while m:
        if m.start() == 0 or text[m.start() - 1] in " \t":
            end = m.start()
            break
        m = _NEXT_LABEL.search(text, m.end(), end)
    while end > pos and text[end - 1] in " \t,;":
        end -= 1
    return end


def _below(page: Page, label_start: int, label_end: int) -> Optional[Tuple[int, int]]:
    """Char range on the next line that sits under a label (value-below-label forms)."""
    text = page.norm
    _ls, le = _line_bounds(text, label_start)
    if le >= len(text):
        return None
    ns, ne = le + 1, _line_bounds(text, le + 1)[1]
    if page.kind == "plain" or not page.words:
        return (ns, ne) if ne > ns else None
    lw = page.words[page.word_at(label_start)]
    if not lw.rect:
        return (ns, ne)
    left = lw.rect[0] - 20
    right = page.width or 1e9
    # the next cell on the label's own line bounds the column on the right
    tab = text.find("\t", label_end, le)
    if tab >= 0 and tab + 1 < le:
        nw = page.words[page.word_at(tab + 1)]
        if nw.rect:
            right = nw.rect[0] - 2
    idxs = [i for i in page.words_in(ns, ne) if page.words[i].rect and left <= page.words[i].rect[0] < right]
    if not idxs:
        return None
    return page.starts[idxs[0]], page.starts[idxs[-1]] + len(page.words[idxs[-1]].text)


def _name_hit(page: Page, doc: int, pos: int, end: int, role: str, *, min_tokens: int = 1) -> Optional[Hit]:
    text = page.norm
    while pos < end and text[pos] in " \t(\"'":
        pos += 1
    got = parse_name(text, pos, end, min_tokens=min_tokens)
    if not got:
        return None
    s, e, _tokens = got
    return Hit(doc, page.index, s, e, "PERSON", "context", role=role)


def context_hits(page: Page, doc: int = 0) -> List[Hit]:
    text = page.norm
    hits: List[Hit] = []

    # --- labelled form fields -------------------------------------------------
    for rx, kind, role, vtype in _FIELDS:
        for m in rx.finditer(text):
            _ls, le = _line_bounds(text, m.start())
            regions = []
            vs = _skip_ws(text, m.end(), le)
            same_line = None
            if vs < le:
                same_line = (vs, _segment_end(text, vs, le) if vtype != "case" else le)
                regions.append(same_line)
            caps_label = m.group(0).upper() == m.group(0)
            below = _below(page, m.start(), m.end()) if (caps_label or vtype != "name") else None
            if below:
                regions.append(below)
            for rs, re_ in regions:
                if re_ <= rs:
                    continue
                if vtype == "name":
                    h = _name_hit(page, doc, rs, re_, role or "other")
                    if h and not caps_label and " " not in text[h.start:h.end] \
                            and text[h.start:h.end].upper() != text[h.start:h.end] \
                            and text[h.end:_line_bounds(text, h.end)[1]].strip(" \t.,;)"):
                        h = None  # "Respondent: Overnight visits ..." is a sentence, not a name
                    if h:
                        hits.append(h)
                        break
                    if page.kind == "ocr" and caps_label and (rs, re_) == same_line:
                        # scans: a value OCR could not shape into a name (handwriting) is still covered
                        toks = re.findall(r"[A-Za-z0-9]{2,}", text[rs:re_])
                        if toks and not all(is_common(t) for t in toks):
                            hits.append(Hit(doc, page.index, rs, re_, "PERSON", "context", role=role or "other"))
                            break
                elif vtype == "case":
                    cm = _CASE_VALUE.match(text, _skip_ws(text, rs, re_), re_)
                    if cm:
                        hits.append(Hit(doc, page.index, cm.start(), cm.end(), "CASE_NUMBER", "context"))
                        break
                else:  # free text value (firm, address line)
                    val = text[rs:re_]
                    if re.search(r"[A-Za-z0-9]{2}", val) and not _NEXT_LABEL.fullmatch(val.strip()):
                        hits.append(Hit(doc, page.index, rs, re_, kind, "context"))
                        break

    # --- old-style caption: name / firm / address lines under the heading ------
    for m in _CAPTION_BLOCK.finditer(text):
        pos = _line_bounds(text, m.start())[1] + 1
        first = True
        for _ in range(5):
            if pos >= len(text):
                break
            ls, le = pos, _line_bounds(text, pos)[1]
            seg_end = text.find("\t", ls, le)
            seg_end = le if seg_end < 0 else seg_end
            line = text[ls:seg_end]
            if not line.strip() or _BLOCK_END.search(line):
                break
            if first:
                h = _name_hit(page, doc, ls, seg_end, "attorney")
                if h:
                    hits.append(h)
                    rest = _skip_ws(text, h.end, seg_end)
                    if text[rest:seg_end].strip(" ,.;()") and not re.search(r"SBN|BAR", text[rest:seg_end], re.I):
                        hits.append(Hit(doc, page.index, rest, seg_end, "ADDRESS", "context"))
                else:
                    hits.append(Hit(doc, page.index, ls, seg_end, "ADDRESS", "context"))
                first = False
            else:
                hits.append(Hit(doc, page.index, ls, seg_end, "ADDRESS", "context"))
            pos = le + 1

    # --- signature blocks: the typed name sits above "(TYPE OR PRINT NAME)" ----
    for m in _SIGNATURE.finditer(text):
        ls, le = _line_bounds(text, m.start())
        after = _skip_ws(text, m.end(), le)
        if m.group(0)[0] != "(" and after < le:
            h = _name_hit(page, doc, after, _segment_end(text, after, le), "other")
            if h:
                hits.append(h)
                continue
        if ls == 0:
            continue
        ps, pe = _line_bounds(text, ls - 1)
        cand = (ps, pe)
        if page.kind != "plain" and page.words:
            lw = page.words[page.word_at(m.start())]
            ew = page.words[page.word_at(max(m.end() - 1, m.start()))]
            if lw.rect and ew.rect:
                idxs = [i for i in page.words_in(ps, pe) if page.words[i].rect
                        and page.words[i].rect[2] > lw.rect[0] - 60 and page.words[i].rect[0] < ew.rect[2] + 60]
                cand = (page.starts[idxs[0]], page.starts[idxs[-1]] + len(page.words[idxs[-1]].text)) if idxs else None
        if cand:
            h = _name_hit(page, doc, cand[0], cand[1], "other")
            if h:
                hits.append(h)

    # --- titles: Hon. X, Judge X, Dr. X, Mr. X ----------------------------------
    for rx, role in _TITLE_RULES:
        for m in rx.finditer(text):
            h = _name_hit(page, doc, m.end(), _line_bounds(text, m.end())[1], role)
            if h:
                hits.append(h)

    # --- role words: "therapist Maria Lopez", "supervised by Karen White" -------
    for m in _ROLE_RE.finditer(text):
        word = m.group(0).split()[0].strip(",:").lower()
        h = _name_hit(page, doc, m.end(), _line_bounds(text, m.end())[1], _ROLE_OF.get(word, "other"), min_tokens=2)
        if h:
            hits.append(h)

    # --- names followed by a role or credential: "Jane Doe, Petitioner" ---------
    seen_end = -1
    for m in _WORD_START.finditer(text):
        if m.start() < seen_end:
            continue
        got = parse_name(text, m.start(), _line_bounds(text, m.start())[1], min_tokens=2)
        if not got:
            continue
        s, e, _t = got
        if not (_AFTER_ROLE.match(text, e) or _AFTER_CRED.match(text, e) or _BORN.match(text, e)
                or _AGED.match(text, e) or _VERSUS.match(text, e)):
            continue
        seen_end = e
        am = _AFTER_ROLE.match(text, e)
        if am:
            hits.append(Hit(doc, page.index, s, e, "PERSON", "context", role=_ROLE_OF[am.group(1).lower()]))
            continue
        cm = _AFTER_CRED.match(text, e)
        if cm:
            cred = cm.group(1).lower()
            role = "attorney" if cred[:3] in ("esq", "att", "(sb", "sbn", "sta", "j.d", "jd") else "other"
            hits.append(Hit(doc, page.index, s, e, "PERSON", "context", role=role))
            continue
        bm = _BORN.match(text, e)
        if bm:
            child = Hit(doc, page.index, s, e, "PERSON", "context", role="child")
            hits.append(child)
            hits.append(Hit(doc, page.index, bm.start(1), bm.end(1), "DOB", "context", owner=child))
            continue
        if _AGED.match(text, e):
            hits.append(Hit(doc, page.index, s, e, "PERSON", "context", role="child"))
            continue
        vm = _VERSUS.match(text, e)
        if vm and vm.group(0).strip().lower().rstrip(".") in ("v", "vs", "versus"):
            other = _name_hit(page, doc, vm.end(), _line_bounds(text, vm.end())[1], "respondent", min_tokens=2)
            if other:
                hits.append(Hit(doc, page.index, s, e, "PERSON", "context", role="petitioner"))
                hits.append(other)

    # --- "In re the Marriage of A and B" ---------------------------------------
    for m in _IN_RE.finditer(text):
        a = _name_hit(page, doc, m.end(), _line_bounds(text, m.end())[1], "other", min_tokens=1)
        if a:
            hits.append(a)
            vm = _VERSUS.match(text, a.end)
            if vm:
                b = _name_hit(page, doc, vm.end(), _line_bounds(text, vm.end())[1], "other", min_tokens=1)
                if b:
                    hits.append(b)

    # --- "the minor children, Emma Doe and Liam Doe" ----------------------------
    for m in _CHILD_INTRO.finditer(text):
        pos = m.end()
        for _ in range(6):
            h = _name_hit(page, doc, pos, min(len(text), pos + 80), "child", min_tokens=2)
            if not h or h.start != pos:
                break
            hits.append(h)
            nxt = re.compile(r"(?:[ ]?\([^)\n]{0,40}\))?(?:,[ ](?:born|DOB)[^,;\n]{0,30})?[ ]?(?:,|,?[ ]and|&)[ \n]").match(text, h.end)
            if not nxt:
                break
            pos = nxt.end()

    # --- minor-children tables: Name | Birthdate | Age rows ---------------------
    for m in _TABLE_HEAD.finditer(text):
        ls, le = _line_bounds(text, m.start())
        header = text[ls:le]
        if not re.search(r"birth|age|name", header, re.I):
            continue
        pos = le + 1
        for _ in range(8):
            if pos >= len(text):
                break
            rs, re_ = pos, _line_bounds(text, pos)[1]
            pos = re_ + 1
            start = _TABLE_ROW.match(text, rs, re_).end()
            h = _name_hit(page, doc, start, re_, "child")
            if not h or h.start != start:
                if not text[rs:re_].strip():
                    continue
                break
            rest = text[h.end:re_]
            dm = DATE_RE.search(rest)
            if not dm and not re.fullmatch(r"[ \t\d.,()]*", rest):
                break  # a sentence, not a table row
            hits.append(h)
            if dm:
                hits.append(Hit(doc, page.index, h.end + dm.start(), h.end + dm.end(), "DOB", "context", owner=h))

    for det in extra_detectors:
        hits.extend(det(page, doc))
    return hits
