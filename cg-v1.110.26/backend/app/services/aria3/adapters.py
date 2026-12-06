"""Turn an ARIA 3 Result into the shapes existing callers already use."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from app.services.aria3.engine import ALLOW, BLOCK, HOLD, REWRITE, Result
from app.services.aria3.taxonomy import TO_CALL_RULE, TO_SAFETY, TO_V1


def to_sentiment(res: Result, text: str):
    """Parent<->parent: app.services.aria.SentimentAnalysis."""
    from app.services.aria import SentimentAnalysis, ToxicityCategory, ToxicityLevel

    cats = []
    for c in res.categories:
        v = TO_V1.get(c)
        if v:
            try:
                tc = ToxicityCategory(v)
                if tc not in cats:
                    cats.append(tc)
            except ValueError:
                pass
    score = {0: 0.0, 1: 0.35, 2: 0.55, 3: 0.75, 4: 0.95}[max(0, min(4, res.severity))]
    if res.decision == ALLOW:
        score = min(score, 0.15)
    level = (ToxicityLevel.NONE if score < 0.2 else ToxicityLevel.LOW if score < 0.4 else
             ToxicityLevel.MEDIUM if score < 0.6 else ToxicityLevel.HIGH if score < 0.8 else ToxicityLevel.SEVERE)
    explanation = res.explanation or ("No issues detected" if res.decision == ALLOW else "Please reword this message.")
    if res.self_harm:
        explanation = ("It sounds like things are really hard right now. If you are thinking about harming "
                       "yourself, please call or text 988 (Suicide & Crisis Lifeline). " + (res.explanation or ""))
    return SentimentAnalysis(
        original_message=text, toxicity_level=level, toxicity_score=score, categories=cats,
        triggers=res.rule_hits, explanation=explanation.strip(),
        suggestion=res.rewrite, is_flagged=res.decision in (REWRITE, BLOCK) or res.self_harm,
        timestamp=datetime.utcnow(), block_send=res.decision == BLOCK,
    )


def to_chat_analysis(res: Result):
    """Kids' chats: app.services.aria_child_chat.ChatAnalysisResult."""
    from app.services.aria_child_chat import ChatAnalysisResult, SafetyCategory, SeverityLevel

    safety = []
    shown = res.categories if res.decision in (REWRITE, BLOCK) else (
        ["child_distress"] if res.child_distress else [])
    for c in shown:
        v = TO_SAFETY.get(c)
        if v and v not in safety:
            safety.append(v)
    primary: Optional[SafetyCategory] = None
    for v in safety:
        try:
            primary = SafetyCategory(v)
            break
        except ValueError:
            continue
    sev = SeverityLevel.SAFE
    if res.decision == BLOCK or res.severity >= 4:
        sev = SeverityLevel.SEVERE
    elif res.severity >= 2 or res.child_distress:
        sev = SeverityLevel.MODERATE
    elif res.severity == 1:
        sev = SeverityLevel.MILD
    flag = res.decision in (REWRITE, BLOCK) or res.child_distress
    return ChatAnalysisResult(
        is_safe=not flag, should_flag=flag, severity=sev, category=primary, all_categories=safety,
        reason=res.explanation or None, confidence_score=res.confidence or 0.9,
        suggested_rewrite=res.rewrite if res.decision == REWRITE else None,
        should_hide=res.decision == BLOCK, should_notify_parents=flag,
        should_block=res.decision == BLOCK, matched_patterns=list(res.rule_hits),
        analysis_source="aria3:" + res.source, response_time_ms=res.ms,
        ai_unavailable=not res.ai_reviewed,
    )


def to_call_verdict(res: Result, policy):
    """Calls: app.services.call_monitor.Verdict for the given Policy."""
    from app.services.call_monitor import Verdict

    if not res.ai_reviewed and res.decision != BLOCK:
        return Verdict(analysis_ok=False)          # monitor's fail-closed / fail-soft rules apply
    if res.decision == ALLOW:
        return Verdict(analysis_ok=True)
    severe = res.decision == BLOCK
    table = TO_CALL_RULE.get(policy.name, {})
    # `policy.rules` is the family's effective rule set (topics a parent turned
    # off are already removed), so a rule missing from it is not watched.
    rules = [table.get(c) for c in res.categories]
    category = next((r for r in rules if r and r in policy.rules), None)
    if category is None and severe:
        # A block-level finding is never dropped: it counts as the policy's
        # threat rule, which is always watched.
        category = policy.threat_category
    if category is None:
        return Verdict(analysis_ok=True)
    return Verdict(True, True, severe, category)
