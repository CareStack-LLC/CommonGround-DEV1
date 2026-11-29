# CommonGround — Brand Guide

**Version 2.0 · November 2026 · Living source of truth**

> **Design philosophy:** *Quietly modern. Emotionally safe. Court-credible.*

CommonGround is an AI-powered co-parenting operating system. Our users arrive
stressed, often mid-conflict, and sometimes afraid. Every visual decision exists
to lower the temperature: warm over cold, calm over loud, human over corporate.
Nothing decorative — every color, every image, every icon has a job.

This document is the canonical reference. The values here are mirrored in code:

| Concern | Source of truth in the app |
|---|---|
| Colors (light + dark) | `frontend/app/globals.css` `:root` / `.dark` |
| Design tokens (TS) | `frontend/lib/design-tokens.ts` |
| Fonts | `frontend/app/layout.tsx` (`next/font/google`) |
| Design system summary | `frontend/DESIGN.md` |
| Voice & copy | `docs/brand/COPY_PLAYBOOK.md` |
| Logo | `frontend/app/icon.svg` |
| Custom icon set | `frontend/public/brand/icons/` + `index.json` |
| Live style guide | `/brand` route (in-app) |
| Report / email brand CSS | `backend/app/templates/reports/base/_brand.css` |

If this guide and the code ever disagree, **the code wins** — then fix this guide.

---

## 1. The Logo

Our mark is a family, told in three moves:

- **Two parents** — a bright-sage head (left) and a slate-blue head (right), each with
  a soft smile curve. Different colors, equal weight. Neither parent is primary.
- **A golden arch** — rising between them. It is the bridge, the shared roof, the
  thing they build together. Gold is always the child's color, so the arch is the
  child held up by both.
- **The child** — a gold circle with its own smile, centered and below, supported
  by everything above it.

The mark reads as *two people, held together by what they're raising*. It is the
seed of the entire visual language: **rounded heads, smile curves, and the gold
arch recur throughout the icon set.**

### Files

| Asset | Path | Use |
|---|---|---|
| Primary app icon (SVG) | `frontend/app/icon.svg` | Favicon, PWA, source of truth |
| iOS home-screen icon | `frontend/app/apple-icon.png` (180×180) | Apple touch icon |
| Mono glyph (icon set) | `frontend/public/brand/icons/logo-glyph.svg` | Inline UI, loaders, badges |
| Email header (light) | `backend/scripts/email-assets/logo-header.svg` | Transactional email |
| Email logo (navy) | `backend/scripts/email-assets/logo-email-navy.svg` | Dark email headers |

### Clear space & minimum size

- **Clear space:** keep padding of at least the height of one parent-head (≈ ¼ of
  the mark) on all sides. Nothing crowds the family.
- **Minimum size:** 24 px for the glyph, 32 px for the full rounded-square icon.
  Below that the arch and smiles stop reading — use `logo-glyph` (heavier strokes).
- **Rounded-square container:** the app icon sits on soft white `#F4F8F7` in a
  `rx=120/512` (≈ 23%) rounded square. Never place the icon on a busy photo without
  this container.

### Don'ts

- ❌ Don't recolor the parents to the same hue — the two-tone *is* the meaning.
- ❌ Don't make the arch or child anything but Lantern Gold `#F5A623`. The logo
  keeps the bright hues: it is decoration, not text.
- ❌ Don't add gradients, bevels, drop shadows, or glassmorphism. (The dark/glass
  redesign was explicitly rejected — we are a **light** brand.)
- ❌ Don't rotate, skew, or outline the mark.
- ❌ Don't stretch — scale uniformly only.

---

## 2. Color

