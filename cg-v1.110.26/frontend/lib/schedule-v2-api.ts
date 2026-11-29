/**
 * Client for the schedule engine endpoints (backend: api/v1/endpoints/schedule_v2.py):
 * custody tracker days, schedule change requests (swaps) and the private calendar feed.
 */
import { fetchAPI } from '@/lib/api';

const BASE = '/schedule-v2';

// ---------------------------------------------------------------------------
// Custody tracker
// ---------------------------------------------------------------------------

/** How a day's actual parent was worked out (backend DeterminationMethod). */
export type CustodyDayMethod =
  | 'scheduled'
  | 'exchange_completed'
  | 'missed_exchange'
  | 'manual_override'
  | 'check_in'
  | 'backfilled';

export interface CustodyDay {
  /** YYYY-MM-DD, the family's local date; counts the overnight (11 PM). */
  day: string;
  planned_parent_id: string | null;
  actual_parent_id: string | null;
  method: CustodyDayMethod | string;
  disputed: boolean;
}

export interface CustodyDaysResponse {
  timezone: string;
  parent_a_id: string;
  parent_b_id: string | null;
  days: CustodyDay[];
  /** parent id -> planned overnights in the range */
  planned_overnights: Record<string, number>;
  /** parent id -> actual overnights in the range, up to today */
  actual_overnights_to_date: Record<string, number>;
  missed_days: number;
  disputed_days: number;
}

/** `start` inclusive, `end` exclusive (YYYY-MM-DD). */
export function getCustodyDays(
  familyFileId: string,
  start: string,
  end: string,
  childId?: string,
): Promise<CustodyDaysResponse> {
  const q = new URLSearchParams({ start, end });
  if (childId) q.set('child_id', childId);
  return fetchAPI<CustodyDaysResponse>(
    `${BASE}/family-files/${familyFileId}/custody-days?${q.toString()}`,
    { silent: true },
  );
}

// ---------------------------------------------------------------------------
// Schedule change requests
// ---------------------------------------------------------------------------

export type ChangeRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired';

export interface ChangeRequest {
  id: string;
  status: ChangeRequestStatus | string;
  requested_by: string;
  /** Who has the children during the window if approved. */
  custodial_parent_id: string;
  /** Family-local, no offset: "2026-12-05T10:00:00". */
  start_local: string;
  end_local: string;
  reason: string;
  /** Naive UTC. */
  expires_at: string;
  response_note: string | null;
}

export interface ChangeRequestInput {
  /** Family-local, no offset: "2026-12-05T10:00:00". */
  start_local: string;
  end_local: string;
  /** Who has the children in this window: the requester ("me") or the other parent. */
  with_parent: 'me' | 'other';
  reason: string;
  expires_in_hours?: number;
}

export function listChangeRequests(familyFileId: string): Promise<ChangeRequest[]> {
  return fetchAPI<ChangeRequest[]>(`${BASE}/family-files/${familyFileId}/change-requests`, {
    silent: true,
  });
}

export function createChangeRequest(familyFileId: string, body: ChangeRequestInput): Promise<ChangeRequest> {
  return fetchAPI<ChangeRequest>(`${BASE}/family-files/${familyFileId}/change-requests`, {
    method: 'POST',
    body: JSON.stringify(body),
    silent: true,
  });
}

export function respondToChangeRequest(
  requestId: string,
  approve: boolean,
  note?: string,
): Promise<ChangeRequest> {
  return fetchAPI<ChangeRequest>(`${BASE}/change-requests/${requestId}/respond`, {
    method: 'POST',
    body: JSON.stringify({ approve, note: note?.trim() || null }),
    silent: true,
  });
}

export function cancelChangeRequest(requestId: string): Promise<ChangeRequest> {
  return fetchAPI<ChangeRequest>(`${BASE}/change-requests/${requestId}/cancel`, {
    method: 'POST',
    silent: true,
  });
}

// ---------------------------------------------------------------------------
// Private calendar feed
// ---------------------------------------------------------------------------

export interface CalendarFeed {
  url: string;
  /** Naive UTC; when this parent last reset the link, or null. */
  rotated_at: string | null;
}

export function getCalendarFeed(familyFileId: string): Promise<CalendarFeed> {
  return fetchAPI<CalendarFeed>(`${BASE}/family-files/${familyFileId}/calendar-feed`, { silent: true });
}

export function rotateCalendarFeed(familyFileId: string): Promise<CalendarFeed> {
  return fetchAPI<CalendarFeed>(`${BASE}/family-files/${familyFileId}/calendar-feed/rotate`, {
    method: 'POST',
    silent: true,
  });
}
