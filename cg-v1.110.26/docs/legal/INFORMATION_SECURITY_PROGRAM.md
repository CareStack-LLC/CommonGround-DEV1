<!-- Draft for counsel review. Not legal advice. -->

# Written Information Security Program (Children's Data)

> **Draft for counsel review.** Prepared 4 December 2026.
> The amended COPPA Rule (16 CFR 312.8(b), in force from 2025) requires an operator to keep a **written** information security program for children's personal information, with a named coordinator, yearly risk assessments, safeguards that match the risks, regular testing, vendor oversight, and a yearly review. This document is that program. Every safeguard listed here points to the code that provides it. If a safeguard is not yet in place, it says so.

**Operator:** SimpleTech Systems, 6111 S Gramercy Pl, Los Angeles, CA 90047
**Security contact:** security@find-commonground.com (privacy questions: privacy@find-commonground.com)

## 1. Scope

Covers all personal information CommonGround holds about children under 13, and the systems and vendors that touch it:

- KidSpace (child screens under `frontend/app/my-circle/child/**`), KidComs calls, Circle contacts.
- Information parents enter about children (profile, health, school details in `backend/app/models/child.py`).
- The API (`backend/app`), the database and storage (Supabase), and every vendor in `SUBPROCESSORS.md`.

The same safeguards protect adult data; this program is written around the children's data because the law requires it.

## 2. Coordinator

| Role | Person | Responsibilities |
|---|---|---|
| Information Security Coordinator | `[Name, title]` (owner to designate) | Owns this program; runs risk assessments; approves vendors; leads incident response; signs off the yearly review |
| Backup | `[Name, title]` | Acts when the coordinator is unavailable |

The coordinator reports to SimpleTech Systems leadership at least twice a year.

## 3. Risk assessment

- **When:** at least **once a year**, and before launching a feature that collects a new kind of child data, adding a vendor that receives child data, or after any security incident.
- **How:** list each data flow (what, from whom, to which system or vendor, why); for each, rate likelihood and harm to a child (low / medium / high); record the safeguard and any gap; set an owner and date for each gap.
- **Record:** kept in `docs/legal/risk-assessments/YYYY.md` (create on first assessment). The first assessment is the COPPA audit of December 2026 that started this compliance wave.

Known high-harm risks we design against: an unapproved adult contacting a child; a child's location being revealed; recordings or images of a child being exposed; a child's data reaching an advertising or analytics vendor; staff misuse.

## 4. Safeguards in place

### 4.1 Access and identity

| Safeguard | Where |
|---|---|
| Separate sign-in paths for parents, children and Circle contacts, each with its own token type and dependency | `backend/app/core/security.py`: `get_current_user`, `get_current_child_user`, `get_current_circle_user`, `require_parent_user`, `get_current_admin_user` |
| Short-lived access tokens (30 min) and HttpOnly refresh cookie | `backend/app/core/config.py` `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_COOKIE_NAME`; `backend/app/core/auth_cookies.py` |
| Token revocation for deleted users and child/Circle tokens | `backend/app/core/security.py` (`_token_revoked`) |
| Passwords and child PINs hashed with bcrypt, never stored in plain text | `backend/app/core/security.py` (`pwd_context`), `backend/app/services/my_circle.py` (`hash_pin`) |
| Child PIN lockout after 5 failed attempts | `backend/app/services/my_circle.py` (`CHILD_PIN_MAX_ATTEMPTS`), `backend/app/api/v1/endpoints/children.py` |
| Optional TOTP two-step sign-in for parents (Supabase Auth MFA) | `frontend/lib/supabase.ts` (`enrollMFA`), `frontend/app/settings/security/page.tsx` |
| Children can't self-register; a parent creates the child's KidSpace account, and KidSpace opens only after verified parental consent | `backend/app/api/v1/endpoints/children.py`, consent gate (COPPA wave, consent agent) |

### 4.2 Authorisation (role-based access)

| Safeguard | Where |
|---|---|
| Family-file membership check: a parent sees only their own family files | `backend/app/services/family_file.py` (`_has_access`) |
| Professionals get scoped, parent-granted, time-limited access; professional-only accounts can't write parent data | `backend/app/core/security.py` (`require_parent_user`), professional access models |
| Circle contacts must be approved by the parent(s), following the family's approval mode | `backend/app/services/my_circle.py`, `backend/app/services/circle_call.py` |
| KidSpace media access decided on the server (who, age band, hidden titles, screen-time budget); short-lived signed playback grants | `backend/app/services/kidspace_access.py` |
| Staff impersonation only by super-admins, short-lived, each session recorded | `backend/app/api/v1/endpoints/admin_impersonation.py`, `backend/app/models/impersonation.py` |

### 4.3 Abuse limits

