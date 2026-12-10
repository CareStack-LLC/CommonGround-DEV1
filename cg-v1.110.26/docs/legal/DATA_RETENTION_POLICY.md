<!-- Draft for counsel review. Not legal advice. -->

# Data Retention Policy

> **Draft for counsel review.** Prepared 4 December 2026 as part of the COPPA compliance wave.
> This table is the policy. Engineering builds the deletion jobs to match it, not the other way round.
> The same table is shown to families on the Privacy Policy (`frontend/app/(marketing)/legal/privacy/_data.ts`, `RETENTION_SCHEDULE`).
> If you change a number here, change it there in the same pull request.

**Owner:** `[Information Security Coordinator]` (see `INFORMATION_SECURITY_PROGRAM.md`)
**Operator:** SimpleTech Systems, 6111 S Gramercy Pl, Los Angeles, CA 90047
**Contact:** privacy@find-commonground.com
**Review:** at least once a year, and whenever a new kind of data or a new vendor is added.

## 1. Principles

1. **Keep children's data only as long as it is needed** for the reason it was collected (16 CFR 312.10). No child data is kept "just in case".
2. **The shortest clock wins.** If a parent deletes something, it goes on the parent's timeline, not the schedule below.
3. **Holds stop the clock, never extend it silently.** A safety review or a legal hold keeps an item only while the review or hold is open, and the reason is recorded.
4. **Deletion is real deletion.** Rows are removed (not just hidden), files are removed from storage and from the vendor that held them, and backups roll off on the backup schedule.
5. **Co-parent messages are different.** They are the family's shared court record, so one parent can't erase what the other parent relies on. See section 3.

## 2. Retention schedule

