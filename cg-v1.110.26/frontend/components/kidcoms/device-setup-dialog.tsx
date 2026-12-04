'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { myCircleAPI, type ChildUser } from '@/lib/api';
import { isConsentRequiredError, parentalConsentAPI } from '@/components/consent/consent-api';

interface Props {
  familyFileId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Parent → "Set up a child's device". Creates a one-time code (24h) the child
 * enters once on their tablet; afterwards they sign in with their picture
 * and PIN. Replaces copying a family link that anyone could reuse.
 */
export function DeviceSetupDialog({ familyFileId, open, onOpenChange }: Props) {
  const [children, setChildren] = useState<ChildUser[] | null>(null);
  // COPPA: a device can only be set up for a child with verified parental consent.
  const [consented, setConsented] = useState<Record<string, boolean>>({});
  const [code, setCode] = useState<{ setup_code: string; child_name: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      myCircleAPI.listChildUsers(familyFileId),
      parentalConsentAPI.getFamilyStatus(familyFileId).catch(() => null),
    ])
      .then(([r, consent]) => {
        const map: Record<string, boolean> = {};
        consent?.children.forEach((c) => { map[c.child_id] = c.active; });
        setConsented(map);
        // A withdrawn permission also switches the login off, so those
        // children are listed (as needing permission) even when inactive.
        setChildren(r.items.filter((c) => c.is_active || map[c.child_id] === false));
      })
      .catch(() => setError("We couldn't load your children's KidSpace accounts."));
  }, [open, familyFileId]);

  async function makeCode(childUserId: string) {
    setBusy(true);
    setError(null);
    try {
      setCode(await myCircleAPI.createDeviceSetupCode(childUserId));
    } catch (err) {
      setError(isConsentRequiredError(err)
        ? 'A parent needs to give KidSpace permission for this child first (Consent & privacy).'
        : "We couldn't create a code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Reset when the dialog closes, so it opens fresh next time.
  function handleOpenChange(next: boolean) {
    if (!next) {
      setCode(null);
      setError(null);
    }
    onOpenChange(next);
  }

  const link = code && typeof window !== 'undefined'
    ? `${window.location.origin}/my-circle/child?code=${code.setup_code}`
    : '';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Set up a child&apos;s device</DialogTitle>
          <DialogDescription>
            On your child&apos;s tablet, open KidSpace and enter the code. They&apos;ll only need their PIN after that.
          </DialogDescription>
        </DialogHeader>

        {error && <p role="alert" className="text-sm font-medium text-cg-error">{error}</p>}

        {!code && children === null && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
          </p>
        )}

        {!code && children && children.length === 0 && (
          <p className="text-sm">Create a KidSpace account for your child first (Setup Child).</p>
        )}

        {!code && children && children.length > 0 && (
          <ul className="space-y-2">
            {children.map((c) => {
              const needsConsent = consented[c.child_id] !== true;
              return (
                <li key={c.id}>
                  <button type="button" disabled={busy || needsConsent} onClick={() => makeCode(c.id)}
                          aria-describedby={needsConsent ? `consent-needed-${c.id}` : undefined}
                          className="w-full rounded-lg border border-border px-4 py-3 text-left font-semibold hover:border-cg-sage disabled:opacity-50">
                    {c.child_name || c.username}
                  </button>
                  {needsConsent && (
                    <p id={`consent-needed-${c.id}`} className="mt-1 text-sm text-muted-foreground">
                      Give KidSpace permission for this child first, in Consent &amp; privacy.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {code && (
          <div className="space-y-3">
            <p className="text-sm">Code for {code.child_name}:</p>
            <p className="rounded-lg bg-cg-sage-subtle py-4 text-center font-mono text-3xl font-bold tracking-[0.3em] text-cg-ink"
               aria-label={`Setup code ${code.setup_code.split('').join(' ')}`}>
              {code.setup_code}
            </p>
            <p className="text-sm text-muted-foreground">
              Works for 24 hours. Or open this link on the child&apos;s device:
            </p>
            <div className="flex gap-2">
              <input readOnly value={link} aria-label="Setup link"
                     className="min-w-0 flex-1 rounded-md border border-border px-3 py-2 text-sm" />
              <button type="button" onClick={() => navigator.clipboard.writeText(link)}
                      className="rounded-md bg-cg-sage px-3 py-2 text-sm font-semibold text-white">
                Copy
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
