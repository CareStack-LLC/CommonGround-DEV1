/**
 * KidSpace call windows, Goodnight calls and the shared activity history.
 *
 * The server enforces call windows when a call starts; these helpers only
 * read and manage them, and start Goodnight calls.
 */

import { fetchAPI } from '@/lib/api';
import { hasSession } from '@/lib/participant-session';

let apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
if (apiUrl.endsWith('/')) apiUrl = apiUrl.slice(0, -1);
if (!apiUrl.endsWith('/api/v1')) apiUrl += '/api/v1';
const API_URL = apiUrl;

export interface CallWindowRule {
  id: string;
  occasion: 'daily' | 'child_birthday';
  days_of_week: number[];
  start_time: string | null;
  end_time: string | null;
  label: string | null;
  description: string;
  status: 'pending' | 'active' | 'declined' | 'retired';
  proposed_by: string;
  proposed_by_me: boolean;
  approved_by_me: boolean;
  waiting_for_me: boolean;
  retire_requested_by: string | null;
  retire_waiting_for_me: boolean;
  created_at: string;
}

export interface ParentCallState {
  parent_id: string;
  first_name: string;
  has_child_now: boolean | null;
  can_call_now: boolean;
  reason: string;
  next_window_label?: string | null;
  next_window_at?: string | null;
}

export interface FamilyCallWindows {
  family_file_id: string;
  timezone: string;
  rules: CallWindowRule[];
  goodnight_minutes: number;
  goodnight_max_minutes: number;
  children: { child_id: string; first_name: string; parents: ParentCallState[] }[];
}

export interface CallWindowRuleInput {
  occasion: 'daily' | 'child_birthday';
  days_of_week: number[];
  start_time?: string;
  end_time?: string;
  label?: string;
}

export interface GoodnightStatus {
  session_id: string;
  minutes: number;
  content_kind: 'story' | 'game';
  content_id: string | null;
  content_title: string | null;
  timer_ends_at: string;
  ends_at: string;
  seconds_left: number;
  goodbye_seconds_left: number;
  ended: boolean;
  /** False while ringing: the timer starts when the call connects. */
  started: boolean;
}

export type GoodnightContent = { kind: 'story'; bookId?: string } | { kind: 'game'; gameId: string };

export interface ActivityItem {
  id: string;
  kind: 'call' | 'game' | 'book' | 'short' | 'goodnight';
  title: string;
  child_id: string;
  child_name: string;
  at: string;
  duration_seconds?: number | null;
}

export interface SharedActivityHistory {
  family_file_id: string;
  window_days: number;
  parents: { parent_id: string; first_name: string; is_me: boolean; items: ActivityItem[] }[];
}

/** An error the server sent with author-written wording (safe to show). */
export class CallTimeError extends Error {
  code?: string;
  nextWindowLabel?: string | null;
  status?: number;
  constructor(message: string, code?: string, nextWindowLabel?: string | null, status?: number) {
    super(message);
    this.name = 'CallTimeError';
    this.code = code;
    this.nextWindowLabel = nextWindowLabel;
    this.status = status;
  }
}

async function childFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The child's HttpOnly session cookie authenticates this; JS only checks
  // the non-secret "signed in" marker.
  if (!hasSession('child')) throw new CallTimeError('Please sign in again.');
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof json?.detail === 'string' ? json.detail : "That didn't work. Try again in a little while.";
    throw new CallTimeError(message, json?.code, json?.next_window_label ?? null, response.status);
  }
  return json as T;
}

function goodnightQuery(content?: GoodnightContent): string {
  const q = new URLSearchParams({ preset: 'goodnight' });
  if (content?.kind === 'game') {
    q.set('goodnight_content', 'game');
    q.set('goodnight_content_id', content.gameId);
  } else if (content?.kind === 'story') {
    q.set('goodnight_content', 'story');
    if (content.bookId) q.set('goodnight_content_id', content.bookId);
  }
  return q.toString();
}

