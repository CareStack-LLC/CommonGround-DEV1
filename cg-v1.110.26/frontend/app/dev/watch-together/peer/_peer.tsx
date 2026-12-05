'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { DailyCall } from '@daily-co/daily-js';
import type { TheaterMode as TheaterModeType } from '@/components/kidcoms/theater-mode';

// Client-only, like the real call pages (pdf.js needs the browser).
const TheaterMode = dynamic(
  () => import('@/components/kidcoms/theater-mode').then((m) => m.TheaterMode),
  { ssr: false },
);

type Handler = (evt: unknown) => void;

/**
 * Stand-in for a Daily call: app messages go to the other harness frame over
 * a BroadcastChannel, with 120 ms of simulated network delay.
 */
class FakeCall {
  private handlers = new Map<string, Set<Handler>>();
  private channel: BroadcastChannel;
  constructor(private id: string) {
    this.channel = new BroadcastChannel('watch-together-harness');
    this.channel.onmessage = (e: MessageEvent) => {
      const { kind, data, fromId } = e.data as { kind: string; data: unknown; fromId: string };
      if (fromId === this.id) return;
      setTimeout(() => {
        if (kind === 'app') this.emit('app-message', { data, fromId });
        if (kind === 'left') this.emit('participant-left', { participant: { session_id: fromId, user_id: fromId } });
      }, 120);
    };
  }
  sendAppMessage(data: unknown) {
    this.channel.postMessage({ kind: 'app', data, fromId: this.id });
  }
  leave() {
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

export function HarnessPeer() {
  const params = useSearchParams();
  const id = params.get('id') || 'peer';
  const presenter = params.get('role') === 'presenter';
  const callRef = useRef<DailyCall | null>(null);
  const fakeRef = useRef<FakeCall | null>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(true);

  useEffect(() => {
    const fake = new FakeCall(id);
    fakeRef.current = fake;
    callRef.current = fake as unknown as DailyCall;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time setup of the fake call
    setReady(true);
    return () => fake.leave();
  }, [id]);

  const participants = useMemo(
    () =>
      new Map([
        [id, { odId: id, odName: presenter ? 'Parent' : 'Child', isLocal: true, videoTrack: null, audioTrack: null, videoOn: false, audioOn: true }],
        ['other', { odId: 'other', odName: presenter ? 'Child' : 'Parent', isLocal: false, videoTrack: null, audioTrack: null, videoOn: false, audioOn: true }],
      ]),
    [id, presenter],
  );

  const playbackOverride = useMemo(
    () =>
      ({
        status: 'ready',
        source: { provider: 'direct' },
        url: '/dev/watch-together-test.mp4',
        title: 'Watch Together test (counter = seconds)',
        usage: null,
        begin: async () => true,
        resume: async () => true,
      }) as unknown as NonNullable<Parameters<typeof TheaterModeType>[0]['playbackOverride']>,
    [],
  );

  if (!ready) return null;
  if (!active) {
    return (
      <div className="p-4">
        Theater closed.{' '}
        <button className="underline" onClick={() => setActive(true)}>
          Open again
        </button>
      </div>
    );
  }
  return (
    <>
      <TheaterMode
        isActive
        userId={id}
        userName={presenter ? 'Parent' : 'Child'}
        callRef={callRef}
        participants={participants}
        isVideoOn={false}
        isAudioOn
        onToggleVideo={() => {}}
        onToggleAudio={() => {}}
        onExit={() => setActive(false)}
        openOnStart={presenter ? { kind: 'movie', id: 'harness-test', title: 'Watch Together test' } : null}
        playbackOverride={playbackOverride}
      />
      <button
        onClick={() => fakeRef.current?.leave()}
        className="fixed bottom-20 left-2 z-50 text-xs bg-white/90 px-2 py-1 rounded"
      >
        simulate leaving
      </button>
    </>
  );
}
