'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DailyCall,
  DailyEventObjectCameraError,
  DailyEventObjectFatalError,
  DailyParticipant,
} from '@daily-co/daily-js';

/**
 * One way to run a Daily call on every call screen.
 *
 * - Creates the call object with `dailyConfig.avoidEval`, so daily-js loads
 *   its call engine from a <script> on *.daily.co instead of `Function(...)`,
 *   which our Content-Security-Policy (no 'unsafe-eval') would block.
 * - Joins, tracks participants, and turns Daily's device, network and fatal
 *   errors into plain words a child can follow (`problem`).
 * - Reconnects once by itself after a dropped connection; `rejoin()` lets the
 *   screen offer "Try again".
 * - Always leaves and destroys the call object: on `leave()`, on a fatal
 *   error, when the page is hidden for good, and on unmount.
 */

export type DailyCallStatus = 'idle' | 'joining' | 'joined' | 'reconnecting' | 'left' | 'error';

export type CallProblemKind =
  | 'camera-blocked'
  | 'mic-blocked'
  | 'devices-blocked'
  | 'no-devices'
  | 'devices-busy'
  | 'devices-other'
  | 'connection'
  | 'ended'
  | 'full'
  | 'other';

export interface CallProblem {
  kind: CallProblemKind;
  title: string;
  message: string;
  /** The call can still go on (a device problem); the screen stays in the call. */
  inCall: boolean;
  /** What "Try again" does, if anything. */
  retry: 'devices' | 'rejoin' | null;
}

/** Why the call ended, for the page's own end-of-call handling. */
export type DailyLeaveReason = 'local' | 'remote' | 'ejected' | 'expired' | 'error';

export interface UseDailyCallOptions {
  roomUrl: string | null | undefined;
  token: string | null | undefined;
  userName?: string;
  /** Start with the camera (false for voice calls). Default true. */
  video?: boolean;
  /** Join as soon as roomUrl and token are known. Default true. */
  enabled?: boolean;
  /** The call ended without this screen asking (the room closed, ejected, a fatal error). */
  onEnded?: (reason: DailyLeaveReason) => void;
}

export interface UseDailyCall {
  call: DailyCall | null;
  status: DailyCallStatus;
  joined: boolean;
  participants: Record<string, DailyParticipant>;
  problem: CallProblem | null;
  /** The connection is weak (Daily's network quality says low/bad). */
  networkWeak: boolean;
  /** Leave and destroy the call. Safe to call more than once. */
  leave: () => Promise<void>;
  /** Ask for the camera and microphone again after the child allowed them. */
  retryDevices: () => Promise<void>;
  /** Start over with a fresh call object (same room and token). */
  rejoin: () => void;
  dismissProblem: () => void;
}

const MAX_AUTO_REJOINS = 1;

export function deviceProblem(error: DailyEventObjectCameraError['error'] | undefined): CallProblem {
  const type = error?.type;
  if (type === 'permissions') {
    const blocked = ((error as { blockedMedia?: string[] }).blockedMedia || []) as string[];
    const cam = blocked.includes('video');
    const mic = blocked.includes('audio');
    if (cam && !mic) {
      return {
        kind: 'camera-blocked', inCall: true, retry: 'devices',
        title: "We can't see you",
        message: 'The camera is turned off for this app. Ask a grown-up to allow the camera, then tap Try again.',
      };
    }
    if (mic && !cam) {
      return {
        kind: 'mic-blocked', inCall: true, retry: 'devices',
        title: "We can't hear you",
        message: 'The microphone is turned off for this app. Ask a grown-up to allow the microphone, then tap Try again.',
      };
    }
    return {
      kind: 'devices-blocked', inCall: true, retry: 'devices',
      title: "We can't see or hear you",
      message: 'The camera and microphone are turned off for this app. Ask a grown-up to allow them, then tap Try again.',
    };
  }
  if (type === 'not-found') {
    return {
      kind: 'no-devices', inCall: true, retry: 'devices',
      title: 'No camera or microphone found',
      message: 'This device has no camera or microphone we can use. Ask a grown-up to plug one in, then tap Try again.',
    };
  }
  if (type === 'cam-in-use' || type === 'mic-in-use' || type === 'cam-mic-in-use') {
    return {
      kind: 'devices-busy', inCall: true, retry: 'devices',
      title: 'Another app is using the camera',
      message: 'Close other apps that use the camera or microphone, then tap Try again.',
    };
  }
  return {
    kind: 'devices-other', inCall: true, retry: 'devices',
    title: 'The camera or microphone stopped',
    message: 'Something got in the way of the camera or microphone. Tap Try again.',
  };
}

