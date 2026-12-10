"""Last check before anything leaves: fail closed if a personal value is still there."""
from __future__ import annotations

import logging
import re
from collections import Counter
from typing import Iterable

from .known import KnownMatchers, _single
from .labels import LabelMap
from .model import OutboundLeakError, norm_text
from .patterns import scan_patterns

logger = logging.getLogger(__name__)
_NUMBER_KINDS = {"PHONE", "SSN", "ACCOUNT", "CASE_NUMBER", "ID", "BAR_NUMBER", "ZIP"}


def _literal_regex(kind: str, surface: str):
    toks = norm_text(surface).split()
    if sum(ch.isalnum() for ch in "".join(toks)) < 3:
        return None
    if kind in ("PERSON", "SURNAME") and len(toks) == 1:
        rx = _single(toks[0].strip(".,;:"))
        return re.compile(rx, re.I) if rx else None
    if kind in _NUMBER_KINDS:
        # the same number however it is grouped: 213-555-0147, (213) 555 0147, 2135550147
        chars = [c for c in "".join(toks) if c.isalnum()]
        if kind == "PHONE" and len(chars) == 11 and chars[0] == "1":
            chars = chars[1:]
        if len(chars) >= 4:
            return re.compile(r"(?<![A-Za-z0-9])" + r"[\s\-./()]*".join(re.escape(c) for c in chars)
                              + r"(?![A-Za-z0-9])", re.I)
    body = r"\s+".join(re.escape(t) for t in toks)
    pre = r"(?<![A-Za-z0-9])" if toks[0][:1].isalnum() else ""
    post = r"(?![A-Za-z0-9])" if toks[-1][-1:].isalnum() else ""
    return re.compile(pre + body + post, re.I)


def find_leaks(texts: Iterable[str], matchers: KnownMatchers, labels: LabelMap, *, patterns: bool = True) -> Counter:
    """Counts by type of personal values found in ``texts``. Never returns the values."""
    found: Counter = Counter()
    literals = [(k, rx) for k, s in labels.literal_values() for rx in [_literal_regex(k, s)] if rx is not None]
    # every name word learned from the document (first, middle, nickname, surname parts)
    learned = [(m.kind, m.regex) for m, _label in labels.propagation_matchers()]
    for text in texts:
        if not text:
            continue
        found.update({f"known:{k}": v for k, v in matchers.scan(text).items()})
        tn = norm_text(text)
        for kind, rx in learned:
            n = sum(1 for _ in rx.finditer(tn))
            if n:
                found[f"learned:{kind}"] += n
        if patterns:
            found.update({f"pattern:{k}": v for k, v in scan_patterns(text).items()})
        t = norm_text(text)
        for kind, rx in literals:
            n = sum(1 for _ in rx.finditer(t))
            if n:
                found[f"value:{kind}"] += n
    return found


def assert_clean(texts: Iterable[str], matchers: KnownMatchers, labels: LabelMap, *, patterns: bool = True,
                 stage: str = "outbound") -> None:
    leaks = find_leaks(texts, matchers, labels, patterns=patterns)
    if leaks:
        # Types and counts only: never the values, never the text.
        logger.error("doc_redaction: %s check blocked a send: %s", stage, dict(leaks))
        raise OutboundLeakError(f"{stage}_check", counts=leaks)
