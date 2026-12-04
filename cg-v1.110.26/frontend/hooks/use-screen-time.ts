'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  mediaFetch,
  mediaUrl,
  renewPlayback,
  startPlayback,
  type PlaybackGrant,
  type PlaybackKind,
  type PlaybackRefusal,
  type PlaybackSource,
} from '@/components/kidcoms/theater-playback';

export interface ScreenTime {
  used_minutes: number;
  limit_minutes: number | null;
  remaining_minutes: number | null;
  locked: boolean;
}

/**
 * Daily screen-time budget set by parents (KidComs settings). While `active`
 * (a video playing or a book open) it reports one minute at a time; when the
 * budget is used up, `locked` turns true and the page shows "time's up".
 *
 * Pages that play something use `usePlaybackGrant` instead: the server counts
 * the time itself when it renews the grant, so the limit does not depend on
 * this report being sent.
 */
export function useScreenTime(active: boolean): ScreenTime | null {
  const [st, setSt] = useState<ScreenTime | null>(null);

  useEffect(() => {
    mediaFetch('/api/v1/kidspace/usage/today')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSt(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) return;
    const beat = () =>
      mediaFetch('/api/v1/kidspace/usage/heartbeat', { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setSt(d))
        .catch(() => {});
    const id = window.setInterval(beat, 60_000);
    return () => window.clearInterval(id);
  }, [active]);

  return st;
}

export type PlaybackStatus =
  | 'idle' // nothing asked for yet
  | 'starting'
  | 'ready'
  | 'time_up' // today's time is used up: show the calm "Time's up" screen
  | 'unavailable' // hidden, wrong age band, withdrawn, or not for this viewer
  | 'error';

export interface PlaybackGrantState {
  status: PlaybackStatus;
  /** What to play. Null until the server has granted it, and again once it stops. */
  source: PlaybackSource | null;
  /** Address of a granted stream or book file (served by the API). */
  url: string | null;
  /** The title as the server names it. */
  title: string | null;
  usage: ScreenTime | null;
  /** Ask the server to start. Resolves true when something may be played. */
  begin: () => Promise<boolean>;
  /** Call before resuming after a pause: gets a fresh grant when needed. */
  resume: () => Promise<boolean>;
}

interface Options {
  /** True while the video plays or the book is open: the grant is renewed. */
  active: boolean;
  /** Start as soon as there is a title (books, Watch Together). */
  autoStart?: boolean;
  /** The call this happens in, so a contact gets the child's limits. */
  sessionId?: string | null;
  /** A parent reading with one of their children: that child's limits apply. */
  childId?: string | null;
}

const FRESH_MS = 45_000;

/**
 * Server-granted playback for one library title.
 *
 * The server decides: it checks the age band, hidden titles and today's
 * screen time when playback starts and every minute after. When it refuses,
 * `source` goes back to null so the player is taken off the page.
 */
export function usePlaybackGrant(
  kind: PlaybackKind | null,
  id: string | null,
  { active, autoStart = false, sessionId = null, childId = null }: Options,
): PlaybackGrantState {
  const key = kind && id ? `${kind}:${id}` : null;
  // Everything the server said about ONE title. A different title starts
  // from nothing: its state is simply not this one's.
  const [held, setHeld] = useState<Held>(EMPTY);
  const [usage, setUsage] = useState<ScreenTime | null>(null);
  const state = held.key === key ? held : EMPTY;

  const grantRef = useRef<{ key: string; grant: string; at: number } | null>(null);
  const busyRef = useRef<{ key: string; run: Promise<boolean> } | null>(null);
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
  }, [key]);

  const refused = useCallback((forKey: string, reason: PlaybackRefusal) => {
    grantRef.current = null;
    const status: PlaybackStatus =
      reason === 'time_up' ? 'time_up' : reason === 'unavailable' ? 'unavailable' : 'error';
    // source: null takes the player off the page.
    setHeld({ key: forKey, status, source: null, title: null });
    if (reason === 'time_up') {
      setUsage((u) => (u ? { ...u, remaining_minutes: 0, locked: true } : u));
    }
  }, []);

  const accept = useCallback((forKey: string, data: PlaybackGrant) => {
    grantRef.current = { key: forKey, grant: data.grant, at: Date.now() };
    if (data.usage) setUsage(data.usage);
    setHeld((prev) => ({
      key: forKey,
      status: 'ready',
      // Keep the stream we already have (a new address would restart the film
      // from the beginning); the server keeps checking it on every request.
      source: (prev.key === forKey ? prev.source : null) ?? data.playback ?? null,
      title: data.title,
    }));
  }, []);

  /** Renew the grant, or start again when there is none or it has expired. */
  const obtain = useCallback((): Promise<boolean> => {
    if (!kind || !id || !key) return Promise.resolve(false);
    if (busyRef.current?.key === key) return busyRef.current.run;
    const forKey = key;
    const run = (async () => {
      const current = grantRef.current?.key === forKey ? grantRef.current : null;
      let result = current ? await renewPlayback(current.grant) : null;
      if (!result || (!result.ok && result.reason === 'expired')) {
        if (!current) {
          setHeld((prev) =>
            prev.key === forKey && prev.source
              ? prev
              : { key: forKey, status: 'starting', source: null, title: null },
          );
        }
        result = await startPlayback(kind, id, sessionId, childId);
      }
      if (keyRef.current !== forKey) return false; // the title changed meanwhile
      if (!result.ok) {
        refused(forKey, result.reason);
        return false;
      }
      accept(forKey, result.data);
      return true;
    })();
    busyRef.current = { key: forKey, run };
    void run.finally(() => {
      if (busyRef.current?.run === run) busyRef.current = null;
    });
    return run;
  }, [kind, id, key, sessionId, childId, accept, refused]);

  const fresh = useCallback(
    () =>
      !!grantRef.current &&
      grantRef.current.key === keyRef.current &&
      Date.now() - grantRef.current.at < FRESH_MS,
    [],
  );

  const resume = useCallback(
    () => (fresh() ? Promise.resolve(true) : obtain()),
    [fresh, obtain],
  );

  useEffect(() => {
    if (autoStart && key) void obtain();
  }, [autoStart, key, obtain]);

  // While playing or reading: a fresh grant once a minute. The server counts
  // the minute and refuses when today's time is used up.
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!active || !key || !ready) return;
    if (!fresh()) void obtain();
    const timer = window.setInterval(() => void obtain(), 60_000);
    return () => window.clearInterval(timer);
  }, [active, key, ready, fresh, obtain]);

  return {
    status: state.status,
    source: state.source,
    url: mediaUrl(state.source),
    title: state.title,
    usage,
    begin: obtain,
    resume,
  };
}

interface Held {
  key: string | null;
  status: PlaybackStatus;
  source: PlaybackSource | null;
  title: string | null;
}

const EMPTY: Held = { key: null, status: 'idle', source: null, title: null };