export function fatalProblem(error: DailyEventObjectFatalError['error'] | undefined): { problem: CallProblem; reason: DailyLeaveReason } {
  const type = error?.type;
  if (type === 'ejected') {
    return {
      reason: 'ejected',
      problem: { kind: 'ended', inCall: false, retry: null, title: 'The call is over', message: 'This call has finished.' },
    };
  }
  if (type === 'exp-room' || type === 'exp-token' || type === 'no-room' || type === 'nbf-room' || type === 'nbf-token') {
    return {
      reason: 'expired',
      problem: {
        kind: 'ended', inCall: false, retry: null,
        title: 'This call has finished',
        message: 'This call is closed now. You can go back and call again.',
      },
    };
  }
  if (type === 'meeting-full') {
    return {
      reason: 'error',
      problem: { kind: 'full', inCall: false, retry: null, title: 'The call is full', message: 'Too many people are on this call right now.' },
    };
  }
  if (type === 'connection-error') {
    return {
      reason: 'error',
      problem: {
        kind: 'connection', inCall: false, retry: 'rejoin',
        title: 'The internet stopped',
        message: "We lost the connection. Check the Wi-Fi, then tap Try again.",
      },
    };
  }
  return {
    reason: 'error',
    problem: {
      kind: 'other', inCall: false, retry: 'rejoin',
      title: "The call didn't work",
      message: 'Something stopped the call. Tap Try again, or go back and call again.',
    },
  };
}

