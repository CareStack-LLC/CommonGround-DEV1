'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { DailyCall } from '@daily-co/daily-js';
import type { TheaterMode as TheaterModeType } from '@/components/kidcoms/theater-mode';
import { useGameInvites } from '@/components/kidcoms/games/use-game-invites';
import { readDrawMessage } from '@/components/kidcoms/draw-protocol';

// Client-only, like the real call pages (pdf.js and canvas need the browser).
const TheaterMode = dynamic(
  () => import('@/components/kidcoms/theater-mode').then((m) => m.TheaterMode),
  { ssr: false },
);
const DrawTogether = dynamic(
  () => import('@/components/kidcoms/draw-together').then((m) => m.DrawTogether),
  { ssr: false },
);
const ArcadeMode = dynamic(
  () => import('@/components/kidcoms/arcade-mode').then((m) => m.ArcadeMode),
  { ssr: false },
);

type Handler = (evt: unknown) => void;
export type Activity = 'movie' | 'book' | 'draw' | 'games';

/**
 * Stand-in for a Daily call between two harness tabs: app messages go over a
 * BroadcastChannel with 120 ms of simulated network delay. Each tab's id is
 * its Daily session id; the other tab appears in participants() once heard.
 */
class FakeCall {
  private handlers = new Map<string, Set<Handler>>();
  private channel: BroadcastChannel;
  private peers = new Map<string, string>();
  private hello: ReturnType<typeof setInterval>;
  constructor(private id: string, private name: string) {
    this.channel = new BroadcastChannel('watch-together-harness');
    this.channel.onmessage = (e: MessageEvent) => {
      const { kind, data, fromId, name: peerName } = e.data as {
        kind: string; data: unknown; fromId: string; name?: string;
      };
      if (fromId === this.id) return;
      if (kind === 'hello') {
        if (!this.peers.has(fromId)) {
          this.peers.set(fromId, peerName || 'Guest');
          this.emit('participant-joined', { participant: { session_id: fromId, user_id: fromId } });
        }
        return;
      }
      setTimeout(() => {
        if (kind === 'app') this.emit('app-message', { data, fromId });
        if (kind === 'left') {
          this.peers.delete(fromId);
          this.emit('participant-left', { participant: { session_id: fromId, user_id: fromId } });
        }
      }, 120);
    };
    const sayHello = () => this.channel.postMessage({ kind: 'hello', fromId: this.id, name: this.name });
    sayHello();
    this.hello = setInterval(sayHello, 1000);
  }
  participants() {
    const out: Record<string, { session_id: string; user_id: string; user_name: string; local: boolean }> = {
      local: { session_id: this.id, user_id: this.id, user_name: this.name, local: true },
    };
    this.peers.forEach((name, sid) => {
      out[sid] = { session_id: sid, user_id: sid, user_name: name, local: false };
    });
    return out;
  }
  sendAppMessage(data: unknown) {
    this.channel.postMessage({ kind: 'app', data, fromId: this.id });
  }
  leave() {
    clearInterval(this.hello);
    this.channel.postMessage({ kind: 'left', fromId: this.id });
  }
  on(event: string, h: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(h);
    return this;
  }
  off(event: string, h: Handler) {
    this.handlers.get(event)?.delete(h);
    return this;
  }
  private emit(event: string, evt: unknown) {
    this.handlers.get(event)?.forEach((h) => h(evt));
  }
}

