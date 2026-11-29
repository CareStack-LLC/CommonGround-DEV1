/**
 * ClearFund expense approval (feature flag: expense_approval).
 *
 * With the flag on, an expense a parent adds as a request starts as
 * `pending_approval`. The other parent approves it (it becomes `open` and
 * can be paid) or declines it with a reason (`declined`, never payable).
 *
 * Backend: POST /clearfund/obligations/{id}/respond
 *   body { approve: boolean, reason?: string }  (reason required to decline)
 */

import { fetchAPI, type Obligation } from '@/lib/api';

/** Statuses the shared `ObligationStatus` type doesn't list yet. */
export type ApprovalStatus = 'pending_approval' | 'declined';

/** The obligation shape the API returns (it also carries family_file_id). */
export type ObligationWithApproval = Omit<Obligation, 'status'> & {
  status: Obligation['status'] | ApprovalStatus;
  family_file_id?: string | null;
};

export const expenseApprovalAPI = {
  /** Approve (optional note) or decline (reason required) a new expense. */
  respond(obligationId: string, approve: boolean, reason?: string): Promise<ObligationWithApproval> {
    const trimmed = reason?.trim();
    return fetchAPI<ObligationWithApproval>(`/clearfund/obligations/${obligationId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ approve, reason: trimmed ? trimmed : null }),
    });
  },
};

export function isAwaitingApproval(o: { status: string }): boolean {
  return o.status === 'pending_approval';
}

export function isDeclined(o: { status: string }): boolean {
  return o.status === 'declined';
}

/** Pay buttons only make sense once the expense is approved and still open. */
export function canPay(o: { status: string }): boolean {
  return o.status === 'open' || o.status === 'partially_funded';
}

/** The family the obligation belongs to, for feature-flag lookups. */
export function obligationFamilyId(o: Obligation | ObligationWithApproval): string | null {
  const withFamily = o as ObligationWithApproval;
  return withFamily.family_file_id || o.case_id || null;
}

/** The decline reason or approval note the backend appends to `notes`. */
export function approvalNote(notes: string | null | undefined, kind: 'Approved' | 'Declined'): string | null {
  if (!notes) return null;
  const lines = notes.split('\n').filter((l) => l.startsWith(`${kind}: `));
  const last = lines[lines.length - 1];
  return last ? last.slice(kind.length + 2).trim() : null;
}

export function formatUSD(amount: string | number): string {
  const n = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number.isFinite(n) ? n : 0);
}

/**
 * Who pays what, from the reader's side. `petitionerId` is parent A of the
 * family file (petitioner_share is parent A's share).
 */
export function splitForUser(
  o: Pick<Obligation, 'petitioner_share' | 'respondent_share'>,
  userId: string | null | undefined,
  petitionerId: string | null | undefined,
): { mine: string; theirs: string } | null {
  if (!userId || !petitionerId) return null;
  const iAmPetitioner = userId === petitionerId;
  return {
    mine: iAmPetitioner ? o.petitioner_share : o.respondent_share,
    theirs: iAmPetitioner ? o.respondent_share : o.petitioner_share,
  };
}