export const callWindowsAPI = {
  getFamily(familyFileId: string): Promise<FamilyCallWindows> {
    return fetchAPI<FamilyCallWindows>(`/call-windows/family/${familyFileId}`);
  },
  propose(familyFileId: string, data: CallWindowRuleInput): Promise<CallWindowRule> {
    return fetchAPI<CallWindowRule>(`/call-windows/family/${familyFileId}/rules`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  approve(ruleId: string): Promise<CallWindowRule> {
    return fetchAPI<CallWindowRule>(`/call-windows/rules/${ruleId}/approve`, { method: 'POST' });
  },
  decline(ruleId: string): Promise<CallWindowRule> {
    return fetchAPI<CallWindowRule>(`/call-windows/rules/${ruleId}/decline`, { method: 'POST' });
  },
  retire(ruleId: string): Promise<CallWindowRule> {
    return fetchAPI<CallWindowRule>(`/call-windows/rules/${ruleId}/retire`, { method: 'POST' });
  },
  keep(ruleId: string): Promise<CallWindowRule> {
    return fetchAPI<CallWindowRule>(`/call-windows/rules/${ruleId}/keep`, { method: 'POST' });
  },
  setGoodnightMinutes(familyFileId: string, minutes: number): Promise<{ goodnight_minutes: number }> {
    return fetchAPI(`/call-windows/family/${familyFileId}/settings`, {
      method: 'PUT',
      body: JSON.stringify({ goodnight_minutes: minutes }),
    });
  },
  childStatus(): Promise<{ parents: ParentCallState[]; goodnight_minutes: number }> {
    return childFetch('/call-windows/child/status');
  },
};

export const goodnightAPI = {
  /** Parent starts a Goodnight call with a child. Returns the new session. */
  startAsParent(familyFileId: string, childId: string, content?: GoodnightContent): Promise<{ id: string }> {
    return fetchAPI<{ id: string }>(`/kidcoms/sessions?${goodnightQuery(content)}`, {
      method: 'POST',
      body: JSON.stringify({
        family_file_id: familyFileId,
        child_id: childId,
        session_type: 'video_call',
        title: 'Goodnight call',
      }),
    });
  },
  /** Child starts a Goodnight call with a parent. Returns join details. */
  startAsChild(
    contactType: 'parent_a' | 'parent_b',
    parentId: string,
    content?: GoodnightContent,
  ): Promise<{ session_id: string; room_url: string; token: string; participant_name: string }> {
    return childFetch(`/kidcoms/sessions/child/create?${goodnightQuery(content)}`, {
      method: 'POST',
      body: JSON.stringify({ contact_type: contactType, contact_id: parentId, session_type: 'video_call' }),
    });
  },
  status(sessionId: string, role: 'parent' | 'child'): Promise<GoodnightStatus> {
    return role === 'child'
      ? childFetch<GoodnightStatus>(`/call-windows/child/goodnight/${sessionId}`)
      : fetchAPI<GoodnightStatus>(`/call-windows/goodnight/${sessionId}`);
  },
  end(sessionId: string, role: 'parent' | 'child'): Promise<GoodnightStatus> {
    return role === 'child'
      ? childFetch<GoodnightStatus>(`/call-windows/child/goodnight/${sessionId}/end`, { method: 'POST' })
      : fetchAPI<GoodnightStatus>(`/call-windows/goodnight/${sessionId}/end`, { method: 'POST' });
  },
};

/** One child's movies, books and calls (PAR-04). Parents only. */
export interface ChildActivityItem {
  id: string;
  kind: 'movie' | 'book' | 'call';
  title: string;
  at: string;
  duration_seconds?: number | null;
  with_whom?: string | null;
  call_type?: 'video' | 'voice' | null;
}

export interface ChildActivity {
  child_id: string;
  child_name: string;
  family_file_id: string;
  window_days: number;
  items: ChildActivityItem[];
}

export const activityHistoryAPI = {
  get(familyFileId: string, childId?: string): Promise<SharedActivityHistory> {
    const q = childId ? `?child_id=${encodeURIComponent(childId)}` : '';
    return fetchAPI<SharedActivityHistory>(`/kidspace-activity/family/${familyFileId}${q}`);
  },
  child(childId: string): Promise<ChildActivity> {
    return fetchAPI<ChildActivity>(`/kidspace-activity/children/${encodeURIComponent(childId)}`);
  },
};

/** Calm games a Goodnight call can open into (ids match the arcade). */
export const GOODNIGHT_GAMES = [
  { id: 'memory-game', title: 'Memory match' },
  { id: 'drawing-pad', title: 'Drawing pad' },
] as const;

/** KidSpace guided setup (PAR-03): which steps each child has done. */
export type KidSpaceSetupStepKey = 'consent' | 'login' | 'screen_time' | 'contacts' | 'content';

export interface KidSpaceSetupStep {
  key: KidSpaceSetupStepKey;
  title: string;
  done: boolean;
  optional: boolean;
  detail?: string | null;
}

export interface KidSpaceChildSetup {
  child_id: string;
  first_name: string;
  complete: boolean;
  next_step: KidSpaceSetupStepKey | null;
  steps: KidSpaceSetupStep[];
}

export interface KidSpaceSetup {
  family_file_id: string;
  children: KidSpaceChildSetup[];
}

export const kidspaceSetupAPI = {
  get(familyFileId: string): Promise<KidSpaceSetup> {
    return fetchAPI<KidSpaceSetup>(`/kidspace-setup/${encodeURIComponent(familyFileId)}`);
  },
};
