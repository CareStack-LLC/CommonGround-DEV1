/**
 * ARIA family features, parent side.
 * Backend: app/api/v1/endpoints/aria_family.py (prefix /aria-family).
 *
 * Each parent keeps their own choices. Where the two parents differ on a
 * safety setting, the stricter one applies to the family (`effective`).
 * The weekly digest and notification channels are personal.
 */

import { fetchAPI } from '@/lib/api';

export type AriaStrictness = 'standard' | 'strict';

export interface AriaSafetySettings {
  strictness: AriaStrictness;
  watch_court_talk: boolean;
  watch_disparaging: boolean;
  watch_adult_topics: boolean;
  child_wellbeing_signal: boolean;
}

export interface AriaPersonalSettings {
  weekly_digest: boolean;
  notify_push: boolean;
  notify_email: boolean;
}

export type AriaMySettings = AriaSafetySettings & AriaPersonalSettings;

export interface WhatAriaChecks {
  channel: string;
  checks: string;
  acts: string;
}

export interface AriaFamilySettingsView {
  family_file_id: string;
  mine: AriaMySettings;
  other_parent: AriaSafetySettings | null;
  effective: AriaSafetySettings;
  rule: string;
  what_aria_checks: WhatAriaChecks[];
}

export interface AriaDigestPreview {
  week_ending: string;
  calls: number;
  call_minutes: number;
  messages: number;
  flags_by_category: Record<string, number>;
  paused_calls: number;
  ended_calls: number;
  child_wellbeing_signals: Record<string, number>;
}

export interface AriaCallAlert {
  call_session_id: string;
  call_kind: 'circle' | 'kidcoms';
  family_file_id: string;
  title: string;
  body: string;
  reason: string | null;
  at: string;
  end_call_available: boolean;
}

export const ariaFamilyAPI = {
  getSettings: (familyFileId: string) =>
    fetchAPI<AriaFamilySettingsView>(`/aria-family/families/${familyFileId}/settings`),

  updateSettings: (familyFileId: string, changes: Partial<AriaMySettings>) =>
    fetchAPI<AriaFamilySettingsView>(`/aria-family/families/${familyFileId}/settings`, {
      method: 'PUT',
      body: JSON.stringify(changes),
    }),

  digestPreview: (familyFileId: string) =>
    fetchAPI<AriaDigestPreview>(`/aria-family/families/${familyFileId}/digest-preview`),

  alerts: (familyFileId?: string | null) =>
    fetchAPI<{ alerts: AriaCallAlert[] }>(
      `/aria-family/alerts${familyFileId ? `?family_file_id=${encodeURIComponent(familyFileId)}` : ''}`,
      { silent: true },
    ),

  endCall: (sessionId: string) =>
    fetchAPI<{ ended: boolean; already_over: boolean }>(`/aria-family/calls/${sessionId}/end`, {
      method: 'POST',
    }),
};
