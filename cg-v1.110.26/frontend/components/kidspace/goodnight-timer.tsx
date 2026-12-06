'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Gamepad2, Moon } from 'lucide-react';
import { goodnightAPI, type GoodnightStatus } from '@/lib/call-windows';
import { GoodnightEndScreen } from '@/components/kidspace/goodnight-end-screen';
import type { SelectedContent } from '@/components/kidcoms/content-library';

interface GoodnightTimerProps {
  sessionId: string;
  role: 'parent' | 'child';
  /** Called once the server says the call is over. */
  onEnded?: () => void;
  /** Told what to open first: a library story or a calm game. */
  onContent?: (status: GoodnightStatus) => void;
}

const POLL_MS = 10_000;

/** What a Goodnight call opens into: a library book (through the theater's
 *  own playback grant), the library to pick one, or a calm shared game. */
export type GoodnightOpening =
  | { mode: 'theater'; open: SelectedContent | 'library' }
  | { mode: 'arcade'; game: string };

export function goodnightOpening(st: GoodnightStatus): GoodnightOpening {
  if (st.content_kind === 'game') return { mode: 'arcade', game: st.content_id || 'memory-game' };
  return {
    mode: 'theater',
    open: st.content_id ? { kind: 'book', id: st.content_id, title: st.content_title || '' } : 'library',
  };
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface Snapshot {
  status: GoodnightStatus;
  /** Local-clock deadlines, from the server's remaining seconds (no clock skew). */
  timerEndsAtMs: number;
  goodbyeEndsAtMs: number;
}

/**
 * Goodnight call timer. Mount it on a call screen for a Goodnight call.
 *
 * The countdown is display only: the server owns the deadline. Each poll
 * asks the server, which ends the call (and removes everyone) once the timer
 * and the goodbye minute are over.
 */
export function GoodnightTimer({ sessionId, role, onEnded, onContent }: GoodnightTimerProps) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const announced = useRef(false);
  const ended = useRef(false);
  const callbacks = useRef({ onEnded, onContent });
  useEffect(() => {
    callbacks.current = { onEnded, onContent };
  }, [onEnded, onContent]);

  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      goodnightAPI
        .status(sessionId, role)
        .then((st) => {
          if (cancelled) return;
          const at = Date.now();
          const timerEndsAtMs = at + st.seconds_left * 1000;
          const goodbyeEndsAtMs = at + (st.seconds_left + st.goodbye_seconds_left) * 1000;
          // Once running, the countdown only moves earlier: a poll that rounds
          // up a second must not flip "Time for bed" back to the 0:01 pill.
          setSnap((prev) => ({
            status: st,
            timerEndsAtMs: prev?.status.started ? Math.min(prev.timerEndsAtMs, timerEndsAtMs) : timerEndsAtMs,
            goodbyeEndsAtMs: prev?.status.started ? Math.min(prev.goodbyeEndsAtMs, goodbyeEndsAtMs) : goodbyeEndsAtMs,
          }));
          if (!announced.current) {
            announced.current = true;
            callbacks.current.onContent?.(st);
          }
          if (st.ended && !ended.current) {
            ended.current = true;
            callbacks.current.onEnded?.();
          }
        })
        .catch((err: unknown) => {
          // Not a Goodnight call: stop asking. Offline: keep trying (the
          // server still ends the call on time either way).
          if ((err as { status?: number })?.status === 404) clearInterval(pollId);
        });
    const pollId = setInterval(poll, POLL_MS);
    poll();
    const tickId = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      cancelled = true;
      clearInterval(pollId);
      clearInterval(tickId);
    };
  }, [sessionId, role]);

  if (!snap) return null;
  if (!snap.status.started && !snap.status.ended) {
    // Still ringing: the timer starts when the call connects.
    return (
      <div
        className="fixed top-3 left-1/2 z-[110] -translate-x-1/2 flex items-center gap-2 rounded-full bg-slate-900/80 px-4 py-2 text-white shadow-lg backdrop-blur"
        role="status"
      >
        <Moon className="h-4 w-4 text-amber-200" aria-hidden="true" />
        <span className="text-sm font-semibold">Goodnight</span>
        <span className="text-sm">{snap.status.minutes} min, starts when you&apos;re both here</span>
      </div>
    );
  }
  const secondsLeft = Math.max(0, Math.round((snap.timerEndsAtMs - now) / 1000));

  if (secondsLeft <= 0) {
    return (
      <GoodnightEndScreen
        role={role}
        goodbyeEndsAtMs={snap.goodbyeEndsAtMs}
        onLeave={async () => {
          try {
            await goodnightAPI.end(sessionId, role);
          } finally {
            if (!ended.current) {
              ended.current = true;
              callbacks.current.onEnded?.();
            }
          }
        }}
      />
    );
  }

  const { status } = snap;
  const Icon = status.content_kind === 'game' ? Gamepad2 : BookOpen;
  return (
    <div
      className="fixed top-3 left-1/2 z-[110] -translate-x-1/2 flex items-center gap-2 rounded-full bg-slate-900/80 px-4 py-2 text-white shadow-lg backdrop-blur"
      role="timer"
      aria-label={`Goodnight call, ${Math.ceil(secondsLeft / 60)} minutes left`}
    >
      <Moon className="h-4 w-4 text-amber-200" aria-hidden="true" />
      <span className="text-sm font-semibold">Goodnight</span>
      <span className="text-sm tabular-nums" aria-hidden="true">{clock(secondsLeft)}</span>
      {status.content_title && (
        <span className="hidden sm:flex items-center gap-1 text-sm text-slate-200">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {status.content_title}
        </span>
      )}
    </div>
  );
}
