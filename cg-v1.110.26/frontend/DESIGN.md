---
name: CommonGround
description: The calm way to co-parent — a light, quiet, court-credible product for separated families.
colors:
  sage: "#1C735B"
  sage-dark: "#16614C"
  sage-deep: "#1B5544"
  sage-subtle: "#E8F4F0"
  sage-bright: "#3DAA8A"
  slate: "#2D6A8F"
  slate-subtle: "#E0EFF8"
  amber: "#A04A0A"
  amber-dark: "#7F3A0C"
  amber-subtle: "#FEF7ED"
  amber-bright: "#F5A623"
  ink-navy: "#1E3A4A"
  ink: "#0D1B24"
  muted-text: "#4E6775"
  mist-background: "#F4F8F7"
  card: "#FFFFFF"
  border: "#D6ECE8"
  error: "#C53030"
  error-subtle: "#FEE2E2"
typography:
  display:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "3.75rem"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.02em"
    fontVariation: "\"SOFT\" 50"
  headline:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "3rem"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Atkinson Hyperlegible Next, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  kid-body:
    fontFamily: "Andika, Atkinson Hyperlegible Next, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "DM Mono, SF Mono, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
rounded:
  sm: "12px"
  md: "16px"
  lg: "24px"
  full: "9999px"
spacing:
  element: "12px"
  card: "24px"
  section: "64px"
components:
  button-primary:
    backgroundColor: "{colors.sage}"
    textColor: "{colors.card}"
    rounded: "{rounded.full}"
    padding: "16px 32px"
  button-primary-hover:
    backgroundColor: "{colors.sage-dark}"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.sage}"
    rounded: "{rounded.full}"
    padding: "16px 28px"
  button-warning:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.card}"
    rounded: "{rounded.md}"
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.md}"
    padding: "24px"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.sm}"
    height: "44px"
  kid-tile:
    backgroundColor: "{colors.amber-subtle}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.lg}"
    padding: "24px"
---

# Design System: CommonGround

## Overview

**Creative North Star: "The Quiet Kitchen Table"**

The place two people who don't get along can still sit down and sort out the week for their kids. Nothing on screen raises its voice: light mist backgrounds, deep sage for the one action that matters, warm serif headings that feel human rather than corporate, and body text set for people reading on a phone at a handoff, tired and on edge.

Density is moderate in the app and generous on marketing pages. Colour does work, not decoration: sage means "go / yours", slate means information, amber means "needs attention" (never "the other parent is wrong"). The rejected glass/dark redesign is the anti-reference: no glassmorphism, no glowing gradients, no dark-by-default.

**Key Characteristics:**
- Light, flat surfaces; depth from tone and a hairline border, not shadow.
- One primary action per view, in sage.
- Fraunces for headings, Atkinson Hyperlegible Next for everything people must read, Andika in KidSpace.
- WCAG 2.1 AA as a floor: text and button colours are the dark AA shades; bright hues are decoration only.

## Colors

A calm teal-and-navy palette with one warm accent, tuned for contrast.

### Primary
- **Kitchen-Table Sage** (sage): primary buttons, links, active states, the "yours" colour. White on it is about 5.8:1.
- **Deep Sage** (sage-dark): hover and pressed primary.
- **Sage Wash** (sage-subtle): selected rows, trust strips, quiet highlight backgrounds.

### Secondary
- **Harbour Slate** (slate): informational accents, secondary charts, links on tinted surfaces.

### Tertiary
- **Ember Amber** (amber): warnings, "needs attention", the recommended plan. Text-safe on white.
- **Lantern Gold** (amber-bright) and **Bright Sage** (sage-bright): illustration, charts, dark surfaces only. Never text on white, never behind white text.

### Neutral
- **Ink Navy** (ink-navy): all body and heading text.
- **Weathered Blue-Grey** (muted-text): secondary text (6:1 on white).
- **Morning Mist** (mist-background): page background. **Card White** (card): cards and inputs. **Sea-Glass Border** (border): hairlines.

### Named Rules
**The Bright-Is-Decoration Rule.** `--cg-sage-bright` and `--cg-amber-bright` never carry text or sit behind white text on a light surface. On dark sections add `.surface-dark`, which swaps the bright hues back in.

**The No-Villain Colour Rule.** Red (error) is for system failures and safety only. Never colour the other parent's actions red or amber to imply fault.