/** Props override the URL (the side-by-side page shows two peers at once). */
export function HarnessPeer(props: { id?: string; presenter?: boolean; activity?: Activity } = {}) {
  const params = useSearchParams();
  const id = props.id ?? (params.get('id') || 'peer');
  const presenter = props.presenter ?? params.get('role') === 'presenter';
  const activity = props.activity ?? ((params.get('activity') || 'movie') as Activity);
  const name = presenter ? 'Parent' : 'Child';
  const otherId = presenter ? 'child-b' : 'parent-a';
  const callRef = useRef<DailyCall | null>(null);
  const fakeRef = useRef<FakeCall | null>(null);
  const [call, setCall] = useState<DailyCall | null>(null);
  const [active, setActive] = useState(activity !== 'games' || presenter);

  useEffect(() => {
    // Joining takes a moment, as with Daily: Theater is already on the page
    // (the call pages render it straight away) before the call object exists.
    // So the call is made only once Theater's code has loaded, plus a moment.
    let fake: FakeCall | null = null;
    let joined: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    void import('@/components/kidcoms/theater-mode').then(() => {
      if (cancelled) return;
      joined = setTimeout(() => {
        fake = new FakeCall(id, name);
        fakeRef.current = fake;
        setCall(fake as unknown as DailyCall);
      }, 1500);
    });
    return () => {
      cancelled = true;
      clearTimeout(joined);
      fake?.leave();
    };
  }, [id, name]);
  // Like the call pages: the ref is filled in an effect after the call object
  // exists, so Theater is already mounted (with an empty ref) when it arrives.
  useEffect(() => {
    callRef.current = call;
  }, [call]);

  // Same auto-open behaviour as the call pages.
  const invite = useGameInvites(activity === 'games' ? call : null, () => setActive(true));
  useEffect(() => {
    if (!call || activity !== 'draw') return;
    const onMsg = (ev: unknown) => {
      const m = readDrawMessage((ev as { data?: unknown })?.data);
      if (m && m.data.kind === 'open') setActive(true);
    };
    call.on('app-message', onMsg as Parameters<DailyCall['on']>[1]);
    return () => {
      call.off('app-message', onMsg as Parameters<DailyCall['on']>[1]);
    };
  }, [call, activity]);

  const participants = useMemo(
    () =>
      new Map([
        [id, { odId: id, odName: name, isLocal: true, videoTrack: null, audioTrack: null, videoOn: false, audioOn: true }],
        [otherId, { odId: otherId, odName: presenter ? 'Child' : 'Parent', isLocal: false, videoTrack: null, audioTrack: null, videoOn: false, audioOn: true }],
      ]),
    [id, name, otherId, presenter],
  );

  const playbackOverride = useMemo(
    () =>
      ({
        status: 'ready',
        source: { provider: activity === 'book' ? 'pdf' : 'direct' },
        url: activity === 'book' ? '/dev/read-together-test.pdf' : '/dev/watch-together-test.mp4',
        title: activity === 'book' ? 'Read Together test book' : 'Watch Together test (counter = seconds)',
        usage: null,
        begin: async () => true,
        resume: async () => true,
      }) as unknown as NonNullable<Parameters<typeof TheaterModeType>[0]['playbackOverride']>,
    [activity],
  );

  if (!active) {
    return (
      <div className="p-4">
        {name}: activity closed.{' '}
        <button className="underline" onClick={() => setActive(true)}>
          Open again
        </button>
      </div>
    );
  }
  return (
    <>
      {(activity === 'movie' || activity === 'book') && (
        <TheaterMode
          isActive
          userId={id}
          userName={name}
          callRef={callRef}
          call={call}
          participants={participants}
          isVideoOn={false}
          isAudioOn
          onToggleVideo={() => {}}
          onToggleAudio={() => {}}
          onExit={() => setActive(false)}
          openOnStart={
            presenter
              ? activity === 'book'
                ? { kind: 'book', id: 'harness-book', title: 'Read Together test book' }
                : { kind: 'movie', id: 'harness-test', title: 'Watch Together test' }
              : null
          }
          playbackOverride={playbackOverride}
        />
      )}
      {activity === 'draw' && call && (
        <DrawTogether
          isActive
          userId={id}
          call={call}
          callRef={callRef}
          participants={participants}
          onExit={() => setActive(false)}
        />
      )}
      {activity === 'games' && call && (
        <ArcadeMode
          isActive
          call={call}
          participants={participants}
          invite={invite}
          onExit={() => setActive(false)}
        />
      )}
      <button
        onClick={() => fakeRef.current?.leave()}
        className="fixed bottom-20 left-2 z-[200] text-xs bg-white/90 px-2 py-1 rounded"
      >
        simulate leaving
      </button>
    </>
  );
}
