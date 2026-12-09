<!-- Draft for counsel review. Not legal advice. -->

# COPPA Compliance Checklist

> **Draft for counsel review.** Prepared 4 December 2026 at the end of the COPPA compliance wave.
> Maps each requirement of the COPPA Rule (16 CFR Part 312, as amended in 2025) to where CommonGround meets it, and lists what the owner and counsel must still do.
> Items marked **(wave)** were built by other branches in this wave (`coppa/consent`, `coppa/data-rights`, `coppa/hardening`, `coppa/telemetry`). Confirm each is merged before launch.

Status key: **Done** = in product. Done (PR #68) = done in this wave, confirm merged. **Owner** = needs an owner or counsel action. **Gap** = not done.

## 1. Notice

| Requirement | Where | Status |
|---|---|---|
| Online notice: operator name, address, phone or email (312.4(d)(1)) | Privacy Policy, "Who we are" and "Children's Privacy (COPPA)" (`frontend/app/(marketing)/legal/privacy/_content.tsx`); constants in `privacy/_data.ts` | Done: operator is SimpleTech Systems, 6111 S Gramercy Pl, Los Angeles, CA 90047 (`_data.ts`) |
| What information is collected from children, how used, disclosure practices (312.4(d)(2)) | Privacy Policy COPPA section; `/legal/children` | Done |
| Identities or categories of third parties that receive children's data, and their purposes (312.4(d)(3), amended) | Privacy Policy subprocessor table; `docs/legal/SUBPROCESSORS.md` | Done |
| Parent can consent to collection without consenting to third-party disclosure (312.4(d)(3)) | Privacy Policy states no disclosure beyond service providers; separate consent would be required if that changes | Done (no third-party disclosure) |
| Data retention policy in the online notice (312.10, amended) | Privacy Policy "Data retention" table; `docs/legal/DATA_RETENTION_POLICY.md` | Done |
| Parental rights described (312.4(d)(4)) | Privacy Policy "Your rights as a parent"; `/legal/children` "Your controls" | Done |
| Link to notice on home page and wherever children's data is collected (312.4(d)) | Footer Legal column links Privacy Policy and Children's Privacy (`frontend/components/marketing/marketing-footer.tsx`) | Done: footer, and the consent notice shown before KidSpace setup (`components/consent/consent-notice.tsx`) |
| Direct notice to parent before collecting (312.4(b), (c)) | Consent flow (wave, `coppa/consent`) | Done (PR #68) |

## 2. Verifiable parental consent

| Requirement | Where | Status |
|---|---|---|
| Consent before any collection from a child (312.5(a)) | KidSpace locked until consent; server-side gate on child sign-in and child endpoints (wave, `coppa/consent`) | Done (PR #68) |
| Verification method reasonably calculated to ensure the consenter is the parent (312.5(b)) | Card verification through Stripe (wave, `coppa/consent`). Approved method: monetary transaction with notice to the account holder | Done (PR #68). **Owner/counsel**: confirm the exact Stripe flow (charge and refund vs. authorisation) meets 312.5(b)(2)(ii) |
| No child self-registration | Children have no sign-up path; parents create child profiles (`backend/app/api/v1/endpoints/children.py`); Terms "Children and KidSpace" | Done |
| Separate consent for disclosure to third parties (312.5(a)(2), amended) | Not needed today (no third-party disclosure) | Done; revisit if that changes |
| Material change → new consent | Privacy Policy "Changes to this section" | Done (policy); engineering must re-prompt on change |

## 3. Parental rights

| Requirement | Where | Status |
|---|---|---|
| Review the child's information (312.6(a)(1)–(2)) | In-app review (wave, `coppa/data-rights`) | Done (PR #68) |
| Refuse further use, require deletion (312.6(a)(2)) | Delete child data and withdraw consent in app (wave, `coppa/data-rights`) | Done (PR #68) |
| Verify requester is the parent (312.6(a)(3)) | Requests only through the parent's signed-in account, or by email with family-file check | Done (policy); **Owner**: write the email verification script for support |
| Response time | 5 business days to acknowledge, 30 days to complete | Done (policy) |

## 4. Confidentiality, security and integrity (312.8)

| Requirement | Where | Status |
|---|---|---|
| Written information security program (312.8(b), amended) | `docs/legal/INFORMATION_SECURITY_PROGRAM.md` | Done (draft) |
| Designated coordinator | Program section 2 | **Owner**: name the coordinator and backup |
| Yearly risk assessment | Program section 3 | **Owner**: file first assessment under `docs/legal/risk-assessments/` |
| Safeguards, testing, yearly review | Program sections 4, 5, 10 | Done; **Owner**: schedule penetration test |
| Vendors that receive children's data must protect it; written assurances (312.8(a)) | `SUBPROCESSORS.md` vendor requirements | **Owner**: sign DPAs (below) |
| Field-level encryption of sensitive child fields | (wave, `coppa/hardening`) | Done (PR #68). The Privacy Policy already states it; confirm merged before publishing |

## 5. Retention and deletion (312.10)

| Requirement | Where | Status |
|---|---|---|
| Keep only as long as reasonably necessary; written retention policy | `docs/legal/DATA_RETENTION_POLICY.md` | Done |
| Deletion jobs that enforce the schedule | (wave, `coppa/data-rights`) | Done (PR #68). Values must match the policy table exactly |
| Recordings deleted from Daily after copying; recordings only when flagged or court-required | (wave) | Done (PR #68) |
| Complete child-data deletion, including storage files and vendors | (wave, `coppa/data-rights`) | Done (PR #68) |

## 6. Data minimisation and third-party tracking

| Requirement | Where | Status |
|---|---|---|
| Don't condition participation on more data than needed (312.7) | KidSpace collects display name, avatar, PIN, and activity only (Privacy Policy list) | Done |
| No behavioural advertising or tracking of children; no persistent identifiers for those purposes | No GA on child screens; no Sentry replay or IP on child screens; no child ID to Mux; backend Sentry `send_default_pii` off (wave, `coppa/telemetry`) | Done (PR #68) |
| Photo location data stripped | (wave, `coppa/hardening`) | Done (PR #68) |
| Unauthenticated device-setup lookup no longer exposes child's name | (wave, `coppa/hardening`) | Done (PR #68) |
| Circle contacts are adults approved by the parent(s), honouring both-parents mode | Terms; (wave) | Done (PR #68) |

## 7. Owner and counsel actions before launch

1. **Operator details (done 2026-12-09):** SimpleTech Systems, 6111 S Gramercy Pl, Los Angeles, CA 90047, set in `frontend/app/(marketing)/legal/privacy/_data.ts` and `docs/legal/*.md`. Counsel to confirm this is the correct legal entity (the Terms used to say "CommonGround, Inc., Los Angeles, CA").
2. **Sign DPAs with no-training terms** with every vendor in `SUBPROCESSORS.md`. Priority: Anthropic, Deepgram, Daily.co, Supabase, Mux, Sentry, Stripe. For Anthropic, request zero data retention if available. For Deepgram, confirm the audio storage and retention period in the DPA (we already send `mip_opt_out=true` on every request).
3. **Choose a COPPA Safe Harbor program** (for example kidSAFE Seal, PRIVO, iKeepSafe, CARU) and apply. kidSAFE also checks the items above.
4. **Counsel review** of: Privacy Policy, `/legal/children`, Terms "Children and KidSpace", the Circle call notice (version `2026-12-04-1`), `SUPERVISED_CALLS_CONSENT_DRAFT.md`, the 7-year co-parent retention period, and the Stripe consent method.
5. **Name the Information Security Coordinator** and backup; run the first risk assessment.
6. **State laws:** counsel to check state children's privacy and age-appropriate-design laws for the states we launch in, and call-recording consent rules (two-party consent states) for Circle and supervised calls.
7. **Supervised-visit transcripts:** the retention schedule covers flagged transcripts (12 months). Supervised-visit reports keep every transcript line in an append-only log; decide whether they follow the co-parent record rule or a shorter period, and add a row.
8. **Audit-log retention:** set a period for `audit_logs` and add it to the retention policy.

## 8. Other pages to align

Resolved in PR #68: the "AES-256" claims were removed from the security page, FAQ and privacy guide (deletion is now stated as 30 days); the help-chat prompt now forbids naming ciphers; `request_account_deletion` imports `app.services.email`.

## 9. Added after the compliance release (PR #69, 4 December 2026)

| Feature | Children's data involved | Status |
|---|---|---|
| Plans | KidSpace and Circle need a paid plan; a downgrade pauses child sign-in and deletes nothing | Done. Deletion still follows the retention schedule and parent requests |
| Child wellbeing signal | Category only (distress, hurt, secrecy, help), never words or audio; on-device recognition only; off when the browser cannot guarantee it | Done. **Counsel**: review the privacy-policy line (marked draft in `privacy/_data.ts`) |
| Parent alerts and "End call now" | No content in alerts | Done |
| Per-family ARIA settings | None (parent preferences) | Done |
| Weekly ARIA digest | Counts and categories only | Done |
| Call windows | None about the child beyond existing custody data | Done |
| Goodnight calls | Call details kept 90 days; never recorded; no outside contacts | Done; in retention policy and the child-data registry |
| Time together history | Reads existing call records; shown for 90 days; nothing new stored | Done |

**Owner**: decide whether the wellbeing signal ships on by default (current: on unless both parents turn it off).
