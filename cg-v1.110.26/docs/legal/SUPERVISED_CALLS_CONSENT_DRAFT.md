# Supervised and recorded calls: consent and disclosure (draft)

> **DRAFT FOR LEGAL REVIEW. NOT LEGAL ADVICE.**
> Product wrote this to give counsel a starting point. It hasn't been reviewed by a lawyer. Don't show it to families, or use it in the app, until counsel approves it.
> Prepared 29 November 2026. Every factual statement below comes from the code as of branch `content/kids-library-draft`. File references are given so counsel and engineering can check them.

## Contents

1. How supervised visits work today (facts for counsel)
2. Parent consent (plain language)
3. Notice for children
4. On-screen banner text
5. What we record, who sees it, how long we keep it
6. Where today's code and this notice don't match yet
7. Questions for counsel

---

## 1. How supervised visits work today

Sources: `backend/app/services/supervision.py`, `backend/app/models/supervision.py`, `backend/app/api/v1/endpoints/supervision.py`.

- **Who is supervised.** A family can set "visit rules" for one parent (the *supervised parent*). The rules come from one of two places:
  - **Parent agreement:** one parent proposes the rules and the other parent approves them.
  - **Court order:** a copy of the order is uploaded.

  Who can change the rules:
  - The supervised parent can't turn supervision off.
  - Rules that come from a court order can only change by court order.
- **Feature flag.** Supervision only runs when the family has the `supervised_visits` feature switched on.
- **When calls can happen.** A visit can be limited to set days and times, and has a maximum length (60 minutes by default).
- **What is listened to.** The supervised parent's own device sends short clips of **their own microphone**, about 8 seconds each, to CommonGround.
  - The child's device and the other parent's device do not send audio for supervision.
  - The supervised parent's microphone can still pick up anything audible in their room. That could include the child's voice coming out of their speaker.
- **How it is checked.** Each clip is turned into text by Deepgram's speech-to-text service. The text is checked two ways:
  - by CommonGround's own threat-detection rules (ARIA);
  - by Claude, an AI model from Anthropic, against the visit rules.

  The default rules forbid:
  - criticising the other parent;
  - discussing the court case;
  - questioning the child about the other home;
  - asking the child to keep secrets or carry messages;
  - pressuring the child about where to live;
  - asking for the child's location or school;
  - threats.
- **What happens when a rule is broken:**

  | Breach | What happens |
  |---|---|
  | First | A private warning to the supervised parent |
  | Second | The call pauses. The supervised parent's camera and microphone are switched off, and the child sees "Let's take a short break. The call will be back in a moment." |
  | Third, or any severe breach | The call ends for everyone |

- **If monitoring stops** (it fails closed):

  | Problem | What happens |
  |---|---|
  | No audio from the supervised parent's device for 45 seconds | The call pauses |
  | No audio for 120 seconds | The call ends |
  | Three failed checks in a row | The call pauses |

- **Record and report.**
  - Every transcript line, warning, pause, gap and ending is saved in an append-only log.
  - Each entry includes a fingerprint (SHA-256 hash) of the one before it, so a later edit or deletion can be detected.
  - When the visit ends, the other parent is notified that a report is ready.
  - Either parent can open the report.
- **Assurance level.** The report labels itself "client_relay". The audio comes from the supervised parent's own device, so a device could hold audio back. The report lists any gaps.

Separate from supervision, some calls are **recorded** (video and audio). See section 5.

---

## 2. Parent consent (plain language)

*Shown to each parent before supervision starts. Each parent must tick every box. The supervised parent sees the version marked (S). The other parent sees the version marked (O). For court-ordered supervision, replace the opening line as noted.*

### Supervised visits on CommonGround

**Opening (parent agreement):** You and the other parent have agreed that calls between [Supervised parent's name] and [child's name] will be supervised by CommonGround.

**Opening (court order):** A court order says calls between [Supervised parent's name] and [child's name] must be supervised. CommonGround supervises them as the order describes.

