'use client';

import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ParentalConsentFlow } from './parental-consent-flow';
import { methodLabel, parentalConsentAPI, type ChildConsentStatus } from './consent-api';

interface ChildRef {
  id: string;
  name: string;
}

interface Props {
  familyFileId: string;
  childList: ChildRef[];
  /** Child to open and highlight (from a ?consent= link in the other-parent notice). */
  focusChildId?: string | null;
  /** Called after consent is given or withdrawn, so the page can refresh. */
  onChanged?: () => void;
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  // Server timestamps are naive UTC.
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * "Consent & privacy" for each child's KidSpace: status, notice version,
 * date, method, and Withdraw. Either parent can withdraw.
 */
export function ConsentPrivacySection({ familyFileId, childList, focusChildId, onChanged }: Props) {
  const [statuses, setStatuses] = useState<Record<string, ChildConsentStatus>>({});
  const [subscriptionMayQualify, setSubscriptionMayQualify] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [granting, setGranting] = useState<ChildRef | null>(null);
  const [withdrawing, setWithdrawing] = useState<ChildRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const focusRef = useRef<HTMLLIElement | null>(null);

  function load() {
    return parentalConsentAPI.getFamilyStatus(familyFileId)
      .then((res) => {
        const map: Record<string, ChildConsentStatus> = {};
        res.children.forEach((c) => { map[c.child_id] = c; });
        setStatuses(map);
        setSubscriptionMayQualify(res.subscription_may_qualify);
        setLoadError(null);
      })
      .catch(() => setLoadError("We couldn't load KidSpace permissions. Refresh the page to try again."));
  }

  useEffect(() => {
    void load();
  }, [familyFileId]);

  useEffect(() => {
    if (focusChildId && focusRef.current) focusRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusChildId, statuses]);

  async function confirmWithdraw() {
    if (!withdrawing) return;
    setBusy(true);
    setActionError(null);
    try {
      await parentalConsentAPI.withdraw(withdrawing.id);
      setNotice(`Permission withdrawn. ${withdrawing.name} has been signed out of KidSpace and nothing more is being collected.`);
      setWithdrawing(null);
      await load();
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error && err.message ? err.message : "We couldn't withdraw permission. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="consent-privacy-heading" className="bg-card border border-border rounded-2xl p-6 space-y-4">
      <div>
        <h2 id="consent-privacy-heading" className="text-lg font-bold text-foreground">Consent &amp; privacy</h2>
        <p className="text-sm text-muted-foreground">
          KidSpace collects information from your child only after a parent gives permission. Either parent can withdraw it.
        </p>
      </div>

      {loadError && <p role="alert" className="text-sm text-cg-error-dark">{loadError}</p>}
      {notice && <p role="status" className="text-sm text-cg-sage-dark bg-cg-sage-subtle rounded-lg px-3 py-2">{notice}</p>}

      <ul className="divide-y divide-border">
        {childList.map((child) => {
          const st = statuses[child.id];
          const consent = st?.consent;
          const focused = focusChildId === child.id;
          return (
            <li
              key={child.id}
              ref={focused ? focusRef : undefined}
              className={`py-4 flex flex-col sm:flex-row sm:items-center gap-3 ${focused ? 'bg-cg-sage-subtle/40 -mx-3 px-3 rounded-xl' : ''}`}
            >
              <div className="flex items-start gap-3 flex-1 min-w-0">
                {consent ? (
                  <ShieldCheck className="h-5 w-5 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{child.name}</p>
                  {!st ? (
                    <p className="text-sm text-muted-foreground">Checking…</p>
                  ) : consent ? (
                    <dl className="text-sm text-muted-foreground grid grid-cols-[auto_1fr] gap-x-3">
                      <dt>Status</dt><dd className="text-foreground">Permission given</dd>
                      <dt>Date</dt><dd>{formatDate(consent.granted_at)}</dd>
                      <dt>Method</dt><dd>{methodLabel(consent.method)}</dd>
                      <dt>Notice</dt>
                      <dd>
                        Version {consent.notice_version}
                        {!consent.notice_is_current && ' (a newer version is available)'}
                      </dd>
                    </dl>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {st.last_withdrawn
                        ? `Permission withdrawn on ${formatDate(st.last_withdrawn.withdrawn_at)}. KidSpace is off.`
                        : 'No permission yet. KidSpace is off for this child.'}
                    </p>
                  )}
                </div>
              </div>
              {st && (consent ? (
                <Button variant="outline" onClick={() => { setActionError(null); setWithdrawing(child); }}>
                  Withdraw
                </Button>
              ) : (
                <Button onClick={() => setGranting(child)}>Give permission</Button>
              ))}
            </li>
          );
        })}
      </ul>

      <Dialog open={!!granting} onOpenChange={(open) => { if (!open) setGranting(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>KidSpace permission{granting ? ` for ${granting.name}` : ''}</DialogTitle>
            <DialogDescription>Read the notice, then confirm you&apos;re a parent.</DialogDescription>
          </DialogHeader>
          {granting && (
            <ParentalConsentFlow
              childId={granting.id}
              childName={granting.name}
              subscriptionMayQualify={subscriptionMayQualify}
              onCancel={() => setGranting(null)}
              onComplete={() => {
                setGranting(null);
                void load();
                onChanged?.();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!withdrawing} onOpenChange={(open) => { if (!open) setWithdrawing(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Withdraw permission{withdrawing ? ` for ${withdrawing.name}` : ''}?</DialogTitle>
            <DialogDescription>
              {withdrawing?.name} will be signed out of KidSpace straight away and KidSpace will stop
              collecting information from them. The other parent will be told. Information already
              collected stays until you delete it.
            </DialogDescription>
          </DialogHeader>
          {actionError && <p role="alert" className="text-sm text-cg-error-dark">{actionError}</p>}
          <DialogFooter className="gap-3">
            <Button variant="outline" className="flex-1" onClick={() => setWithdrawing(null)} disabled={busy}>
              Keep permission
            </Button>
            <Button variant="destructive" className="flex-1" onClick={confirmWithdraw} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Withdraw'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
