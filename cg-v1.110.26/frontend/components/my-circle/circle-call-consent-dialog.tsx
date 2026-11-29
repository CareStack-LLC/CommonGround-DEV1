'use client';

/**
 * One-time recording notice for Circle contacts (grandparents, relatives...).
 *
 * Shown before a contact's first call. They must tick "I agree" to continue;
 * if they decline they can't join, and are told to ask the parents. The
 * backend refuses call tokens with 409 `consent_required` until this is done.
 */

import { useId, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { circleConsentAPI } from '@/lib/circle-consent-api';

interface CircleCallConsentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once consent is saved. Retry the call from here. */
  onAgreed: () => void;
}

export function CircleCallConsentDialog({ open, onOpenChange, onAgreed }: CircleCallConsentDialogProps) {
  const ids = { box: useId(), boxErr: useId(), formErr: useId() };
  const [agreed, setAgreed] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [saving, setSaving] = useState(false);
  const [boxError, setBoxError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Close and reset, so the notice starts fresh the next time it opens.
  function close() {
    setAgreed(false);
    setDeclined(false);
    setBoxError(null);
    setFormError(null);
    onOpenChange(false);
  }

  async function submit() {
    if (!agreed) {
      setBoxError('Tick the box to agree, or choose "I don\'t agree".');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await circleConsentAPI.agree();
      onAgreed();
      close();
    } catch {
      setFormError('We couldn\'t save your answer. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (saving) return;
        if (o) onOpenChange(true);
        else close();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {declined ? (
          <>
            <DialogHeader>
              <DialogTitle>You can&apos;t join calls yet</DialogTitle>
              <DialogDescription>
                Calls with the children are always recorded, so you need to agree before you can join one.
              </DialogDescription>
            </DialogHeader>
            <p className="text-base text-foreground">
              If you have questions about recording, ask the children&apos;s parents. You can still
              agree later: just start or answer a call and this notice will show again.
            </p>
            <DialogFooter className="gap-3">
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setDeclined(false)}>
                Read the notice again
              </Button>
              <Button type="button" className="min-h-[44px]" onClick={close}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            noValidate
            className="space-y-5"
            onSubmit={(ev) => {
              ev.preventDefault();
              submit();
            }}
          >
            {/* Draft wording pending legal review (docs/legal/SUPERVISED_CALLS_CONSENT_DRAFT.md).
                If you change this text, bump CIRCLE_CALL_CONSENT_VERSION (lib/circle-consent-api.ts)
                and CURRENT_CONSENT_VERSION (backend/app/services/circle_call_consent.py). */}
            <DialogHeader>
              <DialogTitle>Before your first call</DialogTitle>
              <DialogDescription>
                Please read this once. It explains what happens on calls with the children.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-base text-foreground">
              <section aria-labelledby={`${ids.box}-what`}>
                <h3 id={`${ids.box}-what`} className="font-semibold">Calls are recorded</h3>
                <p className="mt-1">
                  Every call with the children is recorded (video and sound) and turned into
                  written text. This is for the children&apos;s safety. A computer system also
                  checks the words for anything that might worry a parent.
                </p>
              </section>
              <section aria-labelledby={`${ids.box}-who`}>
                <h3 id={`${ids.box}-who`} className="font-semibold">Who can see them</h3>
                <p className="mt-1">
                  The children&apos;s parents can watch the recordings and read the written text.
                </p>
              </section>
              <section aria-labelledby={`${ids.box}-how-long`}>
                <h3 id={`${ids.box}-how-long`} className="font-semibold">How long we keep them</h3>
                <p className="mt-1">
                  We keep recordings and written text for 7 years. They may be kept longer if
                  they&apos;re needed for a court case.
                </p>
              </section>
            </div>

            <div>
              <div className="flex min-h-[44px] items-start gap-3">
                <Checkbox
                  id={ids.box}
                  checked={agreed}
                  onCheckedChange={(c) => {
                    setAgreed(c);
                    if (c) setBoxError(null);
                  }}
                  aria-invalid={boxError ? true : undefined}
                  aria-describedby={boxError ? ids.boxErr : undefined}
                  className="mt-1 h-5 w-5"
                />
                <label htmlFor={ids.box} className="text-base font-medium text-foreground cursor-pointer">
                  I agree that my calls with the children will be recorded and turned into written text.
                </label>
              </div>
              {boxError && (
                <p id={ids.boxErr} role="alert" className="mt-2 flex items-center gap-2 text-sm text-cg-error">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {boxError}
                </p>
              )}
            </div>

            {formError && (
              <p id={ids.formErr} role="alert" className="flex items-center gap-2 text-sm text-cg-error">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {formError}
              </p>
            )}

            <DialogFooter className="gap-3">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => setDeclined(true)}
                disabled={saving}
              >
                I don&apos;t agree
              </Button>
              <Button type="submit" className="min-h-[44px]" disabled={saving}>
                {saving ? 'Saving…' : 'Agree and continue'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
