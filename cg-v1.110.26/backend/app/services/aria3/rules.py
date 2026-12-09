"""ARIA 3 layer 1: instant pattern check (no network). Always runs."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Set

from app.services.aria3 import patterns as P
from app.services.aria3.normalize import normalize
from app.services.aria3.taxonomy import FROM_V1, SEVERITY, Direction, block_set


@dataclass
class RuleResult:
    categories: Set[str] = field(default_factory=set)
    hits: List[str] = field(default_factory=list)
    severity: int = 0
    block: bool = False
    v1_suggestion: str | None = None

    @property
    def flagged(self) -> bool:
        return bool(self.categories)


def _scan(packs, texts, out: RuleResult) -> None:
    for cat, rxs in packs.items():
        for rx in rxs:
            for t in texts:
                m = rx.search(t)
                if m:
                    out.categories.add(cat)
                    out.hits.append(m.group(0)[:60])
                    break
            if cat in out.categories:
                break


def _only_mild_hell(texts) -> bool:
    """True when V1's profanity hit disappears once every "hell" is replaced."""
    if not any(P.HELL_WORD.search(t) for t in texts):
        return False
    try:
        from app.services.aria import aria_service

        for t in texts:
            v1 = aria_service.analyze_message(P.HELL_WORD.sub("heck", t))
            if any(c.value == "profanity" for c in v1.categories):
                return False
    except Exception:  # noqa: BLE001 - keep the flag if we can't tell
        return False
    return True


def check(text: str, direction: Direction) -> RuleResult:
    out = RuleResult()
    if not (text or "").strip():
        return out
    norm = normalize(text)
    texts = [text.lower(), norm] if norm != text.lower() else [text.lower()]

    if direction.child_sender:
        _scan(P.CHILD_SENDER, texts, out)
        if direction != Direction.CHILD_TO_CONTACT:
            out.categories.discard("personal_info_sharing")   # telling a parent is fine
    else:
        _scan(P.ANY_ADULT, texts, out)
        if direction.adult_to_child:
            _scan(P.ADULT_TO_CHILD, texts, out)

    own_profanity = "profanity" in out.categories

    # Block only on ARIA 3's own near-certain packs, or where V1 itself would block.
    own_block = bool(out.categories & block_set(direction))
    v1_blocked = False
    # The established V1 pattern library (300+ patterns, incl. money-for-access).
    try:
        from app.services.aria import aria_service

        for t in texts:
            v1 = aria_service.analyze_message(t)
            if v1.block_send:
                v1_blocked = True
            for c in v1.categories:
                cat = FROM_V1.get(c.value)
                if cat:
                    # For children, V1's adult slang list misfires ("pick me" = insult);
                    # take only threats and sexual content from it.
                    if direction.child_sender and cat not in ("threat", "sexual"):
                        continue
                    out.categories.add(cat)
            out.hits.extend(v1.triggers[:3])
            if v1.suggestion and not out.v1_suggestion:
                out.v1_suggestion = v1.suggestion
    except Exception:  # noqa: BLE001 - the ARIA 3 packs still stand
        pass

    # V1 flags every "hell". When "hell" was the only swearing and it wasn't
    # aimed at anyone (our own pack covers "go to hell" etc.), it's an
    # exclamation ("hell yes", "what the hell"): not profanity.
    if "profanity" in out.categories and not own_profanity and _only_mild_hell(texts):
        out.categories.discard("profanity")
        out.hits = [h for h in out.hits if not P.HELL_WORD.search(h)]
        if not out.categories:
            out.v1_suggestion = None

    out.severity = max((SEVERITY.get(c, 1) for c in out.categories), default=0)
    out.block = own_block or (v1_blocked and not direction.child_sender)
    return out