| Safeguard | Where |
|---|---|
| Rate limits per client: auth 10/min, payments 10/min, exports 5/min, uploads 10/min, general 100/min | `backend/app/core/rate_limit.py` |
| Real client IP taken safely (no X-Forwarded-For spoofing) | `backend/app/core/rate_limit.py` (`_get_client_ip`) |
| AI safety checks on child chat text and images; fail closed when the check can't run | `backend/app/services/child_chat_guard.py`, `aria_child_chat.py`, `aria_vision_monitor.py` |
| Call monitoring that pauses or ends a call when monitoring stops | `backend/app/services/call_monitor.py`, `aria_call_monitor.py` |

### 4.4 Logging

| Safeguard | Where |
|---|---|
| Audit log of security-relevant actions: account deletion, admin and staff actions, impersonation, professional access, KidSpace theater actions | `backend/app/models/audit.py` (`AuditLog`), `backend/app/services/audit_service.py`, `admin_ops.py`, `admin_platform.py` |
| Hash-chained event log for family records (tamper-evident) | `backend/app/models/audit.py` (`EventLog`) |
| Recording access audit | `backend/app/services/recording_audit.py` |

Not every action is logged. The audit log covers the actions above; extending it is tracked as a gap (section 8).

### 4.5 Encryption

| Safeguard | Where |
|---|---|
| Encryption in transit: HTTPS everywhere, HSTS | `frontend/next.config.ts` (`Strict-Transport-Security`), Vercel and Render TLS |
| Encryption at rest: database, storage and backups encrypted by Supabase (provider-managed keys) | Supabase platform |
| Field-level encryption of sensitive child fields (for example health and insurance details) | COPPA wave, hardening agent. **Verify merged before publishing** the privacy page claim |
| Content-Security-Policy and frame protection on the web app | `frontend/next.config.ts` |

### 4.6 Data minimisation for children

| Safeguard | Where |
|---|---|
| No Google Analytics on child screens; no Sentry session replay or IP collection on child screens; no child identifiers sent to Mux | Frontend analytics and Sentry config, `backend/app/services/mux.py` (COPPA wave, telemetry agent) |
| Location data stripped from chore and chat photos on upload | COPPA wave (hardening agent) |
| Recordings only when flagged or court-required; deleted from Daily after copying | `backend/app/services/daily_video.py`, `backend/app/services/recording.py` (COPPA wave) |
| Retention schedule enforced by deletion jobs | `DATA_RETENTION_POLICY.md` (jobs: COPPA wave, data-rights agent) |

## 5. Testing and monitoring

- Automated security tests run in CI (`backend/tests/security/`).
- Error monitoring through Sentry, with automatic triage (`backend/app/services/sentry_triage_service.py`).
- Dependency updates and audits at least monthly.
- An external penetration test before public launch and yearly after. **Owner action:** schedule.

## 6. Vendor oversight

- A vendor may receive child data only after the coordinator approves it and it is listed in `SUBPROCESSORS.md` and on the Privacy Policy.
- Required terms: signed DPA; use only on our instructions; **no training on our data**, no advertising, no profiling; encryption; breach notice to us without undue delay; deletion on request and at contract end.
- Each vendor is re-reviewed during the yearly review (security reports such as SOC 2 where available, terms changes, retention settings).

## 7. Incident response

Follows `docs/operations/SECURITY.md` ("Incident Response"), with these additions for children's data:

1. **Detect:** Sentry alerts, audit-log review, user reports to security@find-commonground.com.
2. **Contain:** revoke tokens (`_token_revoked` sentinels), rotate keys, disable the affected feature.
3. **Assess:** which children and families are affected, what data, which vendors.
4. **Notify:** parents of affected children, without undue delay; regulators and state attorneys general as the law requires (counsel decides). Vendors must notify us under their DPA.
5. **Review:** post-incident review within 14 days; update the risk assessment and this program.

## 8. Known gaps (as of 4 December 2026)

| Gap | Owner | Target |
|---|---|---|
| Coordinator not yet named | Owner | Before launch |
| DPAs with no-training terms not confirmed for every vendor | Owner | Before launch |
| Audit log does not cover every read of child data | Engineering | Next risk assessment |
| No external penetration test yet | Owner | Before launch |
| Upstash free tier: when its command cap is hit, token revocation and PIN lockout fail open | Engineering | Move to paid tier before launch |

## 9. Training

Everyone with production access reads this program and the Privacy Policy on joining and each year, and confirms in writing.

## 10. Yearly review

The coordinator reviews this program **at least once a year** (first review due December 2027), and after any incident or major product change. The review covers: the risk assessment, the safeguards table, vendors, the retention schedule, and incidents. Changes are recorded below.

| Date | Change | Approved by |
|---|---|---|
| 2026-12-04 | First version (COPPA compliance wave). Draft for counsel review. | `[Coordinator]` |
