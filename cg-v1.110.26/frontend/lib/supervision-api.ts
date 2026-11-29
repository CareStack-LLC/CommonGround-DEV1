/**
 * Supervised visits, parent side (feature flag: supervised_visits).
 *
 * Backend: app/api/v1/endpoints/supervision.py, app/services/supervision.py.
 * Rules ("profiles") are per supervised parent in a family file and cover
 * every KidSpace call that parent has with the family's children. A parent
 * proposes rules; the other parent approves them. Court-ordered rules can
 * only change by court order.
 */

import { fetchAPI } from '@/lib/api';

/** 0 = Monday … 6 = Sunday (Python weekday), times HH:MM in the family's time zone. */
export interface SupervisionWindow {
  weekday: number;
  start: string;
  end: string;
}

export type SupervisionSource = 'court_order' | 'parents_agreed';
export type SupervisionProfileStatus = 'pending' | 'active' | 'revoked';

export interface SupervisionProfile {
  id: string;
  supervised_parent_id: string;
  prohibited_topics: string[];
  max_duration_minutes: number;
  allowed_windows: SupervisionWindow[] | null;
  source: SupervisionSource | string;
  status: SupervisionProfileStatus | string;
  created_by: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string | null;
}

export interface SupervisionProfileProposal {
  /** "me" = the signed-in parent is supervised; "other" = the other parent. */
  supervised: 'me' | 'other';
  prohibited_topics?: string[];
  /** 10–240 */
  max_duration_minutes: number;
  allowed_windows?: SupervisionWindow[] | null;
}

export type SupervisedSessionStatus = 'active' | 'paused' | 'ended';
export type SupervisedSessionOutcome =
  | 'completed'
  | 'ended_for_violation'
  | 'ended_no_monitoring'
  | 'ended_time_limit';

export interface SupervisedSessionSummary {
  id: string;
  kidcoms_session_id: string;
  child_id: string | null;
  supervised_parent_id: string;
  status: SupervisedSessionStatus | string;
  outcome: SupervisedSessionOutcome | string | null;
  started_at: string;
  ended_at: string | null;
  strikes: number;
}

export type TimelineKind =
  | 'consent'
  | 'transcript'
  | 'flag'
  | 'warning'
  | 'pause'
  | 'resume'
  | 'end'
  | 'gap';

export interface SupervisionReport {
  session_id: string;
  family_file_id: string;
  child_id: string | null;
  supervised_parent_id: string;
  max_duration_minutes: number;
  status: SupervisedSessionStatus | string;
  outcome: SupervisedSessionOutcome | string | null;
  started_at: string;
  ended_at: string | null;
  duration_minutes: number;
  strikes: number;
  flags: Array<{ at: string; text: string | null; rule?: string | null; reason?: string | null; strike?: number }>;
  timeline: Array<{ seq: number; at: string; kind: TimelineKind | string; text: string | null }>;
  integrity: { chain_valid: boolean; final_hash: string; events: number };
  assurance: { mode: string; note: string };
}

export const supervisionAPI = {
  listProfiles(familyFileId: string): Promise<SupervisionProfile[]> {
    return fetchAPI<SupervisionProfile[]>(`/supervision/family-files/${familyFileId}/profiles`);
  },
  proposeProfile(familyFileId: string, body: SupervisionProfileProposal): Promise<SupervisionProfile> {
    return fetchAPI<SupervisionProfile>(`/supervision/family-files/${familyFileId}/profiles`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  approveProfile(profileId: string): Promise<SupervisionProfile> {
    return fetchAPI<SupervisionProfile>(`/supervision/profiles/${profileId}/approve`, { method: 'POST' });
  },
  revokeProfile(profileId: string): Promise<SupervisionProfile> {
    return fetchAPI<SupervisionProfile>(`/supervision/profiles/${profileId}/revoke`, { method: 'POST' });
  },
  listSessions(familyFileId: string, childId?: string | null): Promise<SupervisedSessionSummary[]> {
    const q = childId ? `?child_id=${encodeURIComponent(childId)}` : '';
    return fetchAPI<SupervisedSessionSummary[]>(`/supervision/family-files/${familyFileId}/sessions${q}`);
  },
  getReport(sessionId: string): Promise<SupervisionReport> {
    return fetchAPI<SupervisionReport>(`/supervision/sessions/${sessionId}/report`);
  },
};

// ---------------------------------------------------------------------------
// Plain-words labels (status is never shown by colour alone)
// ---------------------------------------------------------------------------

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function formatWindow(w: SupervisionWindow): string {
  return `${WEEKDAYS[w.weekday] ?? 'Day'} ${formatClock(w.start)} to ${formatClock(w.end)}`;
}

export function sourceLabel(source: string): string {
  return source === 'court_order' ? 'Court order' : 'Both parents agreed';
}

export function sessionStatusLabel(s: Pick<SupervisedSessionSummary, 'status' | 'outcome'>): string {
  if (s.status === 'active') return 'In progress';
  if (s.status === 'paused') return 'Paused';
  return outcomeLabel(s.outcome);
}

export function outcomeLabel(outcome: string | null | undefined): string {
  switch (outcome) {
    case 'completed':
      return 'Ended normally';
    case 'ended_for_violation':
      return 'Ended because the visit rules were broken';
    case 'ended_no_monitoring':
      return 'Ended because supervision audio stopped';
    case 'ended_time_limit':
      return 'Ended at the time limit';
    default:
      return 'Ended';
  }
}

export const TIMELINE_LABELS: Record<string, string> = {
  consent: 'Supervision started',
  transcript: 'Said',
  flag: 'Rule flagged',
  warning: 'Private warning',
  pause: 'Visit paused',
  resume: 'Visit resumed',
  end: 'Visit ended',
  gap: 'Audio gap',
};

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet';
  // Backend timestamps are naive UTC.
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
