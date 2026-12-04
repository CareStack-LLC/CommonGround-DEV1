import { APIError, fetchAPI } from '@/lib/api';
import { bodyHasCode } from '@/lib/error-code';

/** Exact detail the server returns when a child has no verified parental consent. */
export const CONSENT_REQUIRED_CODE = 'parental_consent_required';

export function isConsentRequiredError(err: unknown): boolean {
  if (err instanceof APIError && err.status === 403 && bodyHasCode(err.data, CONSENT_REQUIRED_CODE)) {
    return true;
  }
  return err instanceof Error && err.message === CONSENT_REQUIRED_CODE;
}

export interface ConsentNoticeSection {
  id: string;
  title: string;
  body?: string[];
  items?: string[];
}

export interface ConsentNotice {
  version: string;
  sections: ConsentNoticeSection[];
  retention_policy_url: string;
  verification_amount_cents: number;
}

export type ConsentMethod = 'card_transaction' | 'paid_subscription';

export interface ConsentRecord {
  id: string;
  child_id: string;
  status: 'pending' | 'active' | 'withdrawn' | 'failed';
  method: ConsentMethod;
  notice_version: string;
  granted_by: string | null;
  granted_at: string | null;
  withdrawn_by: string | null;
  withdrawn_at: string | null;
  refund_status: string | null;
  notice_is_current: boolean;
}

export interface ChildConsentStatus {
  child_id: string;
  active: boolean;
  consent: ConsentRecord | null;
  last_withdrawn: ConsentRecord | null;
  current_notice_version: string;
  data_deletion_endpoint: string;
  subscription_may_qualify?: boolean;
}

export interface FamilyConsentStatus {
  current_notice_version: string;
  subscription_may_qualify: boolean;
  children: ChildConsentStatus[];
}

export interface CardStartResponse {
  status: 'pending' | 'already_active';
  consent_id: string;
  client_secret?: string;
  payment_intent_status?: string;
  amount_cents?: number;
}

const BASE = '/parental-consent';

export const parentalConsentAPI = {
  getNotice(): Promise<ConsentNotice> {
    return fetchAPI<ConsentNotice>(`${BASE}/notice`);
  },
  getFamilyStatus(familyFileId: string): Promise<FamilyConsentStatus> {
    return fetchAPI<FamilyConsentStatus>(`${BASE}/family/${familyFileId}`);
  },
  getChildStatus(childId: string): Promise<ChildConsentStatus> {
    return fetchAPI<ChildConsentStatus>(`${BASE}/${childId}`);
  },
  startCard(childId: string, noticeVersion: string): Promise<CardStartResponse> {
    return fetchAPI<CardStartResponse>(`${BASE}/${childId}/card/start`, {
      method: 'POST',
      body: JSON.stringify({ notice_version: noticeVersion, acknowledged: true }),
    });
  },
  completeCard(childId: string, consentId: string): Promise<{ active: boolean; consent: ConsentRecord }> {
    return fetchAPI(`${BASE}/${childId}/card/complete`, {
      method: 'POST',
      body: JSON.stringify({ consent_id: consentId }),
    });
  },
  grantViaSubscription(childId: string, noticeVersion: string): Promise<{ active: boolean; consent: ConsentRecord }> {
    return fetchAPI(`${BASE}/${childId}/subscription`, {
      method: 'POST',
      body: JSON.stringify({ notice_version: noticeVersion, acknowledged: true }),
    });
  },
  withdraw(childId: string, reason?: string): Promise<{ active: boolean; data_deletion_endpoint: string }> {
    return fetchAPI(`${BASE}/${childId}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || null }),
    });
  },
};

export function methodLabel(method: ConsentMethod): string {
  return method === 'paid_subscription' ? 'Paid subscription' : 'Card check (refunded)';
}
