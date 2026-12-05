"""Claude helper for every AI feature outside ARIA 3 (OpenAI has been removed).

    text = await complete("Summarise this", system="...", tier="fast")
    data = await complete_json(prompt, schema={...})          # structured output
    text = complete_sync(...)                                  # from sync code

Tiers map to the old OpenAI models: "fast" (was gpt-4o-mini) -> Claude Haiku 5.5,
"smart" (was gpt-4o) -> Claude Sonnet 5.5. Both are settings.

Thinking is off by default: these are short utility completions, and with
thinking on a small max_tokens could be used up before any text. Pass
``think=True`` for harder reasoning (max_tokens then gets headroom added).

Every failure (no key, timeout, API error, refusal, cut-off) raises LLMUnavailable
so callers keep their existing fallback behaviour.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Literal, Optional

from app.core.config import settings

Tier = Literal["fast", "smart"]


class LLMUnavailable(Exception):
    """The model could not produce an answer."""


def model_for(tier: Tier) -> str:
    return settings.LLM_SMART_MODEL if tier == "smart" else settings.LLM_FAST_MODEL


def _kwargs(prompt, system, messages, tier, max_tokens, schema, think, images) -> Dict[str, Any]:
    model = model_for(tier)
    if messages is None:
        content: Any = prompt or ""
        if images:
            content = [*({"type": "image", "source": img} for img in images), {"type": "text", "text": prompt or ""}]
        messages = [{"role": "user", "content": content}]
    else:
        # OpenAI-style histories may carry a "system" role; Claude takes it separately.
        sys_parts = [m["content"] for m in messages if m.get("role") == "system" and isinstance(m.get("content"), str)]
        messages = [m for m in messages if m.get("role") in ("user", "assistant")]
        if sys_parts:
            system = "\n\n".join(([system] if system else []) + sys_parts)
        if not messages or messages[0]["role"] != "user":
            messages = [{"role": "user", "content": "(start)"}] + messages
    kw: Dict[str, Any] = {"model": model, "messages": messages}
    if system:
        kw["system"] = system
    output_config: Dict[str, Any] = {}
    if think:
        kw["max_tokens"] = max_tokens + 4000
        output_config["effort"] = "medium"
    else:
        kw["max_tokens"] = max_tokens
        output_config["effort"] = "low"
        # Haiku 5.5 accepts "disabled" at low effort; Sonnet 5.5 turns thinking off with "between_tools".
        kw["thinking"] = {"type": "between_tools"} if "sonnet" in model else {"type": "disabled"}
    if schema:
        output_config["format"] = {"type": "json_schema", "schema": schema}
    kw["output_config"] = output_config
    return kw


def _text(resp) -> str:
    if getattr(resp, "stop_reason", None) == "refusal":
        raise LLMUnavailable("model declined the request")
    if getattr(resp, "stop_reason", None) == "max_tokens" and not any(
        getattr(b, "type", "") == "text" for b in resp.content
    ):
        raise LLMUnavailable("cut off before any text")
    text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text").strip()
    if not text:
        raise LLMUnavailable("empty reply")
    return text


async def complete(prompt: Optional[str] = None, *, system: Optional[str] = None,
                   messages: Optional[List[dict]] = None, tier: Tier = "fast", max_tokens: int = 1024,
                   schema: Optional[dict] = None, think: bool = False, timeout: float = 60.0,
                   images: Optional[List[dict]] = None) -> str:
    """Return the model's text reply. Raises LLMUnavailable."""
    from app.core.ai_clients import get_async_anthropic

    if not settings.ANTHROPIC_API_KEY:
        raise LLMUnavailable("ANTHROPIC_API_KEY is not set")
    try:
        resp = await get_async_anthropic().with_options(timeout=timeout).messages.create(
            **_kwargs(prompt, system, messages, tier, max_tokens, schema, think, images))
    except Exception as exc:  # noqa: BLE001
        raise LLMUnavailable(f"{type(exc).__name__}: {str(exc)[:200]}") from exc
    return _text(resp)


def complete_sync(prompt: Optional[str] = None, *, system: Optional[str] = None,
                  messages: Optional[List[dict]] = None, tier: Tier = "fast", max_tokens: int = 1024,
                  schema: Optional[dict] = None, think: bool = False, timeout: float = 60.0,
                  images: Optional[List[dict]] = None) -> str:
    """Sync version for sync code paths (wrap in call_blocking inside async code)."""
    from app.core.ai_clients import get_anthropic

    if not settings.ANTHROPIC_API_KEY:
        raise LLMUnavailable("ANTHROPIC_API_KEY is not set")
    try:
        resp = get_anthropic().with_options(timeout=timeout).messages.create(
            **_kwargs(prompt, system, messages, tier, max_tokens, schema, think, images))
    except Exception as exc:  # noqa: BLE001
        raise LLMUnavailable(f"{type(exc).__name__}: {str(exc)[:200]}") from exc
    return _text(resp)


def parse_json(text: str) -> Any:
    """Parse JSON from a reply, tolerating ```json fences or leading prose."""
    t = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", t, re.S)
    if fence:
        t = fence.group(1).strip()
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        m = re.search(r"(\{.*\}|\[.*\])", t, re.S)
        if m:
            try:
                return json.loads(m.group(1))
            except json.JSONDecodeError:
                pass
    raise LLMUnavailable("reply was not valid JSON")


async def complete_json(prompt: Optional[str] = None, *, schema: Optional[dict] = None, **kw) -> Any:
    """JSON reply. With ``schema`` the output is constrained to it; without, parsed leniently."""
    if schema is None:
        kw["system"] = ((kw.get("system") or "") + "\n\nRespond with JSON only, no prose.").strip()
    return parse_json(await complete(prompt, schema=schema, **kw))


def complete_json_sync(prompt: Optional[str] = None, *, schema: Optional[dict] = None, **kw) -> Any:
    if schema is None:
        kw["system"] = ((kw.get("system") or "") + "\n\nRespond with JSON only, no prose.").strip()
    return parse_json(complete_sync(prompt, schema=schema, **kw))
