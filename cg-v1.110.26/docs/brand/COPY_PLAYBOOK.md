# CommonGround — Voice & Copy Playbook

**Companion to [BRAND_GUIDE.md](./BRAND_GUIDE.md) and `frontend/PRODUCT.md`.
Governs every word a person reads: marketing, product UI, notifications, emails,
ARIA, and KidSpace.**

Our reader is a stressed, often frightened parent, a child, or a busy
professional. We help by **lowering the temperature and showing the next step**,
not by hyping. Clearer, more specific, less friction. Never louder, never
pushy, never fake.

---

## 1. The voice: calm, plain, neutral

| Trait | Means | Sounds like | Never sounds like |
|---|---|---|---|
| **Calm** | Even tone, no alarm unless something is truly urgent | "The handoff was marked missed." | "Uh oh! You missed it!" |
| **Plain** | 8th-grade reading level, short sentences, common words | "We couldn't save this. Try again." | "An unexpected error occurred while persisting your data." |
| **Neutral** | Never takes a side, never keeps score between parents | "The other parent hasn't replied yet." | "Still waiting on them… again." |
| **Child-first** | When it touches the kids, say so | "This helps keep pickups predictable for Maya." | "Win your custody case." |

**Gender-neutral by default.** "You" and "the other parent", or the parent's
name. Never "Mom"/"Dad" unless that is the label the family chose.

**Honest about limits.** If the system can't verify something, say so in the UI:
"Checked in without location", "Supervision ran on this device's connection".
Never describe a check-in as "verified" unless GPS confirmed it.

## 2. Product UI patterns

### Buttons and links
- Verb + object: **Send message**, **Approve expense**, **Check in**, **Add child**.
- Never "Submit", "OK", "Click here", "Learn more" when a specific verb exists.
- Destructive actions name the consequence: **Cancel this handoff**, not **Yes**.

### Errors
Formula: **what happened → what to do.** No blame, no codes, no "Oops".
- ✅ "We couldn't load your messages. Check your connection and try again."
- ✅ "That PIN didn't match. You have 3 tries left."
- ❌ "Oops! Something went wrong." · ❌ "Error 500" · ❌ "Invalid input"
- Field errors sit under the field and say how to fix it: "Enter an amount above $0."

### Empty states
Say what will appear here, then the first action.
- ✅ "No expenses yet. When you or the other parent add one, it shows up here." **Add an expense**
- ❌ "Nothing to see here! 🎉"

### Loading
Name the thing: "Loading your schedule…". Never a bare "Loading…" on a full page.

### Confirmations and success
Short and factual: "Message sent." · "Expense approved. The other parent was notified."
No exclamation marks except in KidSpace.

### Money (ClearFund)
- Always show who pays what, in dollars, before anyone pays: "You pay $42.50 · The other parent pays $42.50".
- "Paid" only when Stripe confirmed it. Self-reported payments say "Marked as paid — waiting for the other parent to confirm".
- Never moralise about money ("You still owe…"). Use "Outstanding: $40".

### Handoffs and schedule
- UI says **handoff**; code says exchange. Never "drop-off battle", "visitation" (unless quoting a court order).
- Times always include the day and the family's time zone when it differs from the reader's: "Friday 5:00 PM (Pacific)".
- Missed or late: state the fact, no judgment. "Checked in 25 min after the window closed."

### ARIA (message coaching)
- ARIA suggests; the parent decides. "ARIA suggests a calmer way to say this." Never "ARIA blocked your hostile message".
- When a message is blocked: say why in one plain line and what is still possible. "This message includes a threat, so it can't be sent. You can rewrite it."
- Never quote the other parent's words back in a coaching tip.

### Notifications (push, email, lock screen)
- No message content on the lock screen: "New message from the other parent".
- Reminders lead with the time: "Handoff tomorrow at 5:00 PM at Lincoln Park."

### Supervised visits
- Warnings to the parent are private and specific: "Please keep the conversation away from the court case."
- What the child sees is calm and never blames the parent: "Let's take a little break. The call will be right back."

## 3. KidSpace voice (ages 3–12)

Warmer and simpler than the parent voice, still never babyish.
- 1–6 words per line where possible. Many readers can't read yet: pair every label with an icon or picture.
- Speak to the child as "you"; name the parent the way the family labels them.
- Exclamation marks are fine, one at a time: "Your call is ready!"
- Never shame or scare: "Time's up for today. See you tomorrow!" not "You used too much screen time."
- Never suggest the child picks a side, keeps a secret from a parent, or reports on a parent's home.
- SOS and safety copy is plain, not playful: "Need help? Tap here to tell a grown-up."

## 4. Professional & court surfaces

Formal-plain. Full dates ("March 4, 2026"), exact counts, no adjectives on
evidence ("12 messages flagged", never "a concerning number of messages").
Exports describe what the record is, not what it proves.

---

## 5. Marketing

### The one-line test
Every hero must let the reader answer three questions in five seconds:
**What is this? What do I get? What do I do next?**

### Headlines
- Lead with the outcome or the tension, not the tool. "Co-parent without the fight" beats "AI-powered messaging."
- Keep ownable lines (e.g. *"The calm way to co-parent"*). Don't churn strong equity for novelty.
- One idea per headline. Payoff in the first four words. Specific > grand.

### Subheads
Formula: **outcome → how (named feature) → so-that.** ≤ 2 sentences.
> *You handle your kids. CommonGround handles the coordination — messaging,
> schedules, and expenses — and quietly keeps a court-ready record of all of it.*

### CTAs
- Action + outcome + low risk: "Start free — no card needed".
- Replace "Learn more" with the real next step: *See plans & pricing, Try the ARIA demo.*
- One primary CTA per section; repeat it at hero, mid-page and end.
- Risk-reversal microcopy beside the button: *Free plan · No credit card · Cancel anytime.*

### Proof (honesty is non-negotiable)
- Concrete mechanisms over adjectives: "SHA-256 verified exports", "every message timestamped".
- **Never invent statistics, user counts, outcomes, or testimonials.** Don't add named quotes or families. Flag, don't invent.
- Only claim what the product enforces today. Check with engineering before describing safety features (supervision, moderation, age filters).

### Page structure
Hero → problem → relief → how it works (3 steps) → proof/trust → pricing → FAQ → close.

---

## 6. Word list

| ✅ Use | ❌ Avoid |
|---|---|
| you, the other parent, your kids, calm, record, court-ready, free | leverage, seamless, revolutionary, best-in-class, empower, unlock |
| specific verbs: rewrites, splits, logs, reminds, checks in | vague verbs: enables, facilitates, streamlines |
| handoff, schedule, expense, agreement | visitation (unless quoting), battle, ex, deadbeat, win |
| "Something didn't work" | "Oops!", "Uh oh!", "Whoops" |
| honest scarcity ("early access") | fake urgency ("only 3 spots left!") |

## 7. Feature glossary (exact names)

**ARIA** (message coaching) · **ClearFund** (shared expenses) · **KidSpace**
(the children's space: calls, games, books, videos — the only child-facing name;
never KidComs or My Circle in UI) · **Circle** (approved contacts) · **GPS
check-in** (handoff check-in; say "silent handoff" only alongside "one-tap GPS
check-in") · **Agreement Builder** · **Court-order import** · **Custody
tracker** · **Supervised visits** · **Court-ready exports** · **Professional
portal**. First mention may add a 3–4 word gloss; after that, just the name.

---

*Sharpen, don't shout. If an edit makes a screen louder but less trustworthy,
it's wrong.*
