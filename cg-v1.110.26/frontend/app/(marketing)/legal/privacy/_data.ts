/**
 * Shared legal facts for the Privacy Policy and the Children's Privacy Notice.
 *
 * Draft for counsel review. Not legal advice.
 *
 * These lists mirror docs/legal/DATA_RETENTION_POLICY.md and
 * docs/legal/SUBPROCESSORS.md. Change both in the same pull request.
 */

export const POLICY_EFFECTIVE_DATE = 'December 4, 2026';

// The operator's legal name and postal address
// (required in the COPPA notice, 16 CFR 312.4(d)(1)).
export const OPERATOR_NAME = 'SimpleTech Systems';
export const OPERATOR_ADDRESS = '6111 S Gramercy Pl, Los Angeles, CA 90047';

export const PRIVACY_EMAIL = 'privacy@find-commonground.com';
export const SUPPORT_EMAIL = 'support@find-commonground.com';

/** What KidSpace collects from or about a child. */
export const CHILD_DATA_COLLECTED: { item: string; why: string }[] = [
  { item: 'Display name and avatar', why: 'So the child and their approved people can recognise each other. A parent chooses them.' },
  { item: 'PIN (stored only as a scrambled hash)', why: 'So the child can sign in to KidSpace on a device a parent has set up.' },
  { item: 'Messages with approved people', why: 'To deliver them. Each message is checked by an automated safety system before it is delivered.' },
  { item: 'Call audio and video, while a call is happening', why: 'To connect the call. Calls are not recorded unless a safety check flags the call or a court order requires recording.' },
  { item: 'Call recordings, only when flagged or court-required', why: 'For the child’s safety, so a parent can review what happened.' },
  { item: 'Screen-time usage', why: 'To apply the daily limits a parent sets.' },
  { item: 'Chore photos (location data removed when uploaded)', why: 'So a parent can see a chore was done.' },
  { item: 'Safety events', why: 'A record of anything our safety checks blocked or flagged, so parents can see it.' },
  // Draft for counsel review: on-device child wellbeing signal (ARIA family settings).
  { item: 'A short safety signal during calls (category only; parents can turn it off)', why: 'On-device: the child’s own speech is never recorded or sent; a short safety signal (category only) may be sent when the child’s device detects words like “help me”, so both parents can check in.' },
];

export interface RetentionRow {
  data: string;
  kept: string;
  /** Also shown on the short Children's Privacy Notice. */
  child: boolean;
}

/** Mirrors the table in docs/legal/DATA_RETENTION_POLICY.md section 2. */
export const RETENTION_SCHEDULE: RetentionRow[] = [
  { data: 'Child chat messages', kept: '12 months after the last message in the conversation', child: true },
  { data: 'Call recordings (made only when a call is flagged or court-required)', kept: '30 days. If a safety flag is open or a legal hold applies: until resolved, at most 12 months unless a court order requires longer', child: true },
  { data: 'Call transcripts and monitor events for flagged content', kept: '12 months', child: true },
  { data: 'Supervised-visit transcripts and recordings', kept: '90 days after the visit. If a safety check flagged the visit or a legal hold applies: 2 years after the visit, or until the hold is released if that is later', child: true },
  { data: 'Safety events', kept: '24 months', child: true },
  { data: 'Screen-time usage', kept: '90 days', child: true },
  { data: 'Goodnight call details (length, the story or game opened)', kept: '90 days', child: true },
  { data: 'Chore photos', kept: '30 days', child: true },
  { data: 'Device setup codes', kept: '24 hours', child: true },
  { data: 'Child profile and KidSpace account', kept: 'Until a parent deletes it; then erased within 30 days', child: true },
  { data: 'Deleted accounts', kept: 'Erased within 30 days of the request', child: false },
  { data: 'Backups', kept: 'Roll off within 30 days', child: true },
  { data: 'Co-parent messages and shared family records', kept: 'While the family file is active, and 7 years after it closes', child: false },
  { data: 'Audit logs and the case event log (records of who did what, and when)', kept: '7 years from when each entry is made; longer if a legal hold applies', child: false },
];

export interface Subprocessor {
  name: string;
  role: string;
  childData: string;
}

/** Mirrors docs/legal/SUBPROCESSORS.md. */
export const SUBPROCESSORS: Subprocessor[] = [
  { name: 'Supabase', role: 'Database, sign-in, file storage, realtime updates and backups', childData: 'Yes. Stores what we keep.' },
  { name: 'Render', role: 'Hosts our API', childData: 'Passes through while requests are handled' },
  { name: 'Vercel', role: 'Hosts our website and web app', childData: 'Passes through while pages load' },
  { name: 'Daily.co', role: 'Video and voice calls. Records only when a call is flagged or court-required; recordings are copied to us and deleted from Daily.', childData: 'Live calls; recordings when triggered' },
  { name: 'Anthropic', role: 'AI (Claude) for automated safety checks of messages, images and monitored-call text, plus agreement help, document reading and our help assistant', childData: 'Chat text, images and call text for safety checks' },
  { name: 'Deepgram', role: 'Turns the adult’s microphone into text during monitored calls. Sent with Deepgram’s opt-out, so the audio is not used to train its models.', childData: 'Adult audio clips only; may pick up a child’s voice in the room' },
  { name: 'Mux', role: 'Video delivery for the KidSpace library, with no viewer tracking for children', childData: 'Plays video; no child identifiers' },
  { name: 'Stripe', role: 'Payments, and the $0.50 card charge (refunded straight away) used to verify parental consent', childData: 'No. Parent card data only.' },
  { name: 'Sentry', role: 'Error monitoring. No IP addresses and no screen recording on child screens.', childData: 'Error reports only' },
  { name: 'Google Analytics', role: 'Analytics on our website and parent pages', childData: 'No. Never on child screens.' },
  { name: 'Upstash', role: 'Rate limiting and short-lived security counters', childData: 'Short-lived counters only' },
  { name: 'Resend', role: 'Email to adults (sign-in, invitations, notices; marketing only if you opt in)', childData: 'No' },
  { name: 'Mapbox', role: 'Maps for parents’ custody-exchange check-ins', childData: 'No. Parent location only, when turned on.' },
  { name: 'Browser push services', role: 'Deliver notifications you turn on (Google, Apple or Mozilla, depending on your browser)', childData: 'Delivery only' },
];
