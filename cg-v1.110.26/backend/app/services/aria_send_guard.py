"""Server-side guards for the ARIA send path.

Two invariants the send endpoint must hold regardless of what the client sends:

1. Whatever text is SAVED must have been moderated. The intervention flow lets the
   client supply replacement text (``intervention_action.final_message``); that
   text is re-checked here before it can be stored.
2. Strict mode cannot be satisfied by a client flag. A rewrite counts as "ARIA's
   rewrite" only if the client returns the signed token issued with it, and the
   message content matches the rewrite the token was issued for.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
from dataclasses import dataclass
from typing import Any, Dict, Optional

from app.core.config import settings

logger = logging.getLogger(__name__)

# Keep the re-check bounded; the regex layer always runs regardless.
_LLM_RECHECK_TIMEOUT_S = 10.0


def provider_uses_llm(ai_provider: Optional[str]) -> bool:
    """Every configured provider value now means Claude; only "regex" (or unset) skips the LLM."""
    return bool(ai_provider) and ai_provider != "regex"


def _token_payload(user_id: str, family_file_id: Optional[str], rewrite: str) -> bytes:
    digest = hashlib.sha256(rewrite.strip().encode()).hexdigest()
    return f"aria-rewrite|{user_id}|{family_file_id or ''}|{digest}".encode()


def make_rewrite_token(user_id: str, family_file_id: Optional[str], rewrite: str) -> str:
    """Sign a rewrite ARIA issued to this sender in this family."""
    return hmac.new(
        settings.SECRET_KEY.encode(),
        _token_payload(str(user_id), family_file_id, rewrite),
        hashlib.sha256,
    ).hexdigest()


def token_for_issued_rewrite(
    user_id: str, family_file_id: Optional[str], rewrite: str
) -> str:
    """Token for a rewrite as it will arrive back after MessageCreate sanitizes it."""
    from app.utils.sanitize import sanitize_text

    normalized = sanitize_text(rewrite, max_length=10000) or rewrite
    return make_rewrite_token(user_id, family_file_id, normalized)


def verify_rewrite_token(
    token: Optional[str], user_id: str, family_file_id: Optional[str], content: str
) -> bool:
    """True only if ``content`` is exactly the rewrite the token was issued for."""
    if not token or not content:
        return False
    expected = make_rewrite_token(str(user_id), family_file_id, content)
    return hmac.compare_digest(expected, token)


@dataclass
class RecheckResult:
    is_flagged: bool
    block_send: bool
    categories: list
    toxicity_score: float


async def recheck_content(
    text: str,
    ai_provider: Optional[str],
    case_context: Optional[Dict[str, Any]] = None,
) -> RecheckResult:
    """Moderate text the main pipeline did not see.

    Regex always runs. The LLM layer runs when a provider is configured; if it
    errors or times out we keep the regex verdict (same policy as the main V1
    pipeline) rather than letting the text through unchecked.
    """
    from app.services.aria import ToxicityCategory, aria_service

    regex = aria_service.analyze_message(text)
    categories = list(regex.categories)
    score = float(regex.toxicity_score or 0.0)

    if provider_uses_llm(ai_provider):
        try:
            llm = await asyncio.wait_for(
                aria_service.analyze_with_ai(text, case_context or {}),
                timeout=_LLM_RECHECK_TIMEOUT_S,
            )
            score = max(score, float(llm.get("toxicity_score", 0.0) or 0.0))
            categories = list(
                set(categories + aria_service.map_categories(llm.get("categories", [])))
            )
        except Exception as exc:  # noqa: BLE001 — regex verdict stands
            logger.warning("[ARIA guard] LLM re-check failed, using regex: %s", exc)

    block_send = bool(getattr(regex, "block_send", False)) or any(
        c in categories
        for c in (
            ToxicityCategory.THREATENING,
            ToxicityCategory.HATE_SPEECH,
            ToxicityCategory.SEXUAL_HARASSMENT,
        )
    )
    return RecheckResult(
        is_flagged=bool(regex.is_flagged) or score > 0.3,
        block_send=block_send,
        categories=categories,
        toxicity_score=score,
    )


# ---------------------------------------------------------------------------
# Intervention outcome: what the parent did after ARIA intercepted a message.
#
# A flagged message is not saved: the 202 carries the rewrite. If the parent
# then sends ARIA's (clean) rewrite, the resent text isn't flagged, so without
# this nothing records that the intervention worked. The 202 therefore carries
# a signed ``intervention_token`` describing the intercepted message; the
# resend returns it with ``intervention_action`` and the send path records the
# outcome as a MessageFlag on the message that was actually sent.
# ---------------------------------------------------------------------------

import base64
import json
import time

INTERVENTION_TOKEN_MAX_AGE_S = 24 * 60 * 60
OUTCOME_ACTIONS = ("accepted", "modified", "rejected", "sent_anyway")


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(body: str) -> str:
    return hmac.new(
        settings.SECRET_KEY.encode(), f"aria-intervention|{body}".encode(), hashlib.sha256
    ).hexdigest()


def make_intervention_token(
    user_id: str,
    family_file_id: Optional[str],
    original_message: str,
    toxicity_score: float,
    categories: list,
    explanation: Optional[str],
    suggested_rewrite: Optional[str],
) -> str:
    """Sign what ARIA intercepted, for the resend to record the outcome against."""
    payload = {
        "u": str(user_id),
        "f": family_file_id or "",
        "oh": hashlib.sha256((original_message or "").encode()).hexdigest(),
        "s": round(float(toxicity_score or 0.0), 4),
        "c": [str(c) for c in (categories or [])][:20],
        "x": (explanation or "")[:500],
        "r": (suggested_rewrite or "")[:2000] or None,
        "t": int(time.time()),
    }
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    return f"{body}.{_sign(body)}"


def read_intervention_token(
    token: Optional[str], user_id: str, family_file_id: Optional[str]
) -> Optional[Dict[str, Any]]:
    """The signed intervention, or None if missing, forged, stale or not this
    sender's / this family's."""
    if not token or "." not in token:
        return None
    body, _, sig = token.rpartition(".")
    if not hmac.compare_digest(_sign(body), sig):
        return None
    try:
        payload = json.loads(_unb64(body))
    except Exception:  # noqa: BLE001 - malformed body
        return None
    if payload.get("u") != str(user_id) or payload.get("f") != (family_file_id or ""):
        return None
    if time.time() - int(payload.get("t", 0)) > INTERVENTION_TOKEN_MAX_AGE_S:
        return None
    return payload


def outcome_action(client_action: Optional[str], rewrite_verified: bool) -> Optional[str]:
    """Normalise the client's reported action. "accepted" counts only when the
    sent text is ARIA's exact rewrite (signed rewrite token); otherwise the
    parent edited it, which is "modified"."""
    if client_action not in OUTCOME_ACTIONS:
        return None
    if client_action == "accepted" and not rewrite_verified:
        return "modified"
    return client_action


def severity_for_score(score: float) -> tuple[str, int]:
    """MessageFlag severity and intervention level for a toxicity score."""
    if score < 0.2:
        return "low", 1
    if score < 0.5:
        return "medium", 2
    if score < 0.8:
        return "high", 3
    return "severe", 4
