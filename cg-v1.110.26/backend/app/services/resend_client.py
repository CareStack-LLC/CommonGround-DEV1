"""Thin async client for the Resend REST API (https://resend.com/docs).

Resend is CommonGround's only email provider: transactional email, marketing
contacts and segments, lead-list broadcasts, and delivery webhooks.

Every request sends a User-Agent: Resend rejects requests without one (403,
error 1010).
"""
import base64
import hashlib
import hmac
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

API_BASE = "https://api.resend.com"
USER_AGENT = "commonground-api/1.0"

# The old SendGrid custom-field ids, kept so existing callers keep working;
# Resend stores them as named contact properties.
LEGACY_FIELD_NAMES = {
    "e1_T": "signup_source",
    "e2_T": "user_type",
    "e3_T": "inquiry_type",
    "e4_T": "last_name",
    "e5_T": "firm_or_org",
    "e6_T": "referral_source",
    "e7_T": "lifecycle_stage",
}


class ResendNotConfigured(RuntimeError):
    """RESEND_API_KEY is not set."""


def is_configured() -> bool:
    return bool(settings.RESEND_API_KEY)


def _headers(idempotency_key: Optional[str] = None, api_key: Optional[str] = None) -> Dict[str, str]:
    key = api_key or settings.RESEND_API_KEY
    if not key:
        raise ResendNotConfigured("RESEND_API_KEY is not set")
    headers = {
        "Authorization": f"Bearer {key}",
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key[:256]
    return headers


async def request(
    method: str,
    path: str,
    json: Optional[Dict[str, Any]] = None,
    params: Optional[Dict[str, Any]] = None,
    idempotency_key: Optional[str] = None,
    timeout: float = 15.0,
    api_key: Optional[str] = None,
) -> httpx.Response:
    kwargs: Dict[str, Any] = {"headers": _headers(idempotency_key, api_key)}
    if json is not None:
        kwargs["json"] = json
    if params is not None:
        kwargs["params"] = params
    async with httpx.AsyncClient(timeout=timeout) as client:
        return await getattr(client, method.lower())(f"{API_BASE}{path}", **kwargs)


# ── Transactional email ─────────────────────────────────────────────────────

async def send_email(
    from_addr: str,
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    idempotency_key: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Tuple[Optional[str], Optional[Tuple[str, bool]]]:
    """Send one email. Returns (email_id, None) or (None, (error, retryable))."""
    payload: Dict[str, Any] = {"from": from_addr, "to": [to], "subject": subject, "html": html}
    if text:
        payload["text"] = text
    resp = await request("POST", "/emails", json=payload, idempotency_key=idempotency_key, api_key=api_key)
    if resp.status_code in (200, 201):
        return resp.json().get("id"), None
    retryable = resp.status_code == 429 or resp.status_code >= 500
    return None, (f"Resend status {resp.status_code}: {resp.text[:200]}", retryable)


# ── Contacts and segments ───────────────────────────────────────────────────

def _properties(custom_fields: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    props: Dict[str, Any] = {}
    for key, value in (custom_fields or {}).items():
        if value in (None, ""):
            continue
        props[LEGACY_FIELD_NAMES.get(key, key)] = value
    return props


async def upsert_contact(
    email: str,
    first_name: str = "",
    last_name: str = "",
    segment_ids: Optional[List[str]] = None,
    custom_fields: Optional[Dict[str, Any]] = None,
) -> bool:
    """Create a contact (or add an existing one) and put it in segments."""
    segment_ids = [s for s in (segment_ids or []) if s]
    body: Dict[str, Any] = {"email": email}
    if first_name:
        body["first_name"] = first_name
    if last_name:
        body["last_name"] = last_name
    if segment_ids:
        body["segments"] = [{"id": s} for s in segment_ids]
    props = _properties(custom_fields)
    if props:
        body["properties"] = props

    resp = await request("POST", "/contacts", json=body)
    if resp.status_code in (200, 201):
        return True
    # Properties must be defined in Resend first; an unknown one fails
    # validation. Retry without them so the contact still lands.
    if props and resp.status_code in (400, 422):
        body.pop("properties", None)
        resp = await request("POST", "/contacts", json=body)
        if resp.status_code in (200, 201):
            logger.info("Resend contact %s added without properties", email)
            return True
    # Contact already exists: attach it to each segment.
    if resp.status_code in (400, 409, 422) and segment_ids:
        ok = True
        for seg in segment_ids:
            r = await request("POST", f"/contacts/{email}/segments/{seg}")
            ok = ok and r.status_code in (200, 201)
        return ok
    if resp.status_code in (400, 409, 422) and "exist" in resp.text.lower():
        return True
    logger.warning("Resend contact %s failed: %s %s", email, resp.status_code, resp.text[:160])
    return False


async def create_segment(name: str) -> str:
    resp = await request("POST", "/segments", json={"name": name[:200]})
    resp.raise_for_status()
    return resp.json()["id"]


# ── Broadcasts ──────────────────────────────────────────────────────────────

async def send_broadcast(
    segment_id: str, from_addr: str, subject: str, html: str, name: str,
) -> str:
    """Create a broadcast to a segment and send it now. Returns its id."""
    resp = await request("POST", "/broadcasts", json={
        "segment_id": segment_id,
        "from": from_addr,
        "subject": subject,
        "html": html,
        "name": name[:200],
        "send": True,
    })
    resp.raise_for_status()
    return resp.json()["id"]


async def broadcast_stats(broadcast_id: str, max_pages: int = 10) -> Dict[str, Any]:
    """Status plus per-event recipient counts (sent, delivered, opened, ...)."""
    info = await request("GET", f"/broadcasts/{broadcast_id}")
    info.raise_for_status()
    stats: Dict[str, Any] = {"status": info.json().get("status")}
    for kind in ("sent", "delivered", "opened", "clicked", "bounced", "complained", "unsubscribed"):
        count, after = 0, None
        for _ in range(max_pages):
            params: Dict[str, Any] = {"type": kind, "limit": 100}
            if after:
                params["after"] = after
            r = await request("GET", f"/broadcasts/{broadcast_id}/recipients", params=params)
            if r.status_code != 200:
                break
            page = r.json()
            data = page.get("data") or []
            count += len(data)
            if not page.get("has_more") or not data:
                break
            after = data[-1].get("id")
        stats[kind] = count
    return stats


# ── Health ──────────────────────────────────────────────────────────────────

async def check_key() -> str:
    """Validate the API key without sending. Returns a short status line."""
    resp = await request("GET", "/domains", timeout=10.0)
    if resp.status_code == 200:
        domains = resp.json().get("data") or []
        verified = [d["name"] for d in domains if d.get("status") == "verified"]
        return f"Resend connected ({len(verified)} verified domain{'s' if len(verified) != 1 else ''})"
    if resp.status_code == 401 and "restricted" in resp.text.lower():
        return "Resend connected (sending-only key)"
    raise ValueError(f"Resend returned {resp.status_code}")


# ── Webhooks (Svix signatures) ──────────────────────────────────────────────

WEBHOOK_TOLERANCE_SECONDS = 300


def verify_webhook(body: bytes, headers: Dict[str, str], secret: Optional[str]) -> bool:
    """Verify a Resend (Svix) webhook signature. Fails closed."""
    if not secret:
        return False
    msg_id = headers.get("svix-id")
    timestamp = headers.get("svix-timestamp")
    signatures = headers.get("svix-signature")
    if not (msg_id and timestamp and signatures):
        return False
    try:
        if abs(time.time() - int(timestamp)) > WEBHOOK_TOLERANCE_SECONDS:
            return False
        key = base64.b64decode(secret.split("_", 1)[1] if secret.startswith("whsec_") else secret)
    except (ValueError, IndexError):
        return False
    signed = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    for candidate in signatures.split():
        version, _, sig = candidate.partition(",")
        if version == "v1" and hmac.compare_digest(sig, expected):
            return True
    return False