export function useDailyCall({
  roomUrl,
  token,
  userName,
  video = true,
  enabled = true,
  onEnded,
}: UseDailyCallOptions): UseDailyCall {
  const [call, setCall] = useState<DailyCall | null>(null);
  const [status, setStatus] = useState<DailyCallStatus>('idle');
  const [participants, setParticipants] = useState<Record<string, DailyParticipant>>({});
  const [problem, setProblem] = useState<CallProblem | null>(null);
  const [networkWeak, setNetworkWeak] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const callRef = useRef<DailyCall | null>(null);
  const leavingRef = useRef(false);
  const endedRef = useRef(false);
  const autoRejoinsRef = useRef(0);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const teardown = useCallback(async (c: DailyCall | null) => {
    if (!c) return;
    try {
      if (c.meetingState() !== 'left-meeting' && c.meetingState() !== 'new') await c.leave();
    } catch {
      /* already gone */
    }
    try {
      if (!c.isDestroyed()) await c.destroy();
    } catch {
      /* already destroyed */
    }
  }, []);

  const ended = useCallback((reason: DailyLeaveReason) => {
    if (endedRef.current) return;
    endedRef.current = true;
    onEndedRef.current?.(reason);
  }, []);

  useEffect(() => {
    if (!enabled || !roomUrl || !token) return;
    let cancelled = false;
    let created: DailyCall | null = null;
    leavingRef.current = false;
    endedRef.current = false;

    (async () => {
      setStatus('joining');
      const Daily = (await import('@daily-co/daily-js')).default;
      if (cancelled) return;
      // Only one call object may exist per page; clear a stale one.
      const stale = Daily.getCallInstance?.();
      if (stale) await teardown(stale);
      if (cancelled) return;

      const c = Daily.createCallObject({
        audioSource: true,
        videoSource: video,
        dailyConfig: { avoidEval: true },
      });
      created = c;
      callRef.current = c;
      setCall(c);

      const refresh = () => {
        if (!c.isDestroyed()) setParticipants({ ...c.participants() });
      };
      c.on('joined-meeting', () => {
        autoRejoinsRef.current = 0;
        setStatus('joined');
        refresh();
      });
      c.on('participant-joined', refresh);
      c.on('participant-updated', refresh);
      c.on('participant-left', refresh);
      c.on('track-started', refresh);
      c.on('track-stopped', refresh);
      c.on('camera-error', (ev) => {
        setProblem(deviceProblem(ev?.error));
      });
      c.on('network-connection', (ev) => {
        if (ev?.event === 'interrupted') setStatus((s) => (s === 'joined' ? 'reconnecting' : s));
        if (ev?.event === 'connected') setStatus((s) => (s === 'reconnecting' ? 'joined' : s));
      });
      c.on('network-quality-change', (ev) => {
        const state = (ev as { networkState?: string } | undefined)?.networkState;
        setNetworkWeak(state === 'bad' || state === 'low' || state === 'warning');
      });
      c.on('error', (ev) => {
        const { problem: p, reason } = fatalProblem(ev?.error);
        // Our own teardown below must not read as "the other side ended it".
        leavingRef.current = true;
        if (p.kind === 'connection' && autoRejoinsRef.current < MAX_AUTO_REJOINS) {
          // One quiet retry before bothering anyone.
          autoRejoinsRef.current += 1;
          setStatus('reconnecting');
          void teardown(c).then(() => {
            if (!cancelled) setAttempt((n) => n + 1);
          });
          return;
        }
        setProblem(p);
        setStatus('error');
        void teardown(c);
        if (p.retry !== 'rejoin') ended(reason);
      });
      c.on('left-meeting', () => {
        setStatus((s) => (s === 'error' || s === 'reconnecting' ? s : 'left'));
        if (!leavingRef.current) ended('remote');
      });

      try {
        await c.join({ url: roomUrl, token, userName });
      } catch {
        // The 'error' event has the detail; make sure something is shown.
        if (!cancelled && !c.isDestroyed()) {
          setProblem((prev) => prev || fatalProblem(undefined).problem);
          setStatus((s) => (s === 'reconnecting' ? s : 'error'));
        }
      }
    })();

    const onPageHide = (e: PageTransitionEvent) => {
      if (!e.persisted && callRef.current) {
        leavingRef.current = true;
        void teardown(callRef.current);
      }
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      leavingRef.current = true;
      const c = created || callRef.current;
      if (callRef.current === c) callRef.current = null;
      void teardown(c);
      setCall(null);
      setParticipants({});
    };
  }, [enabled, roomUrl, token, userName, video, attempt, teardown, ended]);

  const leave = useCallback(async () => {
    leavingRef.current = true;
    endedRef.current = true;
    const c = callRef.current;
    callRef.current = null;
    await teardown(c);
    setStatus('left');
    setCall(null);
  }, [teardown]);

  const retryDevices = useCallback(async () => {
    const c = callRef.current;
    setProblem(null);
    if (!c) return;
    // Turning the devices back on asks the browser again; if it still says
    // no, a new camera-error event explains why.
    c.setLocalAudio(true);
    if (video) c.setLocalVideo(true);
  }, [video]);

  const rejoin = useCallback(() => {
    setProblem(null);
    autoRejoinsRef.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  const dismissProblem = useCallback(() => setProblem(null), []);

  return {
    call,
    status,
    joined: status === 'joined' || status === 'reconnecting',
    participants,
    problem,
    networkWeak,
    leave,
    retryDevices,
    rejoin,
    dismissProblem,
  };
}
