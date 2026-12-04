'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Gamepad2, Loader2, Moon } from 'lucide-react';
import {
  GOODNIGHT_GAMES,
  goodnightAPI,
  type GoodnightContent,
} from '@/lib/call-windows';

type ParentLaunch = {
  side: 'parent';
  familyFileId: string;
  childId: string;
  childName: string;
};

type ChildLaunch = {
  side: 'child';
  contactType: 'parent_a' | 'parent_b';
  parentId: string;
  parentName: string;
};

type GoodnightLauncherProps = (ParentLaunch | ChildLaunch) & {
  minutes: number;
  /** False outside call time: the button explains instead of calling. */
  canCallNow: boolean;
  nextCallTime?: string | null;
};

/**
 * Start a Goodnight call: a short call that opens into a story or a calm
 * game, then a gentle "Time for bed". The server checks call times and sets
 * the length; this only asks.
 */
export function GoodnightLauncher(props: GoodnightLauncherProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<GoodnightContent>({ kind: 'story' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isChild = props.side === 'child';
  const who = props.side === 'parent' ? props.childName : props.parentName;

  async function start() {
    setBusy(true);
    setError(null);
    try {
      if (props.side === 'parent') {
        const session = await goodnightAPI.startAsParent(props.familyFileId, props.childId, content);
        router.push(`/family-files/${props.familyFileId}/kidcoms/session/${session.id}?goodnight=1`);
      } else {
        const res = await goodnightAPI.startAsChild(props.contactType, props.parentId, content);
        localStorage.setItem('child_call_session', JSON.stringify({
          sessionId: res.session_id,
          roomUrl: res.room_url,
          token: res.token,
          participantName: res.participant_name,
          contactName: props.parentName,
          callType: 'video',
          goodnight: true,
        }));
        router.push(`/my-circle/child/call?session=${res.session_id}&goodnight=1`);
      }
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : isChild
            ? "We couldn't start the call. Try again in a little while."
            : "We couldn't start the Goodnight call. Check your connection and try again.",
      );
      setBusy(false);
    }
  }

  if (!props.canCallNow) {
    return (
      <div className="rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        <Moon className="mb-1 h-5 w-5" aria-hidden="true" />
        {isChild
          ? `It's not call time right now.${props.nextCallTime ? ` Next call time: ${props.nextCallTime}` : ''}`
          : `Goodnight calls follow your call times.${props.nextCallTime ? ` Next call time: ${props.nextCallTime}.` : ''}`}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full min-h-11 items-center gap-3 text-left"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-amber-200">
          <Moon className="h-5 w-5" aria-hidden="true" />
        </span>
        <span>
          <span className="block text-base font-semibold text-foreground">Goodnight call with {who}</span>
          <span className="block text-sm text-muted-foreground">
            {props.minutes} minutes, a story or a calm game, then time for bed. Not recorded.
          </span>
        </span>
      </button>

      {open && (
        <div className="mt-4 space-y-3">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-foreground">Start with</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 has-[:checked]:border-cg-sage has-[:checked]:bg-cg-sage/10">
                <input
                  type="radio"
                  name="goodnight-content"
                  checked={content.kind === 'story'}
                  onChange={() => setContent({ kind: 'story' })}
                />
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span className="text-sm">A story</span>
              </label>
              {GOODNIGHT_GAMES.map((g) => (
                <label
                  key={g.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 has-[:checked]:border-cg-sage has-[:checked]:bg-cg-sage/10"
                >
                  <input
                    type="radio"
                    name="goodnight-content"
                    checked={content.kind === 'game' && content.gameId === g.id}
                    onChange={() => setContent({ kind: 'game', gameId: g.id })}
                  />
                  <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                  <span className="text-sm">{g.title}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-cg-error">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={start}
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            Start Goodnight call
          </button>
        </div>
      )}
    </div>
  );
}