| Data | Whose data | Kept for | Then |
|---|---|---|---|
| Child chat messages (KidSpace messages with approved people) | Child | **12 months** after the last message in that conversation | Deleted |
| Call recordings (video and audio). Made **only** when a call is flagged by a safety check or a court order requires it; copied off Daily.co and deleted there | Child and adult | **30 days** | Deleted, unless a safety flag is open or a legal hold applies |
| Call recordings under an open safety flag or legal hold | Child and adult | Until the flag is resolved or the hold is lifted, **at most 12 months**, unless a court order requires longer | Deleted |
| Call transcripts and monitor events for flagged content | Adult speech (the adult's microphone); may include sound picked up in the adult's room | **12 months** | Deleted |
| Supervised-visit transcripts and recordings (the visit's transcript and event log, any recording and its transcription, and call-monitor records of the visit) | Supervised parent's speech; recordings include the child | **90 days** after the visit | Deleted |
| Supervised-visit transcripts and recordings when a safety check flagged the visit or it is under a legal hold | Supervised parent's speech; recordings include the child | **2 years** after the visit, or until the hold is released if that is later | Deleted |
| Safety events (moderation flags, blocked content, safety alerts) | Child and adult | **24 months** | Deleted |
| Screen-time usage | Child | **90 days** | Deleted |
| Watching and reading history (which KidSpace movie or book, when, for how long; title id and two times only, shown to the child's parents) | Child | **90 days** | Deleted (and always with the child's data) |
| Goodnight call details (length, the story or calm game opened) | Child | **90 days** | Deleted (and always with the call record or the child's data) |
| Shared activity history (parents' view of calls, games, books and shorts a parent and the child did together) | Child and parent | Not stored separately: read from the call records, and only the last **90 days** are shown | Drops out of view after 90 days |
| Call times (when the parent who doesn't have the children may call them) | Parents | While the family file is active | Deleted with the family file |
| Chore photos (location data removed on upload) | Child | **30 days** | Deleted |
| Device setup codes | Child device | **24 hours** | Expire and are deleted |
| Child profile and KidSpace account (display name, avatar, hashed PIN, settings) | Child | While a parent keeps the child on the family file | Deleted within **30 days** of a parent's deletion request |
| Deleted parent or Circle accounts | Adult | Finalised within **30 days** of the request | Personal data erased; see section 3 for shared records |
| Backups (database point-in-time backups held by Supabase) | All | Roll off within **30 days** | Overwritten by the provider |
| Co-parent messages and other shared family-file records (agreements, schedules, expenses, exchange check-ins) | Parents | While the family file is active, and **7 years** after it closes | Deleted |
| Audit logs (`audit_logs`: who did what, when) | Adults; may name a child | **7 years** from creation; longer under a legal hold | Deleted |
| Court-evidence event log (`event_logs`, the hash-linked record of case events) | Adults; may name a child | **7 years** from creation; longer under a legal hold | Oldest entries deleted; an anchor record keeps the chain checkable (see notes) |

### Notes on the schedule

- **"Last activity"** for a child chat means the most recent message sent by anyone in that conversation.
- **Recordings start only on a trigger.** Ordinary calls are not recorded. A recording exists only when a call is flagged by a safety check or a court order requires recording.
- **Transcription is of the adult.** During monitored calls, only the adult's microphone is sent for transcription (Deepgram), as short clips. The adult's microphone can pick up sound in the adult's room, including a child's voice from the speaker.
- **Supervised visits.** "Flagged" means a safety check raised a warning or ended the visit, or a recording of the visit was safety-flagged. Nothing is deleted while a legal hold is in place. Once a hold is released the 2-year period applies; if it has already passed, the visit is deleted at the next nightly run. A visit's transcript is a hash-linked chain, so it is always deleted as a whole.
- **Event log deletion and the hash chain.** Each case's event log is a chain: every entry carries the hash of the entry before it. Deleting entries from the middle would break the chain, so the nightly job deletes only the oldest unbroken run of entries past 7 years for each case. It then writes an anchor record to the audit log (how many entries went, the last deleted sequence number and its hash). The first remaining entry points at that hash, so the rest of the chain still checks out and its starting point is accounted for. Anchor records are kept while the case still has event-log entries. An old entry that sits after a newer one stays until everything before it has expired.
- **Legal holds on logs.** There is not yet a separate case-wide hold record. A family file counts as held when any of its records (calls, visits, messages, safety events, recordings) is under a legal hold, and that holds the family's audit and event logs too. Supervised visits and their calls keep a hold flag but not its history; a released hold on those records falls back to the flagged/unflagged clock. **Engineering follow-up:** a proper hold register (items, reason, who, date, review date), as section 5 describes.
- **Enforcement.** The nightly retention job (`backend/app/services/retention.py`, scheduled 04:30 UTC in `scheduler.py`) applies every row of this table that has a fixed period.
- **Backups.** A deleted item can survive in a backup until that backup rolls off (at most 30 days). Backups are not restored except for disaster recovery; if one is restored, deletions made since the backup are re-applied.

## 3. Why co-parent records are kept longer

CommonGround is used by separated parents who often need a reliable record for family court. Messages and agreements between co-parents:

- are **shared** by both parents, so deleting them at one parent's request would take away the other parent's record;
- carry a **SHA-256 content hash** and sit in a hash-linked event log (`backend/app/models/message.py`, `backend/app/models/audit.py` `EventLog`), so courts can check nothing was changed. Deleting entries breaks that chain;
- may be needed after the family file closes, because custody orders can be reopened while children are minors. Seven years matches common limitation periods and record-keeping practice; **counsel to confirm** this period for the states we serve.

When a parent deletes their account, their personal profile data (name, email, phone, address, avatar) is erased within 30 days. Messages they already sent stay in the shared record, attributed to a "Deleted user", until the 7-year period ends.

These are adult-to-adult records. Children don't write in co-parent messages. A parent may mention a child by name in them; those mentions follow the co-parent rule above.

## 4. Parent requests

| Request | How | Timing |
|---|---|---|
| Review a child's data | In the app (KidSpace settings) | Immediate |
| Download a child's data | In the app, or email privacy@find-commonground.com | In-app: immediate. Email: within 30 days |
| Delete a child's data | In the app, or email | Finalised within 30 days (backups roll off within a further 30 days) |
| Withdraw consent | In the app, or email | KidSpace access stops at once; deletion follows the delete timeline |

We acknowledge emailed requests within 5 business days. We verify that the person asking is a parent on the family file before acting.

## 5. Legal holds

- Only `[Information Security Coordinator]` or counsel can place a legal hold, and only for a specific matter (court order, subpoena, law enforcement preservation request, active litigation).
- A hold is recorded with: the items, the reason, who placed it, the date, and a review date (at most every 90 days).
- When the hold is lifted, held items go back on the schedule above. Anything already past its date is deleted within 30 days.

## 6. Vendors

Vendors must delete our data on the same timelines or sooner (see `SUBPROCESSORS.md`):

- **Daily.co:** recordings are copied to our storage and deleted from Daily straight away.
- **Anthropic:** text and images are sent through its business API for safety checks and the other AI features listed in `SUBPROCESSORS.md`. Under its API terms the content is not used for training and is kept only for its short abuse-monitoring window. **Owner action:** confirm zero-retention or no-training terms in a signed DPA.
- **Deepgram:** short clips of the adult's call audio are sent for transcription only. Every request carries Deepgram's model-improvement opt-out (`mip_opt_out=true`), so the audio is not used to train its models. **Owner action:** confirm Deepgram's storage and retention period in a signed DPA; until then this policy does not state one.
- **Sentry:** error events are kept for the plan's retention period. No IP addresses and no session replay on child screens.

## 7. Change log

| Date | Change |
|---|---|
| 2026-12-04 | First version (COPPA compliance wave). Draft for counsel review. |
| 2026-12-04 | Added Goodnight call details, shared activity history and call times. Draft for counsel review. |
| 2026-12-09 | Operator named. Added supervised-visit periods (90 days; 2 years if flagged or held) and audit/event-log periods (7 years), set by the owner and enforced by the nightly job. Draft for counsel review. |
| 2026-12-09 | Added watching and reading history (90 days, like screen-time usage). Draft for counsel review. |
