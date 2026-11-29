'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus, Copy, Check, RotateCcw, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getCalendarFeed, rotateCalendarFeed, type CalendarFeed } from '@/lib/schedule-v2-api';
import { errorMessage } from './format';

const RESET_DATE = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** Private calendar link (ICS) for this parent, with copy and reset. */
export function CalendarFeedCard({ familyFileId }: { familyFileId: string }) {
  const [state, setState] = useState<{ id: string; feed?: CalendarFeed; error?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getCalendarFeed(familyFileId)
      .then((feed) => alive && setState({ id: familyFileId, feed }))
      .catch((err) => alive && setState({ id: familyFileId, error: errorMessage(err, "We couldn't load your calendar link.") }));
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  const current = state?.id === familyFileId ? state : null;
  const feed = current?.feed;

  const copy = async () => {
    if (!feed) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('Copying was blocked. Select the link and copy it yourself.');
    }
  };

  const reset = async () => {
    setResetting(true);
    setResetError(null);
    try {
      const next = await rotateCalendarFeed(familyFileId);
      setState({ id: familyFileId, feed: next });
      setConfirming(false);
      setNotice('Your calendar link was reset. Add the new link to your calendar app.');
    } catch (err) {
      setResetError(errorMessage(err, "We couldn't reset the link. Try again in a moment."));
    } finally {
      setResetting(false);
    }
  };

  const webcal = feed?.url.replace(/^https?:/, 'webcal:');

  return (
    <section aria-labelledby="calendar-feed-title" className="bg-card rounded-2xl border-2 border-border p-4 sm:p-6">
      <h2 id="calendar-feed-title" className="text-lg font-semibold text-foreground flex items-center gap-2">
        <CalendarPlus className="h-5 w-5 text-cg-sage" aria-hidden />
        Add to your calendar
      </h2>
      <p className="text-sm text-muted-foreground mt-1">
        Subscribe in Google Calendar, Apple Calendar or Outlook to see parenting time and exchanges. This link is
        yours alone: anyone who has it can see the schedule.
      </p>

      {current?.error ? (
        <p role="alert" className="mt-3 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4" /> {current.error}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="calendar-feed-url" className="sr-only">
              Your private calendar link
            </label>
            <input
              id="calendar-feed-url"
              readOnly
              value={feed?.url ?? 'Loading…'}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-0 h-10 rounded-lg border border-border bg-muted/40 px-3 text-sm text-foreground font-mono"
            />
            <Button type="button" size="sm" variant="outline" onClick={copy} disabled={!feed} className="h-10">
              {copied ? <Check className="h-4 w-4 mr-1.5" /> : <Copy className="h-4 w-4 mr-1.5" />}
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {webcal && (
              <a href={webcal} className="text-[var(--portal-primary)] underline-offset-4 hover:underline">
                Open in calendar app
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setResetError(null);
                setConfirming(true);
              }}
              disabled={!feed}
              className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> Reset link
            </button>
            {feed?.rotated_at && (
              <span className="text-xs text-muted-foreground">
                Last reset {RESET_DATE.format(new Date(`${feed.rotated_at}Z`))}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {copied ? 'Link copied.' : notice}
          </p>
        </div>
      )}

      <Dialog open={confirming} onOpenChange={(open) => !resetting && setConfirming(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset your calendar link?</DialogTitle>
            <DialogDescription>
              Your current link stops working right away, so calendars subscribed to it will stop updating. You&apos;ll
              get a new link to add to your calendar app. The other parent&apos;s link isn&apos;t affected.
            </DialogDescription>
          </DialogHeader>
          {resetError && (
            <p role="alert" className="text-sm text-destructive">
              {resetError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={resetting}>
              Keep current link
            </Button>
            <Button type="button" variant="destructive" onClick={reset} disabled={resetting}>
              {resetting ? 'Resetting…' : 'Reset link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