Colors are **semantic, not decorative**. Every hue means something: sage means
"go / yours", slate means information, amber means "needs attention" (never "the
other parent is wrong"). Soft off-white backgrounds reduce glare for tired,
anxious readers.

**WCAG 2.1 AA is the floor.** That splits the palette in two:

- **AA shades** carry every word, link and button fill on a light surface.
- **Bright hues** are decoration only: the logo, illustration, charts, and dark
  surfaces. They never carry text on white and never sit behind white text.

### 2.1 Text & button colours (AA)

| Token | Hex | Name | Use | Contrast |
|---|---|---|---|---|
| `--primary` / `--cg-sage` | `#1C735B` | **Kitchen-Table Sage** | Primary buttons, links, active states, "yours" | White on it ≈ 5.8:1 |
| `--cg-sage-dark` | `#16614C` | Deep Sage | Hover / pressed primary | |
| `--cg-sage-deep` | `#1B5544` | Sage Deep | Sage text on sage washes | |
| `--secondary` / `--cg-slate` | `#2D6A8F` | **Harbour Slate** | Information, secondary links, charts | AA with white |
| `--cg-amber` | `#A04A0A` | **Ember Amber** | Warnings, "needs attention", recommended plan | Text-safe on white |
| `--cg-amber-dark` | `#7F3A0C` | Amber Dark | Amber hover, amber text on amber wash | |
| `--foreground` | `#1E3A4A` | **Ink Navy** | All body and heading text | > 7:1 |
| `--muted-foreground` | `#4E6775` | Weathered Blue-Grey | Secondary text, meta, timestamps | ≈ 6:1 on white |

### 2.2 Bright hues (decoration only)

| Token | Hex | Name | Use |
|---|---|---|---|
| `--cg-sage-bright` | `#3DAA8A` | Bright Sage | Logo (Parent A), illustration, charts, dark surfaces |
| `--cg-amber-bright` | `#F5A623` | Lantern Gold | Logo arch and child, illustration, charts, dark surfaces |
| `--cg-slate-light` | `#4BA8C8` | Sky Blue | Charts, dark-surface accents |

**The Bright-Is-Decoration Rule.** On dark sections (navy, ink, call screens) add
`.surface-dark`. It swaps `--cg-sage` and `--cg-amber` back to the bright hues and
lightens `--muted-foreground`, so the same components stay legible on dark.

### 2.3 Surfaces & washes

| Token | Hex | Name | Use |
|---|---|---|---|
| `--background` / `--cg-sand` | `#F4F8F7` | Morning Mist | Page background |
| `--card` / `--cg-cream` | `#FFFFFF` | Card White | Cards, inputs |
| `--border` | `#D6ECE8` | Sea-Glass Border | Hairlines |
| `--cg-sage-subtle` | `#E8F4F0` | Sage Wash | Selected rows, success backgrounds |
| `--cg-slate-subtle` | `#E0EFF8` | Slate Wash | Info backgrounds |
| `--cg-amber-subtle` | `#FEF7ED` | Amber Wash | Warning backgrounds, KidSpace tiles |

### 2.4 Status colours

Status colour is **earned**, never used for emotion, and always paired with a word
or icon.

| Status | Fill / text | Wash | Meaning |
|---|---|---|---|
| Success | `--cg-sage` `#1C735B` | `#E8F4F0` | Verified, compliant, done |
| Warning | `--cg-amber` `#A04A0A` | `#FEF7ED` | Attention needed (amber, not alarm) |
| Error | `--cg-error` `#C53030` | `#FEE2E2` | System failures and safety only |
| Info | `--cg-slate` `#2D6A8F` | `#E0EFF8` | Neutral system message |

`--cg-success` (`#3DAA8A`) and `--cg-warning` (`#F5A623`) still exist for icons
and chart fills. Don't use them for text or behind white text; buttons use the
AA fills above.

**The No-Villain Colour Rule.** Never colour the other parent's actions red or
amber to imply fault.

### 2.5 ARIA Sentinel (message-heat) colours

ARIA's tone analysis uses a calm, non-punitive scale. These are indicator fills;
pair each with a label.

| Token | Hex | Signal |
|---|---|---|
| `--cg-heat` | `#F5A623` | Elevated tone |
| `--cg-heat-high` | `#C53030` | High-conflict language |
| `--cg-coaching` | `#2D6A8F` | Suggested rewrite / coaching |
| `--cg-legal` | `#C53030` | Legal-risk flag |

### 2.6 Portal accents

The app themes itself per audience (`.parent-portal`, `.professional-portal`,
`.child-portal`, `.court-portal`, `.superadmin-portal`). Same palette, reordered
emphasis:

| Portal | Primary | Character |
|---|---|---|
| **Parent** | Sage `#1C735B` | Soft, warm, safe |
| **Professional** | Harbour Slate `#2D6A8F` | Structured, credible |
| **Child (KidSpace)** | Sage + Amber Wash tiles | Warm, playful, inclusive |
| **Court** | Ink Navy `#1E3A4A` | Formal, precise |

### 2.7 Dark mode

Dark mode is supported but is **not** the brand's default face (marketing is
light-locked via `.marketing-light`). On dark, the bright hues return:

| Token | Light | Dark |
|---|---|---|
| Background | `#F4F8F7` | `#0D1B24` |
| Card | `#FFFFFF` | `#162530` |
| Primary | `#1C735B` | `#5BC4A0` |
| Secondary | `#2D6A8F` | `#4BA8C8` |
| Text | `#1E3A4A` | `#CBD8E0` |
| Muted text | `#4E6775` | `#7A9CAD` |

### 2.8 Accessibility checklist

- Text and button fills use the AA shades in 2.1. Never put text on, or white
  text over, a bright hue on a light surface.
- Don't rely on colour alone for status: always pair it with an icon or label.
- Focus rings are a solid 2px sage ring with an offset (a 20% tint measured
  1.2:1 against white and fails).

---

## 3. Typography

A soft, slightly old-fashioned serif gives headings warmth and gravity; a typeface
designed for low-vision readers carries every instruction, amount and time.
Fonts are self-hosted through `next/font/google` in `frontend/app/layout.tsx`.

| Role | Family | CSS var |
|---|---|---|
| **Display / headings** | **Fraunces** (variable, `SOFT` 50) | `--font-serif` |
| **Body / UI** | **Atkinson Hyperlegible Next** | `--font-sans` |
| **KidSpace** | **Andika** (letterforms for children learning to read) | `--font-kid-body`, `--font-kid-heading` |
| **Numbers / money / codes / times** | **DM Mono** | `--font-mono` |

**The Variable-Only Rule.** Components use the CSS variables, never a font name.

Fraunces is for headings and emotional or authoritative moments (hero headlines,
agreement titles, legal document headers). Card and dialog titles are sans.
Everything functional is Atkinson Hyperlegible Next.

### Hierarchy

| Role | Family | Size | Weight | Line height | Use |
|---|---|---|---|---|---|
| Display | Fraunces | 2.25–3.75rem (to 60px) | 400 | 1.08 | Marketing heroes only |
| Headline | Fraunces | 1.875–3rem (to 48px) | 400 | 1.2 | Section headings, page titles |
| Title | Atkinson | 1.25rem (20px) | 600 | 1.3 | Card and dialog titles |
| Body | Atkinson | 1rem app / 17px marketing | 400 | 1.6 | Max 65–75ch |
| Label | Atkinson | 0.875rem (14px) | 600 | 1.4 | Buttons, labels, chips. Sentence case |
| Kid body | Andika | 1.125rem (18px) | 400 | 1.5 | KidSpace |
| Mono | DM Mono | 0.875rem | 400 | | Amounts, codes, timestamps |

Heading letter-spacing: `-0.02em`.

**The 16px Floor Rule.** Nothing a parent or child must read is smaller than
14px; KidSpace body is 18px.

---

## 4. Iconography

Two tiers:

1. **Lucide React** — generic UI (chevrons, close, search, etc.). Keep as-is,
   stroke-based, inherits `currentColor`. Don't recolor into the brand palette.
2. **CommonGround brand icons** — our custom duotone feature set in
   `frontend/public/brand/icons/`, catalogued in `index.json` and rendered via
   `<BrandIcon name="…" />` (`components/brand/brand-icon.tsx`). Use these for
   **features, portals, and hero moments** — anywhere the icon should feel like
   *us*.

### Brand-icon construction rules

- **Grid:** `viewBox="0 0 32 32"`, ~4px padding (24px live area).
- **Stroke:** 2px (1.6–1.9 for accents), `round` caps and joins — echoes the logo.
- **Duotone:** bright sage `#3DAA8A` structure, Lantern Gold `#F5A623` for the meaningful accent
  (the "child"/focus element), ocean blue `#2D6A8F` for the second party.
- **Motifs:** reuse the logo DNA — rounded heads, smile curves, and the **gold
  arch** (see `timebridge`, `exchange`, `parents`).
- **Self-contained hex** so icons render identically as `<img>`, inline, in email,
  and as favicons — no dependence on CSS variables.

### The set (30 icons)

- **Brand:** logo-glyph · parents · child · mycircle · heart · handshake
- **Features:** aria · timebridge · clearfund · kidcoms · kidspace · safespace ·
  freshstart · agreement · exchange · familyfile · schedule · custody · wallet
- **Portals:** professional · court · compliance · export
- **UI:** messages · video-call · checkin · notifications · settings · security ·
  privacy

