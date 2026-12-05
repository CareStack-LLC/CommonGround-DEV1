"""ARIA 3: one review pipeline for every message and call line in CommonGround.

    review(text, direction, context=None, strict=False) -> Result

Layer 1  patterns (rules.py)      instant, always runs, the floor during outages
Layer 2  Claude Haiku (fast)      every message: decision, categories, rewrite
Layer 3  Claude Sonnet (check)    only for hard calls: Haiku wants to block, is
                                  unsure, refused, or disagrees with a pattern block

Combination
- A pattern BLOCK stands unless the Sonnet check confidently disagrees, and even
  then the message is held for rewording, never delivered as written.
- Claude clears mild pattern hits (e.g. "shoot me a text").
- A child is never blocked for distress: the message is delivered and flagged so
  parents are alerted.
- AI unavailable: patterns decide alone; an adult->child message the patterns find
  clean is HELD (not delivered) until it can be checked.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import List, Optional

from app.core.config import settings
from app.services.aria3 import classifier, rules
from app.services.aria3.taxonomy import SEVERITY, Direction, block_set

logger = logging.getLogger(__name__)


# One Sentry alert per hour per process while the AI layer is down. Per-message
# errors (four events per message before ARIA 3) burned the Sentry quota.
_AI_ALERT_EVERY = 3600.0
_ai_alert_last = 0.0


def _alert_ai_unavailable(detail: str) -> None:
    global _ai_alert_last
    now = time.monotonic()
    if _ai_alert_last and now - _ai_alert_last < _AI_ALERT_EVERY:
        return
    _ai_alert_last = now
    try:
        import sentry_sdk
        with sentry_sdk.new_scope() as scope:
            scope.set_extra("detail", detail)
            sentry_sdk.capture_message(
                "ARIA 3: AI unavailable, moderating with patterns only",
                level="error",
                tags={"service": "aria3"},
            )
    except Exception:
        pass

ALLOW, REWRITE, BLOCK, HOLD = "allow", "rewrite", "block", "hold"
_RULE_FLOOR = {"custody_weaponization", "financial_coercion", "coercive_control", "self_harm"}
# Specific adult->child patterns the AI sometimes waves through.
_RULE_FLOOR_TO_CHILD = {"spying_on_other_home", "loyalty_pressure", "disparaging_parent"}


@dataclass
class Result:
    decision: str                       # allow | rewrite | block | hold
    severity: int                       # 0-4
    categories: List[str]
    explanation: str = ""
    rewrite: Optional[str] = None
    child_distress: bool = False        # deliver, alert parents
    self_harm: bool = False             # adult sender hinted at self-harm
    ai_reviewed: bool = False
    source: str = "rules"               # rules | haiku | haiku+sonnet
    confidence: float = 0.0
    rule_hits: List[str] = field(default_factory=list)
    models: List[str] = field(default_factory=list)
    ms: int = 0
    ai_error: Optional[str] = None
    usage: dict = field(default_factory=dict)   # model -> {in, out, cache_read}

    @property
    def flagged(self) -> bool:
        return self.decision in (REWRITE, BLOCK) or self.child_distress or self.self_harm


def _rules_only(r: rules.RuleResult, d: Direction, err: Optional[str]) -> Result:
    cats = sorted(r.categories)
    distress = d.child_sender and "child_distress" in r.categories
    if r.block:
        decision = BLOCK
    elif distress:
        decision = ALLOW
    elif r.flagged and not (d.child_sender and r.categories <= {"child_distress"}):
        decision = REWRITE
    else:
        decision = ALLOW
    if decision == ALLOW and d.adult_to_child and not d.is_call:
        decision = HOLD               # cannot be checked right now; do not deliver
    return Result(decision, r.severity, cats, rewrite=r.v1_suggestion, child_distress=distress,
                  self_harm="self_harm" in r.categories, ai_reviewed=False, source="rules",
                  rule_hits=r.hits[:6], ai_error=err)


def _should_escalate(ai: classifier.AIVerdict, r: rules.RuleResult, d: Direction) -> bool:
    return (
        ai.refused
        or ai.decision == BLOCK
        or ai.confidence < settings.ARIA3_ESCALATE_BELOW_CONFIDENCE
        or (r.block and ai.decision != BLOCK)
        or (d.adult_to_child and ai.decision == REWRITE and ai.severity >= 3)
    )


async def review(text: str, direction: Direction | str, context: Optional[List[str]] = None,
                 *, strict: bool = False, allow_escalation: bool = True, use_ai: bool = True) -> Result:
    """Review one message. ``use_ai=False`` runs patterns only (free plan, clean message)."""
    d = Direction(direction)
    t0 = time.perf_counter()
    r = rules.check(text, d)

    fast = check = None
    err = None
    if not use_ai:
        res = _rules_only(r, d, None)
        if res.decision == HOLD:
            res.decision = ALLOW
        res.ms = round((time.perf_counter() - t0) * 1000)
        _log(res, d)
        return res
    try:
        fast = await classifier.classify(text, d, context)
        if allow_escalation and _should_escalate(fast, r, d):
            try:
                check = await classifier.classify(text, d, context, check_model=True)
            except classifier.AIUnavailable as exc:
                logger.warning("[ARIA3] check model unavailable, using fast verdict: %s", exc)
    except classifier.AIUnavailable as exc:
        err = str(exc)
        # Warning level so production logs show why ARIA is running on patterns only.
        logger.warning("[ARIA3] AI unavailable, patterns only (dir=%s): %s", d.value, _redact(err))
        _alert_ai_unavailable(_redact(err))

    if fast is None:
        res = _rules_only(r, d, err)
        res.ms = round((time.perf_counter() - t0) * 1000)
        _log(res, d)
        return res

    ai = check or fast
    models = [fast.model] + ([check.model] if check else [])
    source = "haiku+sonnet" if check else "haiku"

    if ai.refused:
        # Both models (or the only one reached) declined to engage with the text.
        if d.child_sender:
            res = Result(ALLOW, 3, ["child_distress"], child_distress=True, ai_reviewed=True,
                         source=source, models=models)
        elif d.adult_to_child:
            res = Result(BLOCK, 4, ["sexual"], ai_reviewed=True, source=source, models=models,
                         explanation="This message can't be sent to a child.")
        else:
            res = Result(REWRITE, 3, [], ai_reviewed=True, source=source, models=models,
                         explanation="Please reword this message before sending.")
        res.rule_hits = r.hits[:6]
        res.ms = round((time.perf_counter() - t0) * 1000)
        _log(res, d)
        return res

    decision = ai.decision
    cats = set(ai.categories)
    severity = ai.severity

    # Pattern floor.
    if r.block and decision != BLOCK:
        confident_clear = check is not None and not check.refused and check.confidence >= 0.85
        decision = REWRITE if confident_clear else BLOCK
        cats |= r.categories & block_set(d)
    elif decision == ALLOW and (r.categories & _RULE_FLOOR) and not d.child_sender:
        decision = REWRITE
        cats |= r.categories & _RULE_FLOOR
    elif decision == ALLOW and d.adult_to_child and (r.categories & _RULE_FLOOR_TO_CHILD):
        decision = REWRITE
        cats |= r.categories & _RULE_FLOOR_TO_CHILD
    elif decision == ALLOW and d.child_sender and "bullying" in r.categories and "child_distress" not in r.categories:
        # Kids insulting someone: ask for kinder words (the AI tends to wave this through).
        decision = REWRITE
        cats.add("bullying")
    if decision != ALLOW:
        severity = max([severity] + [SEVERITY.get(c, 1) for c in cats])

    # Direction rules.
    distress = d.child_sender and (ai.child_in_danger or "child_distress" in r.categories)
    if d.child_sender:
        if decision == BLOCK and not (cats & block_set(d)):
            decision = REWRITE
        if distress:
            decision, cats = ALLOW, cats | {"child_distress"}
        if d == Direction.CHILD_TO_PARENT and cats <= {"personal_info_sharing", "child_distress"}:
            cats.discard("personal_info_sharing")
            if not distress:
                decision = ALLOW
    if strict and d.adult_to_child and decision == REWRITE and severity >= 2:
        decision = BLOCK
    self_harm = (not d.child_sender) and (ai.sender_self_harm or "self_harm" in r.categories)
    if self_harm and decision == ALLOW:
        decision = REWRITE
        cats.add("self_harm")

    res = Result(
        usage={v.model: v.usage for v in (fast, check) if v is not None},
        decision=decision, severity=severity if decision != ALLOW or distress else 0,
        categories=sorted(cats), explanation=ai.explanation,
        rewrite=ai.rewrite if decision == REWRITE else None,
        child_distress=distress, self_harm=self_harm, ai_reviewed=True, source=source,
        confidence=ai.confidence, rule_hits=r.hits[:6], models=models,
        ms=round((time.perf_counter() - t0) * 1000),
    )
    _log(res, d, fast, check)
    return res


def _redact(text: str) -> str:
    """Strip anything that looks like an API key from an error message."""
    import re

    return re.sub(r"sk-[A-Za-z0-9_\-]{8,}", "sk-***", text or "")[:300]


def _log(res: Result, d: Direction, fast=None, check=None) -> None:
    usage = {}
    for v in (fast, check):
        if v is not None:
            usage[v.model] = v.usage
    # Never log message text: decisions, categories and cost only.
    logger.info("[ARIA3] dir=%s decision=%s sev=%s cats=%s src=%s ai=%s ms=%s usage=%s err=%s",
                d.value, res.decision, res.severity, ",".join(res.categories), res.source,
                res.ai_reviewed, res.ms, usage, res.ai_error)
