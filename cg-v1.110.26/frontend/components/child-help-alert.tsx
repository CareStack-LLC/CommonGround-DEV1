'use client';

/**
 * A child tapped "I need help" in KidSpace. Shown to a signed-in parent on
 * every page until they say they're checking on the child, so the alert is
 * seen even with push notifications off. It checks every 20 seconds and
 * whenever the tab comes back into view.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { inAppNotificationsAPI, type InAppNotification } from '@/lib/api';

const POLL_MS = 20_000;
const SOS_TYPE = 'child_sos';

function timeOf(iso: string): string {
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function ChildHelpAlert() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || '';
  const [alerts, setAlerts] = useState<InAppNotification[]>([]);
  const [busy, setBusy] = useState(false);

  // Not on a child's KidSpace screens, where a parent isn't the one signed in.
  const onChildScreens = pathname.startsWith('/my-circle/child');

  const check = useCallback(async () => {
    try {
      const { items } = await inAppNotificationsAPI.listUnread(20);
      setAlerts(items.filter((n) => n.notification_type === SOS_TYPE));
    } catch {
      // Keep whatever we last showed; the next check tries again.
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || onChildScreens) return;
    void check();
    const timer = setInterval(check, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, onChildScreens, check]);

  if (!isAuthenticated || onChildScreens || alerts.length === 0) return null;

  const latest = alerts[0];
  const more = alerts.length - 1;

  async function acknowledge() {
    setBusy(true);
    try {
      await inAppNotificationsAPI.markRead(alerts.map((a) => a.id));
      setAlerts([]);
    } catch {
      // Leave it up: better seen twice than missed.
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed inset-x-0 top-0 z-[100] border-b-4 border-cg-error-deep bg-cg-error-dark text-white shadow-lg"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
        <ShieldAlert className="h-8 w-8 flex-shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">
            {latest.title} <span className="font-normal">· {timeOf(latest.created_at)}</span>
          </p>
          <p className="text-base">
            {latest.body}
            {more > 0 && ` (${more} more ${more === 1 ? 'alert' : 'alerts'})`}
          </p>
        </div>
        <div className="flex flex-shrink-0 gap-2">
          {latest.action_url && (
            <button
              type="button"
              onClick={() => router.push(latest.action_url as string)}
              className="min-h-[44px] rounded-lg bg-white px-4 font-semibold text-cg-error-deep hover:bg-cg-error-subtle"
            >
              Open family
            </button>
          )}
          <button
            type="button"
            onClick={acknowledge}
            disabled={busy}
            className="min-h-[44px] rounded-lg border-2 border-white px-4 font-semibold hover:bg-cg-error-deep disabled:opacity-60"
          >
            I&apos;m checking on them
          </button>
        </div>
      </div>
    </div>
  );
}
