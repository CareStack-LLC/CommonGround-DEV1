"""Put the real values back into the model's answer (server side, in memory)."""
from __future__ import annotations

import re
from typing import Any, List, Tuple

from .labels import LABEL_RE, LabelMap

ILLEGIBLE = "[ILLEGIBLE]"
_DATE_KEY = re.compile(r"(?:^|_)(?:date|dob|birthdate|birthday)(?:_|$)|_date$|^date_", re.I)
_ANY_LABEL = re.compile(LABEL_RE.pattern + r"|\[ILLEGIBLE\]")


def rehydrate(data: Any, labels: LabelMap) -> Tuple[Any, List[str]]:
    """Replace every label in ``data`` (any JSON shape) with its real value.

    Returns (data, fields_needing_review). A label that is not in the map (the
    model made it up, or the value was illegible) is never guessed: a date
    field becomes null, any other text is left as it is, and the top-level
    field name is reported for human review."""
    review: List[str] = []

    def flag(path: List[str]) -> None:
        top = path[0] if path else "document"
        if top not in review:
            review.append(top)

    def one(value: str, path: List[str]) -> Any:
        if "[" not in value:
            return value
        key = path[-1] if path else ""
        whole = value.strip()
        m = _ANY_LABEL.fullmatch(whole)
        if m:
            entry = labels.get(whole) if whole != ILLEGIBLE else None
            if entry is None:
                flag(path)
                return None if (whole == ILLEGIBLE or _DATE_KEY.search(_leaf(key))) else value
            if entry.kind == "DOB":
                if entry.iso:
                    return entry.iso
                if _DATE_KEY.search(_leaf(key)):
                    flag(path)
                    return None
            return entry.value

        def sub(mm: "re.Match[str]") -> str:
            entry = labels.get(mm.group(0)) if mm.group(0) != ILLEGIBLE else None
            if entry is None:
                flag(path)
                return mm.group(0)
            return entry.value or mm.group(0)

        return _ANY_LABEL.sub(sub, value)

    def walk(node: Any, path: List[str]) -> Any:
        if isinstance(node, dict):
            return {k: walk(v, path + [str(k)]) for k, v in node.items()}
        if isinstance(node, list):
            return [walk(v, path) for v in node]
        if isinstance(node, str):
            return one(node, path)
        return node

    return walk(data, []), review


def _leaf(key: str) -> str:
    return key or ""
