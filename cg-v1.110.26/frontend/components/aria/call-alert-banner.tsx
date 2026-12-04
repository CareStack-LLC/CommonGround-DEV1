'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, PhoneOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ariaFamilyAPI, type AriaCallAlert } from '@/components/aria/aria-family-api';

/**
 * Trusted-adult alert for parents: a Circle call with their child needs
 * attention. Shows the server's own calm wording and a one-tap "End call now".
 * The same alert also arrives as an in-app and push notification.
 *
 * Polls the server while mounted; renders nothing when there's no alert.
 */

const POLL_MS = 15000;

interface Props {
  /** Limit to one family file (optional). */
  familyFileId?: string | null;
  /** Show only this call's alert (optional). */
  callSessionId?: string | null;
  className?: string;
}

export function AriaCallAlertBanner({ familyFileId, callSessionId, className }: Props) {
  const [alerts, setAlerts] = useState<AriaCallAlert[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [ended, setEnded] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      ariaFamilyAPI
        .alerts(familyFileId)
        .then((res) => {
          if (alive) setAlerts(res.alerts.filter((a) => !callSessionId || a.call_session_id === callSessionId));
        })
        // Keep the last known alerts; the notification still reaches the parent.
        .catch(() => undefined);
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [familyFileId, callSessionId]);

  async function endCall(id: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await ariaFamilyAPI.endCall(id);
      setEnded((e) => ({ ...e, [id]: res.ended ? 'The call has ended.' : 'The call had already ended.' }));
    } catch {
      setError("We couldn't end the call. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const shown = alerts.filter((a) => a.end_call_available || ended[a.call_session_id]);
  if (shown.length === 0) return null;

  return (
    <div className={`space-y-3 ${className ?? ''}`}>
      {shown.map((a) => {
        const done = ended[a.call_session_id];
        return (
          <div
            key={a.call_session_id}
            role="alert"
            className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-foreground shadow-sm sm:flex-row sm:items-start"
          >
            {done ? (
              <CheckCircle2 className="mt-0.5 h-6 w-6 flex-shrink-0 text-cg-sage" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-6 w-6 flex-shrink-0 text-cg-amber" aria-hidden="true" />
            )}
            <div className="flex-1 space-y-1">
              <p className="text-base font-semibold">{a.title}</p>
              <p className="text-sm text-muted-foreground">{done || a.body}</p>
              {error && busy === null && !done && (
                <p className="text-sm font-medium text-cg-error">{error}</p>
              )}
            </div>
            {!done && (
              <Button
                variant="destructive"
                className="min-h-[44px] shrink-0"
                disabled={busy === a.call_session_id}
                onClick={() => void endCall(a.call_session_id)}
              >
                {busy === a.call_session_id ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <PhoneOff className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                End call now
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
