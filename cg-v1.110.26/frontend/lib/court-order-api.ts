/**
 * Court-order import (schedule engine v2): upload -> review -> adopt -> confirm.
 *
 * Backend: app/api/v1/endpoints/schedule_v2.py. Every call uses fetchAPI except
 * the upload, which uses XHR so the page can show upload progress (fetchAPI
 * always sends JSON and has no progress events).
 */

import { API_BASE_URL, APIError, fetchAPI, getAccessToken } from '@/lib/api';

export type ParentLetter = 'A' | 'B';

export type PatternName =
  | 'week_on_week_off'
  | '2-2-3'
  | '2-2-5-5'
  | '3-4-4-3'
  | 'every_other_weekend'
  | 'custom'
  | 'primary_with_visits';

export type SeasonPattern = 'week_on_week_off' | '2-2-3' | '2-2-5-5' | '3-4-4-3' | 'custom';

export interface VisitRule {
  kind: 'weekly' | 'month_weekends';
  parent: ParentLetter;
  start_weekday: number; // 0 = Monday
  start_time: string; // "HH:MM:SS"
  end_weekday: number;
  end_time: string;
  every_other: boolean;
  weekends: number[];
}

export interface HolidayRule {
  name: string;
  date_kind: 'fixed' | 'nth_weekday' | 'easter';
  month?: number | null;
  day?: number | null;
  weekday?: number | null;
  n?: number | null;
  start_offset_days: number;
  duration_days: number;
  start_time: string;
  end_time: string;
  assignment: 'A' | 'B' | 'A_even_years' | 'A_odd_years';
}

export interface SeasonOverride {
  name: string;
  start_month: number;
  start_day: number;
  end_month: number;
  end_day: number;
  pattern: SeasonPattern;
  custom_cycle?: ParentLetter[] | null;
  first_parent: ParentLetter;
}

export interface ScheduleRules {
  pattern: PatternName;
  anchor_date: string; // YYYY-MM-DD
  timezone: string;
  exchange_time: string;
  first_parent: ParentLetter;
  custom_cycle?: ParentLetter[] | null;
  weekend_start_weekday: number;
  weekend_start_time: string;
  weekend_end_weekday: number;
  weekend_end_time: string;
  visits: VisitRule[];
  holidays: HolidayRule[];
  seasons: SeasonOverride[];
}

export interface ChildSupportTerms {
  payer?: ParentLetter | null;
  amount?: number | null;
  frequency?: 'weekly' | 'biweekly' | 'monthly' | 'other' | null;
  notes?: string | null;
}

export interface FirstRefusalTerms {
  enabled: boolean;
  threshold_hours?: number | null;
  notes?: string | null;
}

export interface CourtOrderTerms {
  exchange_location?: string | null;
  decision_making?: 'joint' | 'A' | 'B' | 'other' | null;
  decision_making_notes?: string | null;
  right_of_first_refusal?: FirstRefusalTerms | null;
  child_support?: ChildSupportTerms | null;
}

/** The extraction as stored (CustodyOrderExtraction); only the fields the UI reads. */
export interface CourtOrderExtraction {
  case_number?: string | null;
  petitioner_name?: string | null;
  respondent_name?: string | null;
  physical_custody?: string;
  legal_custody?: string;
  exchange_rules?: {
    exchange_start_address?: string | null;
    exchange_end_address?: string | null;
    curbside_exchange?: boolean;
    other_rules?: string | null;
  } | null;
  holiday_schedule?: Array<{ holiday_name: string; holiday_type?: string }>;
  child_support?: {
    payer?: string | null;
    amount?: number | null;
    frequency?: string | null;
    notes?: string | null;
  } | null;
  right_of_first_refusal?: { enabled?: boolean; threshold_hours?: number | null; notes?: string | null } | null;
  extraction_confidence?: number;
  fields_needing_review?: string[];
  field_confidence?: Record<string, number>;
}

export interface AdoptedPlan {
  agreement_id: string;
  status: string;
  parent_a_confirmed: boolean;
  parent_b_confirmed: boolean;
  petitioner_is?: ParentLetter | null;
  rules?: ScheduleRules | null;
  terms?: CourtOrderTerms | null;
}

export type ExtractionStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'needs_review';

