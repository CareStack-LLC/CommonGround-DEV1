/**
 * Circle contact recording consent (GET/POST /circle-calls/consent).
 *
 * These endpoints take the Circle contact's own token (`circle_token`), not a
 * parent's, so this can't go through `fetchAPI` (which sends the parent token
 * and redirects to the parent login on 401). It mirrors the circle-auth
 * fetch used by `circleCallsAPI` in lib/api.ts, but keeps the HTTP status.
 */
import { API_BASE_URL, APIError } from '@/lib/api';

/** Must match CURRENT_CONSENT_VERSION in backend/app/services/circle_call_consent.py. */
export const CIRCLE_CALL_CONSENT_VERSION = '2026-11-29-draft-1';

export interface CircleCallConsentStatus {
  consented: boolean;
  current_version: string;
  text_version: string | null;
  consented_at: string | null;
}

async function circleFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = typeof window === 'undefined' ? null : localStorage.getItem('circle_token');
  if (!token) throw new APIError('Circle user not authenticated', 401);
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
  const isJSON = res.headers.get('content-type')?.includes('application/json');
  const data = isJSON ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new APIError(data?.detail || data?.error?.message || `HTTP ${res.status}`, res.status, data);
  }
  return data as T;
}

export const circleConsentAPI = {
  getStatus(): Promise<CircleCallConsentStatus> {
    return circleFetch<CircleCallConsentStatus>('/circle-calls/consent');
  },
  agree(): Promise<CircleCallConsentStatus> {
    return circleFetch<CircleCallConsentStatus>('/circle-calls/consent', {
      method: 'POST',
      body: JSON.stringify({ agreed: true, text_version: CIRCLE_CALL_CONSENT_VERSION }),
    });
  },
};

/**
 * True when a call endpoint refused because the contact hasn't agreed yet
 * (409 `consent_required`). Works for both `APIError` and the plain `Error`
 * thrown by the circle-auth fetch in lib/api.ts (message = the detail).
 */
export function isConsentRequiredError(err: unknown): boolean {
  if (err instanceof APIError && err.status === 409) return true;
  return err instanceof Error && err.message === 'consent_required';
}