## Typography

**Display Font:** Fraunces (with Georgia, serif), variable, `SOFT` 50 set globally
**Body Font:** Atkinson Hyperlegible Next (with system-ui)
**Kid Font:** Andika (with Atkinson Hyperlegible Next)
**Mono Font:** DM Mono — amounts, codes, timestamps

**Character:** A soft, slightly old-fashioned serif gives headings warmth and gravity; a typeface designed for low-vision readers carries every instruction, amount and time.

### Hierarchy
- **Display** (400, 2.25–3.75rem responsive, 1.08): marketing heroes only.
- **Headline** (400, 1.875–3rem, 1.2): section headings, page titles.
- **Title** (600, 1.25rem, 1.3): card titles, dialog titles. Sans, not serif.
- **Body** (400, 1rem / 17px marketing, 1.6): max 65–75ch.
- **Label** (600, 0.875rem): buttons, form labels, chips. Sentence case.

### Named Rules
**The Variable-Only Rule.** Use `var(--font-serif)`, `var(--font-sans)`, `var(--font-kid-body)`, `var(--font-kid-heading)`, `var(--font-mono)`. Never type a font name in a component.

**The 16px Floor Rule.** Nothing a parent or child must read is smaller than 14px; KidSpace body is 18px.

## Layout

Marketing sections use `max-w-6xl` with 24px gutters and 64–96px vertical rhythm, alternating Card White and Morning Mist bands. App pages use the portal shell, 16px gutters on phones. Story order on marketing pages: problem → relief → how → proof → price → objections → close, with the primary CTA repeated at hero, middle and end. Grids collapse to one column below 640px; nothing scrolls sideways at 320px.

## Elevation & Depth

Flat by default. Cards are separated by a 1px Sea-Glass Border and background tone. The only shadows are the portal's whisper scale (`--portal-shadow-sm` … `-xl`, sage-tinted, ≤ 12% opacity), for menus, dialogs and the active card.

**The No-Glass Rule.** No `backdrop-blur`, no translucent white-on-image panels, no glow.

## Shapes

Gently rounded: 12px for inputs, 16px for cards and buttons in the app, full pills for marketing CTAs and chips, 24px for kid tiles. Icons are lucide line icons or the 30-icon BrandIcon set, shown bare. No icon-in-a-tinted-tile decoration.

## Components

### Buttons
- **Shape:** pill (9999px) on marketing, 16px radius in the app; min height 44px.
- **Primary:** Kitchen-Table Sage, white label, verb + object ("Get early access", "Approve expense").
- **Hover / Focus:** Deep Sage on hover; solid 2px sage focus ring with offset.
- **Secondary:** white or transparent with sage text; never a second filled button beside the primary.
- **Success / Warning:** sage and Ember Amber fills (both AA with white).

### Cards / Containers
- **Corner Style:** 16px.
- **Background:** Card White on Morning Mist, or Morning Mist on Card White.
- **Border:** 1px `gray-200` / Sea-Glass.
- **Internal Padding:** 24px (28px on marketing).

### Inputs / Fields
- **Style:** white, 1px border, 12px radius, 44px tall, visible label above.
- **Focus:** sage ring. **Error:** message below the field with `role="alert"`, red text and an icon, never colour alone.

### Navigation
Marketing header: logo, five task-led links (How it works, Features, For kids, Pricing, For professionals), Sign in, one sage pill CTA. App: portal sidebar on desktop, bottom bar on phones.

### KidSpace tile
Warm and light: Amber Wash or white tiles, 24px radius, Andika labels paired with a picture, targets ≥ 64px.

## Do's and Don'ts

### Do:
- **Do** lead every marketing section with the reader's situation, then the relief, then the feature name.
- **Do** use the AA shades (`--cg-sage` #1C735B, `--cg-amber` #A04A0A, `--muted-foreground` #4E6775) for text and fills.
- **Do** keep one primary CTA per view and repeat it, not compete with it.
- **Do** pair every status colour with a word or icon.

### Don't:
- **Don't** use gradients, glassmorphism or backdrop-blur. The glass/dark redesign was rejected.
- **Don't** put white text on `--cg-sage-bright` or `--cg-amber-bright`.
- **Don't** use emoji as UI icons outside KidSpace.
- **Don't** hard-code font names or hex colours in components.
- **Don't** invent testimonials, counts, ratings or outcome statistics.
