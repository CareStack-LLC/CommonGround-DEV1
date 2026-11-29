# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: co-parents in conflict.** Separated or divorced parents, often stressed, sometimes in high-conflict or domestic-violence situations, coordinating children, money and schedules with someone they find hard to talk to. Mostly on a phone, often in short bursts (before a handoff, after a difficult message). When needs conflict, design for this person first.
- **Children 3–12 (KidSpace).** Signed in on a shared family tablet with a picture and PIN; video calls, games, books and videos with each parent and approved contacts. Many can't read fluently yet.
- **Legal professionals.** Attorneys, mediators, GALs and court staff reviewing records, compliance and exports through the professional and court portals.
- **Circle contacts.** Grandparents and other approved adults who call or message the children.

## Product Purpose

Make co-parenting calmer and fairer for the children's sake: keep communication civil, keep the schedule and money straight without negotiation, and give children a safe place to stay close to both parents. Success is fewer conflicts, fewer missed handoffs and disputes, and children who see both parents regularly.

## Positioning

- **Calm by design.** ARIA reviews messages before they're sent, suggests calmer wording, and blocks threats; every message is kept as a court-ready record.
- **A schedule that runs itself.** Parents import their court order or build an agreement once; the calendar, handoffs, reminders and custody-day records follow automatically, including holidays, swaps and missed handoffs.
- **A real space for kids.** KidSpace gives children safe calls, play-together games, books and videos with both parents, with parent controls and AI-supervised visits when a court or the parents require them.

## Operating Context

- Parents check the schedule and message on phones, often right before or after a handoff; GPS check-in happens at the handoff location.
- Messages, handoffs, custody days, payments and supervised-visit reports may be exported for court; nothing a parent sends can be deleted.
- Children use KidSpace on a tablet a parent set up with a one-time code; a parent may or may not be nearby.
- Professionals use desktop browsers and print/export PDFs.

## Capabilities and Constraints

- Messaging with ARIA moderation (strict mode, DV sensitivity), delivery/read receipts, immutable record.
- Agreements (builder, ARIA-assisted, court-order import), schedule engine (patterns, holidays, seasons, swaps), custody tracker (planned vs actual overnights), GPS/manual handoff check-in, private calendar feed.
- ClearFund shared expenses with approval, Stripe payments and payouts; child wallets.
- KidSpace: picture+PIN sign-in, video calls (Daily.co), play-together games, books and videos (age-filtered, captions), screen-time budgets, SOS button.
- AI-supervised visits in client-relay mode (warn → pause → end, hash-chained report).
- Many behaviours are rolled out per family with feature flags.
- Dark mode is currently off app-wide (`lib/theme.ts`); re-enable only per surface after contrast checks.
- Terminology: "the other parent", "handoff" (UI) / exchange (code), "KidSpace" (child product name; not KidComs or My Circle in child-facing UI), "ARIA".

## Brand Commitments

- Name: CommonGround. Logo, palette and BrandIcon set in `docs/brand/` and `public/brand/`.
- Palette hues sage, slate, amber stay; text and buttons use the AA-safe shades (`--cg-sage` #1C735B, `--cg-amber` #A04A0A), bright hues only for decoration or dark surfaces.
- Light brand; the glass/dark marketing redesign was rejected. No glassmorphism.
- Voice: calm, plain, neutral, child-first; 8th-grade reading level; never takes sides; gender-neutral ("the other parent", never Mom/Dad by default). KidSpace uses a warmer, simpler voice for children. See `docs/brand/BRAND_GUIDE.md` and `docs/brand/COPY_PLAYBOOK.md`.
- Fonts: Fraunces (headings), Atkinson Hyperlegible Next (body and UI), Andika (KidSpace), DM Mono (numbers and codes). Use the CSS variables `--font-serif`, `--font-sans`, `--font-kid-body`, `--font-kid-heading`, `--font-mono`; never hard-code font names.

## Evidence on Hand

- Marketing imagery: multicultural Higgsfield-generated family photos (`public/`), brand book PDF.
- No real customer testimonials or usage statistics; the marketing site uses an honest pilot band. Do not invent testimonials, customer counts, or outcome statistics.

## Product Principles

1. **De-escalate.** Every screen should lower the temperature: neutral wording, no blame, no scorekeeping between parents.
2. **Child first.** When a choice affects children, protect their safety and their relationship with both parents.
3. **Set it up once.** Parents shouldn't have to re-enter or renegotiate what an agreement or court order already says.
4. **The record is sacred.** What happened (messages, handoffs, payments, visits) is kept faithfully and can't be quietly changed.
5. **Honest about limits.** Say plainly what the system can't verify (e.g. unverified check-ins, client-relay supervision).

## Accessibility & Inclusion

- Target WCAG 2.1 AA across the product (ADA), 2.2 AA where practical (target size, accessible authentication).
- Children and stressed adults: large targets, plain language, no time pressure without a way to extend, no colour-only meaning.
- Many users are on low-end phones and spotty connections.
