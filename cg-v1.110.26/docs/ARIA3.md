# ARIA 3

One safety pipeline for every message and call line in CommonGround:
`app/services/aria3/`, entry point `review(text, direction, context=None, strict=False)`.

| Direction | Used by |
|---|---|
| `parent_to_parent` | co-parent messages: send, draft preview, public demo |
| `parent_to_child`, `contact_to_child` | Circle chat and parent–child messages (`child_chat_guard.review_text`) |
| `child_to_parent`, `child_to_contact` | the same chats, child sending |
| `call_parent_to_child`, `call_contact_to_child` | live call monitor (`call_monitor.evaluate`) |

## Layers

1. **Patterns** (`rules.py`, `patterns.py`, `normalize.py`): run instantly on every message, with no network call. Text is normalised first so tricks like "k i l l", "st00pid", "f*ck", 🔪 and full-width letters are caught. The established V1 pattern library also runs. A pattern can **block** only for near-certain phrases (threats, grooming, sexual content to a child); anything else only flags.
2. **Claude Haiku 5.5** (`classifier.py`): checks every message and returns structured JSON with the decision, severity, categories, distress and self-harm signals, a confidence score, a one-line explanation and a calmer rewrite. The long instructions are prompt-cached.
3. **Claude Sonnet 5.5**: a second opinion, used only when Haiku wants to block, is unsure (confidence below 0.7), refuses, or disagrees with a pattern block. It has server-side refusal fallback.

## How the layers combine (`engine.py`)

- **Pattern blocks:** a pattern block stands unless Sonnet confidently disagrees. Even then the message is held for rewording, never delivered as written. For co-parent messages the 202 says `can_send_anyway: false`, and a resend of the same text ("send anyway", or skipping the 202) is refused with `aria_held_for_rewording`.
- **Pattern false alarms:** Claude clears mild pattern hits, such as "shoot me a text".
- **Children:** a child is never blocked for distress. The message is delivered and the parents are alerted.
- **Parent self-harm:** if a parent hints at self-harm, they are offered support, including the 988 line.
- **Strict families:** a rewrite-level message from an adult to a child is blocked.
- **Refusals:** if a model refuses to read a message, that is treated as a warning:
  - adult → child: blocked;
  - child: delivered, and the parents are alerted;
  - parent ↔ parent: held for rewording.
- **Free plan:** the AI runs only when patterns flag a message or it is 40+ words, the same rule as before, and there are no rewrites.

## When the AI is unavailable (outage, no credit, timeout)

| Direction | Behaviour |
|---|---|
| parent ↔ parent | patterns decide. A clean message is delivered and logged as unreviewed (`aria_events`, `text_unreviewed`); a flagged one gets the rewrite screen with `analysis_degraded: true`; a pattern block is blocked |
| adult → child | **held, not delivered** (HTTP 503 `message_held_for_check`, `Retry-After: 60`), unless patterns block it |
| child → anyone | delivered; distress patterns still alert parents |
| calls | the monitor's existing rules: Circle calls pause (fail closed), parent calls log the gap |

## Cost

| Model | Use | Price per million tokens |
|---|---|---|
| Haiku 5.5 | every message | $0.10 in / $0.50 out |
| Sonnet 5.5 | the few hard calls | $2 in / $10 out |

`docs/aria-audit/run_aria3.py` prints the measured cost per 1,000 messages.

Each review logs its decision, categories, latency and token usage (`[ARIA3]` log lines), never the message text.

## Turning it on

1. Add a funded Anthropic API key as **`ARIA_ANTHROPIC_API_KEY`**:
   - locally: `backend/.env`;
   - Render: `commonground-api-east`, then Environment.

   ARIA falls back to `ANTHROPIC_API_KEY` if this is unset.
2. Run the live audit locally: `cd backend && PYTHONPATH=. python ../../docs/aria-audit/run_aria3.py`.
3. Set **`ARIA3_ENABLED=true`** in Render (that redeploys).

To turn it off again, set `ARIA3_ENABLED=false`. The previous pipelines (V2 for parents, the hybrid child-chat monitor, the call-monitor check) are still in the code and take over. The child-chat monitor holds an adult's message to a child that its AI could not check, just as ARIA 3 does, so switching ARIA 3 off never lets such a message through unchecked.

Tests and the KidSpace proof suite run without an AI key: `ARIA3_TEST_STUB=true` makes ARIA 3 answer "allow" without calling Claude, and act as if Claude is down for a message containing `[aria-test:offline]`. The backend refuses to start with it unless `ENVIRONMENT` is `development` or `test`.

Settings: `ARIA3_FAST_MODEL`, `ARIA3_CHECK_MODEL`, `ARIA3_FAST_TIMEOUT_S` (8), `ARIA3_CHECK_TIMEOUT_S` (15), `ARIA3_ESCALATE_BELOW_CONFIDENCE` (0.7).