export interface CourtOrderReview {
  upload_id: string;
  status: ExtractionStatus;
  filename?: string | null;
  family_file_id?: string | null;
  viewer_parent?: ParentLetter | null;
  error?: string | null;
  confidence?: number | null;
  petitioner_is: ParentLetter;
  extraction?: CourtOrderExtraction | null;
  proposed_rules?: ScheduleRules | null;
  warnings: string[];
  parent_a_days_12wk?: number | null;
  parent_b_days_12wk?: number | null;
  adopted?: AdoptedPlan | null;
}

export interface CourtOrderListItem {
  upload_id: string;
  filename: string;
  status: ExtractionStatus;
  uploaded_at?: string | null;
  confidence?: number | null;
  agreement_id?: string | null;
  agreement_status?: string | null;
}

export interface PreviewBlock {
  parent: ParentLetter;
  parent_id: string | null;
  start_local: string; // naive local ISO
  end_local: string;
  source: string;
}

export interface PreviewHandoff {
  at_local: string;
  from_parent_id: string | null;
  to_parent_id: string | null;
  source: string;
}

export interface SchedulePreview {
  timezone: string;
  rules: ScheduleRules;
  rules_origin: string;
  blocks: PreviewBlock[];
  handoffs: PreviewHandoff[];
  parent_a_days: number;
  parent_b_days: number;
  warnings: string[];
}

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const ACCEPTED_TYPES =
  'application/pdf,image/jpeg,image/png,image/webp,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.jpg,.jpeg,.png,.webp,.docx';

function errorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const d = data as { detail?: unknown; error?: { message?: string } };
    if (typeof d.detail === 'string') return d.detail;
    if (d.error?.message) return d.error.message;
  }
  return fallback;
}

/**
 * Upload with progress. Resolves with the new upload id; rejects with an
 * APIError (status 0 for network errors, -1 when aborted).
 */
export function uploadCourtOrder(
  familyFileId: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ upload_id: string; status: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/schedule-v2/family-files/${familyFileId}/court-orders`);
    xhr.withCredentials = true;
    const token = getAccessToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.responseType = 'json';

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && data?.upload_id) {
        onProgress(1);
        resolve(data);
      } else {
        reject(new APIError(errorMessage(data, 'The upload failed. Please try again.'), xhr.status, data));
      }
    };
    xhr.onerror = () =>
      reject(new APIError('We couldn’t reach the server. Check your connection and try again.', 0));
    xhr.onabort = () => reject(new APIError('Upload cancelled.', -1));
    if (signal) {
      if (signal.aborted) {
        reject(new APIError('Upload cancelled.', -1));
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

export const courtOrderAPI = {
  list(familyFileId: string) {
    return fetchAPI<CourtOrderListItem[]>(`/schedule-v2/family-files/${familyFileId}/court-orders`, {
      silent: true,
    });
  },

  review(uploadId: string, petitionerIs: ParentLetter = 'A') {
    return fetchAPI<CourtOrderReview>(
      `/schedule-v2/court-orders/${uploadId}?petitioner_is=${petitionerIs}`,
      { silent: true },
    );
  },

  /** Day-by-day preview; with `rules` it previews the edited schedule. Writes nothing. */
  preview(
    uploadId: string,
    body: { petitioner_is: ParentLetter; rules?: ScheduleRules | null },
    opts: { start?: string; days?: number; signal?: AbortSignal } = {},
  ) {
    const q = new URLSearchParams();
    if (opts.start) q.set('start', opts.start);
    q.set('days', String(opts.days ?? 84));
    return fetchAPI<SchedulePreview>(`/schedule-v2/court-orders/${uploadId}/preview?${q}`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal: opts.signal,
      silent: true,
    });
  },

  adopt(uploadId: string, body: { petitioner_is: ParentLetter; rules: ScheduleRules; terms: CourtOrderTerms }) {
    return fetchAPI<{ agreement_id: string; status: string; reused: boolean }>(
      `/schedule-v2/court-orders/${uploadId}/adopt`,
      { method: 'POST', body: JSON.stringify(body), silent: true },
    );
  },

  /** Records this parent's confirmation (the standard agreement approval). */
  confirm(agreementId: string) {
    return fetchAPI<{ id: string; status: string; petitioner_approved: boolean; respondent_approved: boolean }>(
      `/agreements/${agreementId}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ notes: 'Confirmed from court-order import', disclaimer_accepted: true }),
        silent: true,
      },
    );
  },
};