---

## 5. Imagery

Photography is how we prove the promise: *real, diverse families, actually okay.*

### Principles

- **Real & multicultural.** Diverse ages, ethnicities, and family shapes across
  the set — dads, moms, grandparents, blended families. Representation is
  deliberate, never tokenized.
- **Warm natural light.** Soft daylight, golden-hour warmth. Film-like grading
  that leans into teal-green shadows and warm highlights — matches the palette.
- **Candid, not stock-posed.** Genuine moments — a laugh, a piggyback, a quiet
  relieved exhale. Avoid staring-at-camera handshake-stock energy.
- **Hopeful & calm.** We show the *after*: coordination handled, energy back on
  the kids. No conflict imagery, no courtroom drama, no crying.
- **Light-locked.** Bright and airy. No dark, moody, or glassmorphic treatments.
- **Clean.** No text baked into photos, no logos, no UI screenshots faked by AI.

### Production — Higgsfield

Marketing imagery is generated with **Higgsfield (GPT Image 2)**. Keep the shared
style suffix for cohesion:

> *Natural candid lifestyle photography, warm soft natural daylight, gentle
> film-like color grading with calm teal-green and warm golden tones, shallow
> depth of field, authentic and emotionally warm, hopeful reassuring mood, real
> diverse multicultural people, clean and airy, no text, no watermark, no logos,
> photorealistic.*

Aspect ratios: 16:9 for heroes/steps, 4:3 for feature/portrait cards. Export ~1600px
wide JPG (~250–350 KB) to match the existing `cg_*` set. Store marketing photos in
`frontend/public/images/marketing/` and blog in `frontend/public/images/blog/`.

### Do / Don't

| ✅ Do | ❌ Don't |
|---|---|
| Diverse real families, candid warmth | Generic smiling-stock, all one demographic |
| Soft daylight, teal/gold grade | Cold blue, harsh flash, heavy vignettes |
| Show the calm "after" | Show conflict, tears, courtrooms |
| Fill empty states with a hopeful image | Fake a product UI screenshot with AI (gibberish text) |

---

## 6. Voice

The full rules are in [COPY_PLAYBOOK.md](./COPY_PLAYBOOK.md). The summary: we help
by **lowering the temperature and showing the next step**, not by hyping.

| Trait | Means | Sounds like |
|---|---|---|
| **Calm** | Even tone, no alarm unless truly urgent | "The handoff was marked missed." |
| **Plain** | 8th-grade reading level, short sentences | "We couldn't save this. Try again." |
| **Neutral** | Never takes a side or keeps score | "The other parent hasn't replied yet." |
| **Child-first** | When it touches the kids, say so | "This helps keep pickups predictable for Maya." |

- **Gender-neutral:** "you" and "the other parent", or the parent's name.
- **Buttons:** verb + object ("Approve expense"), never "Submit" or "Click here".
- **Errors:** what happened, then what to do. No "Oops", no codes, no blame.
- **Honest about limits:** never call a check-in "verified" unless GPS confirmed it.
- **Money:** show who pays what before anyone pays; "Paid" only when Stripe confirmed it.
- **KidSpace:** 1–6 words a line, a picture with every label, never shame or scare.
- **Marketing proof:** never invent statistics, user counts, outcomes or testimonials.
- **Avoid:** seamless, empower, unlock, battle, ex, visitation (unless quoting), fake urgency.

---

## 7. Motion

- Purposeful, never playful-for-its-own-sake. Motion *explains a state change*.
- Durations: fast `150ms` · normal `200ms` · slow `300ms`.
- Easing: `cubic-bezier(0.4, 0, 0.2, 1)`.
- Slow the user down on sensitive/irreversible actions.
- Always honor `prefers-reduced-motion`.

---

## 8. Radius, elevation, spacing

- **Radius:** inputs `12px`, cards and app buttons `16px` (`--radius`), kid tiles
  `24px`, marketing CTAs and chips `9999px`. Soft, never sharp.
- **Shadows:** whisper-soft only — `card: 0 1px 3px rgb(0 0 0 / 0.04)`. No hard or
  colored drop shadows.
- **Spacing:** 4px base scale (4·8·12·16·24·32·48·64·80). Be generous — whitespace
  is calming.

---

*Maintained alongside the code. Update this file whenever `globals.css`,
`design-tokens.ts`, the logo, or the icon set change.*
