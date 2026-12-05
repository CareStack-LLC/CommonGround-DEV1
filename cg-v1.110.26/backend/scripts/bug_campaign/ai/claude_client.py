"""Thin, graceful-degrading async Claude completer for the simulation narrator.

Same interface as AnthropicClient (complete / degraded / degraded_reason /
model) so the runner can use either. It pins the fast model (Claude Haiku) with
thinking disabled and low effort: the narrator writes 1-3 sentence messages, so
extended reasoning only costs latency. Refusals (the hostile-tone fixtures) come
back as None and the narrator falls back to its curated templates.
"""

from __future__ import annotations

import logging
import os
from typing import Optional

from ..config import CampaignConfig

logger = logging.getLogger("bug_campaign.ai")

DEFAULT_CLAUDE_MODEL = os.getenv("LLM_FAST_MODEL", "claude-haiku-5-5")


class ClaudeClient:
    def __init__(self, cfg: CampaignConfig):
        self.cfg = cfg
        self.model = DEFAULT_CLAUDE_MODEL
        self.enabled = bool(cfg.ai_enabled and cfg.anthropic_api_key)
        self.spent_tokens = 0
        self._client = None
        self.degraded_reason: Optional[str] = None
        if not self.enabled:
            self.degraded_reason = "disabled_or_no_key"
            return
        try:
            from anthropic import AsyncAnthropic  # type: ignore

            self._client = AsyncAnthropic(api_key=cfg.anthropic_api_key)
        except Exception as e:  # SDK missing or bad key
            self.enabled = False
            self.degraded_reason = f"sdk_unavailable: {e}"

    @property
    def degraded(self) -> bool:
        return not self.enabled

    async def complete(self, *, model: str, system: str, prompt: str, max_tokens: int = 600) -> Optional[str]:
        """Return the model's text, or None if degraded / over budget / refused / on error."""
        if not self.enabled or self._client is None:
            return None
        if self.cfg.ai_daily_token_budget and self.spent_tokens >= self.cfg.ai_daily_token_budget:
            self.degraded_reason = "budget_exhausted"
            return None
        try:
            msg = await self._client.messages.create(
                model=model or self.model,
                max_tokens=max_tokens,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                thinking={"type": "disabled"},
                output_config={"effort": "low"},
            )
            usage = getattr(msg, "usage", None)
            if usage is not None:
                self.spent_tokens += (getattr(usage, "input_tokens", 0) or 0) + (
                    getattr(usage, "output_tokens", 0) or 0
                )
            if getattr(msg, "stop_reason", None) == "refusal":
                return None
            parts = [b.text for b in msg.content if getattr(b, "type", None) == "text"]
            return "".join(parts).strip() or None
        except Exception as e:
            logger.warning("Claude call failed (degrading): %s", e)
            self.degraded_reason = f"api_error: {e}"
            return None