**What happens during a supervised call**

- CommonGround listens to **[Supervised parent's name]'s microphone** during the call.
  - It turns what is said into text.
  - It checks the text against the visit rules you agreed (or the court set).
  - The rules are listed below.
- A computer system does the listening, not a person. It uses CommonGround's own tools and services from Deepgram and Anthropic. Deepgram receives short audio clips and turns them into text; Anthropic receives the text so it can be checked against the rules.
- If a rule is broken:
  - the first time, CommonGround sends a private warning;
  - the second time, the call pauses;
  - the third time, or after a serious breach such as a threat, the call ends.
- If the supervised parent's microphone stops sending sound, the call pauses after 45 seconds and ends after 2 minutes.
- Your child will see a short, friendly message if the call pauses. They won't see why.

**What we keep**

- **The written record:** the text of what [Supervised parent's name] said, any warnings, pauses and gaps, and how the call ended.
- **No audio:** we don't keep the audio clips used for supervision. They are deleted once they've been turned into text.
- **Recordings:** if call recording is also switched on, we keep a video recording too (see "Recorded calls" below).

**Who can see it**

- Both parents can read the visit report.
- [Counsel to decide: whether the report may be shared with a court, guardian ad litem or other professional, and how. See question 7.4.]

**How long we keep it**

- [Counsel to decide. Proposed: visit reports are kept for [X] years, or longer if a legal hold is placed on them, then deleted.]

**What this isn't**

- This isn't a replacement for in-person supervised visitation when a court requires it.
- It isn't an emergency service. If a child is in danger, call 911.

**Recorded calls** *(only if recording is on for this family or this call type)*

- [This call type] is also recorded on video, including your child, [Supervised parent's name], and anyone else on the call.
- Recordings are kept for [X] years.
- Both parents can view a recording. Every viewing is logged.

**Please confirm**

- [ ] (S/O) I understand that during supervised calls CommonGround listens to [Supervised parent's name]'s microphone, turns it into text, and checks it against the visit rules.
- [ ] (S/O) I understand that Deepgram processes short audio clips, and Anthropic processes the text made from them, for CommonGround to do this.
- [ ] (S) I understand that the call may be paused or ended if I break the rules, or if my microphone stops sending sound.
- [ ] (S) I will be the only adult speaking on my side of the call, and I'll tell anyone else in the room that the call is being monitored. *(Counsel: see question 7.1 about other people in the room.)*
- [ ] (S/O) As [child's name]'s parent, I agree to these calls being supervised [and recorded], for [child's name]. *(Counsel: see questions 7.1 and 7.2.)*
- [ ] (S/O) I have read how long CommonGround keeps the record and who can see it.

[Agree and continue]   [Not now]

*If a parent chooses "Not now", supervised calls don't start. For court-ordered supervision, counsel to decide what the app says and does (question 7.6).*

---

## 3. Notice for children

*Shown in KidSpace before the first supervised call, and available from a "?" button during calls. A parent can read it aloud. Two reading levels.*

### Ages 3–7 (read with a grown-up)

> **Calls with [Parent's name]**
> When you talk with [Parent's name], a helper on the computer listens to make sure everyone is kind.
> Sometimes the call might take a little break. That's OK. It's not your fault.
> You can always tell a grown-up you trust how you feel.

### Ages 8–12

> **About your calls with [Parent's name]**
> - During these calls, CommonGround's computer helper listens to what [Parent's name] says and turns it into writing. It checks that the call stays about you and the fun things you're doing.
> - If something isn't OK, the call might pause for a moment, or it might end. That isn't your fault, and you aren't in trouble.
> - Your parents can read what [Parent's name] said in the call.
> - [If recorded] These calls are also recorded, which means saved as a video. Your parents can watch the video later.
> - If anything in a call worries you, tell a grown-up you trust. If you ever feel unsafe, ask a grown-up to call 911.

---

## 4. On-screen banner text

*Short, calm, always visible while supervision is active. Status is never shown by colour alone: each banner has an icon and text.*

| Where | When | Text |
|---|---|---|
| Supervised parent's call screen | Whole call | **Supervised visit.** Your microphone is being checked against the visit rules. [View rules] |
| Supervised parent | After a first warning (private) | **Reminder:** [rule in plain words]. Please keep the call about [child's name]. Next time the call will pause. |
| Supervised parent | Paused | **Call paused.** The visit rules were broken again. Your camera and microphone are off. [I understand – resume] |
| Supervised parent | Monitoring gap | **We can't hear your microphone.** The call will pause in a few seconds if this continues. Check that your microphone is on. |
| Other parent (if watching) | Whole call | **Supervised visit in progress.** You'll get a report when it ends. |
| Child (KidSpace) | Whole call | **A helper is listening to keep calls kind.** [?] |
| Child (KidSpace) | Paused | Let's take a short break. The call will be back in a moment. *(current text in `supervision.py`)* |
| Child (KidSpace) | Ended early | The call has finished for today. You did nothing wrong. |
| Anyone | Call is being recorded | **● Recording.** This call is being recorded. *(the dot must sit next to the word "Recording", not stand alone)* |
| Joining screen, before the call starts | Recorded call | This call will be recorded, including video of everyone on it. [Join] [Don't join] |

**Note for engineering:** the consent text the backend stores today (`CONSENT_TEXT` in `supervision.py`) is shorter than section 2. It doesn't mention Deepgram, Anthropic, retention or recording. Once counsel approves this draft, update `CONSENT_TEXT` so the logged consent matches what parents actually agreed to. Also store the version of the consent each parent accepted, and when.

---

## 5. What we record, who sees it, how long we keep it

"Today" means what the code does now. "Proposed" is for counsel to confirm.

### 5.1 Supervised visits

| What | Where it's stored | Who can see it (today) | How long (today) | Proposed |
|---|---|---|---|---|
| Visit rules: forbidden topics, time windows, maximum length, who proposed and approved, court-order upload ID | `supervision_profiles` table | Both parents in the family file | Until the family file is deleted (cascade delete) | Same, plus a record of each change |
| Supervised parent's microphone audio (about 8-second clips) | Briefly in a temporary file on our server; sent to Deepgram with the model-training opt-out (`mip_opt_out=true`); the temporary file is deleted after transcription (`transcription.py`) | No one at CommonGround. Deepgram processes it under its API terms | Seconds on our side. On Deepgram's side, per the signed DPA (owner/counsel to confirm the retention period; DPA not yet signed) | State Deepgram's retention terms in the notice once the DPA confirms them |
| Transcript text of what the supervised parent said | `supervision_events` (`kind = transcript`), hash-chained | Both parents, through the visit report | **No limit. Nothing deletes it** | [X] years, or longer under legal hold |
| Rule checks: rule, reason, strike number | `supervision_events` (`flag`, `warning`) | Both parents | No limit | Same as transcripts |
| Pauses, resumes, gaps, ending and reason | `supervision_events` | Both parents | No limit | Same as transcripts |
| Consent text and the rules in force at the start | `supervision_events` (`kind = consent`) | Both parents | No limit | Keep for as long as the transcript |
| Session details: start, end, strikes, outcome, assurance level | `supervised_sessions` | Both parents | No limit | Same as transcripts |
| Text sent for rule checking | Sent to Anthropic (Claude) with the rules | Anthropic processes it | Per Anthropic business-API terms, subject to the signed DPA | As above |

### 5.2 Other monitored and recorded calls (KidComs, My Circle, parent-to-parent)

These aren't "supervision", but parents will see them as the same thing. The notice should cover them too.

| What | When | Where | Who can see it | How long (today) |
|---|---|---|---|---|
| Video and audio recording of KidComs calls (child with a parent) | Only if the family's KidComs setting `record_sessions` is on. It is **off by default** (`models/kidcoms.py`) | Daily.co cloud recording, then Supabase Storage. A SHA-256 fingerprint is stored with it (`services/recording.py`) | Parents; every access is logged with user, role, IP address and device (`recording_access_logs`) | `retain_until` is set to **7 years** on completion. A legal hold sets it to 10 years by default. **No job deletes recordings when that date passes** |
| Video and audio recording **and live transcription** of My Circle calls (child with approved contacts such as grandparents) | **Always on** (`services/circle_call.py`, "Always record for child safety") | Daily.co, then Supabase Storage; transcripts go to the circle-call transcript endpoint | Parents | As above |
| Parent-to-parent calls | Recording turned off in code because of the Daily.co plan (`services/parent_call.py`) | n/a | n/a | n/a |
| Live transcript chunks and ARIA scores for KidComs calls | During KidComs calls | Stored as KidComs messages with ARIA fields; a full-call ARIA report is saved on the session (`aria_report`). Severe findings notify both parents | Parents | No limit. The child-data deletion endpoint deletes KidComs sessions |
| Video frame checks | Not done | Removed in the COPPA release (PR #68): call video is not captured, sent to any AI provider, or stored by CommonGround. ARIA checks only the adult's speech. | — |

---

## 6. Where today's code and this notice don't match yet

Engineering items, to fix before the notice goes live. None is fixed on this branch.

1. **No retention limit for supervision records.** Nothing deletes `supervised_sessions` or `supervision_events`. Pick a period with counsel and add a scheduled purge that respects legal holds.
2. **Recordings outlive `retain_until`.** The date is set (7 years), but no job enforces it.
3. **Child-data deletion misses supervision records.** `DELETE /kidcoms/children/{id}/data` (the COPPA deletion endpoint) deletes KidComs sessions; its description says recordings are removed too, which engineering should confirm. But `supervised_sessions` link to the KidComs session only by an ID string, with no foreign key, so supervision transcripts survive a deletion request. Decide with counsel whether they should (court records) or shouldn't (COPPA).
4. **Stored consent text is too thin** (see section 4). It also doesn't record which version each parent agreed to.
5. **My Circle calls always record**, and the contacts on those calls (grandparents, other relatives) aren't asked for consent in the app today. Add a join-screen notice and a consent step for circle contacts, or make recording a parent setting.
   - *Update (branch `fix/assets-and-circle-consent`):* a one-time notice and "I agree" step now exist (`frontend/components/my-circle/circle-call-consent-dialog.tsx`, version `2026-11-29-draft-1`, stored in `circle_call_consents`). Call-token endpoints refuse with 409 `consent_required` until the contact agrees. The wording is a draft and needs counsel's review. It says recordings are kept for 7 years, which matches `retain_until` but not practice, since nothing deletes them (item 2).
6. **Disclosure to AI providers.** Deepgram (the adult's audio) and Anthropic (the resulting text) both process call content; no video is sent to either. The privacy policy and the consent text must name them, and our agreements with them should cover children's data.
7. **The report can be opened by either parent**, including the supervised parent. That's probably right (fairness and due process), but counsel should confirm. See question 7.4.

---

## 7. Questions for counsel

### 7.1 Recording consent (wiretap and eavesdropping laws)

1. **All-party consent states.** Several states are commonly cited as requiring every party's consent to record or intercept a conversation, including:
   - California, Connecticut, Delaware, Florida, Illinois, Maryland, Massachusetts, Montana, New Hampshire, Pennsylvania and Washington;
   - Michigan, Nevada and Oregon, in some situations.

   Questions:
   - Please confirm the current list.
   - Is a ticked consent screen enough for both parents? For other adults on My Circle calls?
   - Does the transcription-only supervision flow (audio processed, not stored) count as "recording" or "interception" in those states?
2. **Consent on behalf of the child.** Can a parent consent for a minor child under a "vicarious consent" approach? Courts have accepted this in some cases, but the rules vary by state and depend on the child's best interests.
   - Does the answer change when the parents disagree?
   - Does it change when only a court order authorises supervision?
3. **Cross-state calls.** When the parents and child are in different states, which state's law applies? Should we apply the strictest rule everywhere?
4. **Other people in the room.** The supervised parent's microphone may pick up other people (a new partner, other children). Is the supervised parent's promise to tell them enough? Do we need a spoken notice at the start of each call?
5. **Notice during the call.** Is the always-on banner (section 4) enough notice during the call? Or is a spoken announcement needed in some states?

### 7.2 Children's data (COPPA and state laws)

1. **COPPA.** Does COPPA apply to KidSpace and KidComs? The child uses their own interface, and we collect their voice and image on recorded calls. If so:
   - Is parental consent given through the parent's authenticated CommonGround account "verifiable parental consent"?
   - Does each parent need to consent, or is one enough?
2. **Audio exception.** The FTC's audio-file policy allows collecting a child's voice without consent only to stand in for typed text, and only if it's deleted right away. Is there anything in the supervision flow that relies on that policy? (Supervision targets the adult's audio, but the child's voice may come through.)
3. **2025 COPPA amendments.** These require a written data-retention policy and separate consent before disclosing children's data to third parties. Do our transcription and vision providers (Deepgram, Anthropic) count as "third parties" needing that separate consent, or as operators' service providers?
4. **State laws.** Which state children's privacy and age-appropriate design laws (for example California) apply, and what do they add? For example: default settings, data protection impact assessments, limits on profiling.
5. **Deletion versus court records.** When a parent asks us to delete a child's data, must we also delete supervision transcripts and recordings that concern the child? Or may we keep them as records of the adult's conduct, or because of a court order or legal hold? (See section 6, item 3.)
6. **Biometrics.** We don't create voiceprints or face templates. Please confirm that transcription and frame analysis don't fall under biometric privacy laws such as Illinois BIPA.

### 7.3 Retention

1. What retention periods should apply to:
   - (a) supervision transcripts and reports;
   - (b) call recordings;
   - (c) access logs;
   - (d) (no longer applies: video frames are not captured)
2. Are 7 years (recordings) and 10 years (legal hold) in the code appropriate? Or should we keep less by default and more only on request or under a hold?
3. Who may place and release a legal hold? What notice must the other parent get?
4. What should happen to the records when a family file is closed, or when supervision is revoked or ends by court order?

### 7.4 Court use and sharing

1. **Who may see a report?** May either parent download the visit report and give it to a court? May a guardian ad litem, mediator or attorney with case access see it in the app?
2. **Evidence.** What do we need for reports and recordings to be usable as evidence: authentication, business records, chain of custody? Is the hash chain plus access log enough?
   - Should a records custodian declaration be available on request?
   - The report states that audio came from the supervised parent's device ("client_relay"). Is that disclosure adequate?
3. **Subpoenas and requests.** How should we respond to subpoenas and law-enforcement requests for transcripts or recordings? Should we notify both parents?
4. **What we may say.** May we describe the service as "court-ready" or "court-admissible" in marketing? Or must we avoid that claim?
5. **Not professional supervision.** AI supervision isn't professional supervised visitation. What disclaimer protects families from relying on it where a court requires a human supervisor? Should the app block AI supervision when a court order calls for a professional supervisor?

### 7.5 Safety duties

1. If the system detects a threat to a child during a call, does CommonGround have a duty to report it? To whom? Today the call ends and the other parent is notified.
2. Should the child-facing notice include a hotline number in addition to 911?

### 7.6 Refusal and withdrawal

1. If a parent refuses consent, or withdraws it, what should happen when supervision comes from a court order? Should the app stop the calls, notify the other parent, or record the refusal for the court?
2. Today the non-supervised parent can revoke rules that came from parent agreement at any time. The supervised parent can't, and nobody can revoke court-ordered rules in the app. Is that the right balance? Should a revocation notify the supervised parent?
