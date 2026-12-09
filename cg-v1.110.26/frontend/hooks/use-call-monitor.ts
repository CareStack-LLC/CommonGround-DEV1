'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { getAccessToken } from '@/lib/api';

/**
 * Live safety checks on a call with a child.
 *
 * The server decides everything; this hook only (a) asks the server what the
 * screen may claim, and (b) on an ADULT's device, relays that adult's own
 * microphone for checking:
 *
 *   - 8 second self-contained clips (a fresh MediaRecorder per clip)
 *   - a quiet clip is not uploaded; a tiny "silent" heartbeat is sent instead
 *   - a muted microphone sends a "muted" heartbeat
 *
 * If uploads stop, the server pauses and then ends a Circle call by itself.
 * A child's device never records or uploads anything here.
 */

/** What the server says about checks right now. `active` is the only state
 * in which a "protected" badge may be shown. */
export type CallMonitorState =
  | 'unknown'      // not asked yet, or the status request failed
  | 'off'          // this family has call monitoring turned off
  | 'waiting'      // no monitored adult has joined yet
  | 'starting'     // joined, nothing checked yet
  | 'active'       // a check landed in the last 30 seconds
  | 'paused'       // the adult is muted by the server
  | 'unavailable'  // checks are not running right now
  | 'ended';

export type CallMonitorAuth = 'parent' | 'child' | 'circle';
/** 'circle' = /circle-calls/{id}; 'kidcoms' = /kidcoms/sessions/{id}. */
export type CallMonitorKind = 'circle' | 'kidcoms';

interface Options {
  kind: CallMonitorKind;
  sessionId: string | null | undefined;
  auth: CallMonitorAuth;
  call: DailyCall | null;
  /** True once the Daily call has joined. */
  joined: boolean;
  /** Set false to stop everything (for example on a supervised visit, which has its own relay). */
  enabled?: boolean;
}

interface StatusResponse {
  state?: CallMonitorState;
  protected?: boolean;
  child_text?: string;
  pause_kind?: 'violation' | 'monitoring' | 'unchecked' | null;
  relay?: { monitor_id: string; clip_seconds: number; notice: string; strikes: number };
  /** Child's device only: the adults (Daily user ids) whose speech to listen for. */
  listen_for?: string[];
  // Upload replies only:
  action?: 'none' | 'nudge' | 'warn' | 'pause' | 'paused' | 'end' | 'ended' | 'unavailable';
  message?: string | null;
}

const API = process.env.NEXT_PUBLIC_API_URL || '';
const STATUS_EVERY_MS = 5000;
/** Peak level (0..1) under which a clip counts as quiet and is not uploaded. */
const QUIET_PEAK = 0.02;
/** Child's device: how often it says whether it heard a monitored adult speak. */
const HEAR_EVERY_MS = 4000;
/** Child's device: received level that counts as hearing speech. */
const HEARD_PEAK = 0.05;

/** A parent sends its in-memory Bearer token. A child or Circle contact sends
 * nothing here: its HttpOnly session cookie goes with `credentials: 'include'`. */
function authHeader(auth: CallMonitorAuth): Record<string, string> {
  if (auth !== 'parent') return {};
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function basePath(kind: CallMonitorKind, sessionId: string): string {
  return kind === 'circle'
    ? `${API}/api/v1/circle-calls/${sessionId}/monitor`
    : `${API}/api/v1/kidcoms/sessions/${sessionId}/monitor`;
}

/**
 * Child's device: the loudest moment of a REMOTE track since the last take().
 * Only a number stays on the device; nothing is recorded.
 */
function liveMeter(track: MediaStreamTrack): { take: () => number | null; stop: () => void } {
  try {
    const Ctx: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return { take: () => null, stop: () => undefined };
    const ctx = new Ctx();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let peak = 0;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      for (let i = 0; i < buf.length; i += 1) {
        const v = Math.abs(buf[i]);
        if (v > peak) peak = v;
      }
    }, 150);
    return {
      take: () => {
        if (ctx.state !== 'running') {
          void ctx.resume().catch(() => undefined);
          return null;
        }
        const p = peak;
        peak = 0;
        return p;
      },
      stop: () => {
        clearInterval(timer);
        source.disconnect();
        void ctx.close().catch(() => undefined);
      },
    };
  } catch {
    return { take: () => null, stop: () => undefined };
  }
}

/** Tracks the loudest moment of a clip so quiet clips can be skipped. */
function levelMeter(track: MediaStreamTrack): { peak: () => number | null; stop: () => void } {
  try {
    const Ctx: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return { peak: () => null, stop: () => undefined };
    const ctx = new Ctx();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let peak = 0;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      for (let i = 0; i < buf.length; i += 1) {
        const v = Math.abs(buf[i]);
        if (v > peak) peak = v;
      }
    }, 150);
    return {
      // A suspended context never measured anything: unknown, so upload the clip.
      peak: () => (ctx.state === 'running' ? peak : null),
      stop: () => {
        clearInterval(timer);
        source.disconnect();
        void ctx.close().catch(() => undefined);
      },
    };
  } catch {
    return { peak: () => null, stop: () => undefined };
  }
}

export function useCallMonitor({ kind, sessionId, auth, call, joined, enabled = true }: Options) {
  const [state, setState] = useState<CallMonitorState>('unknown');
  const [childText, setChildText] = useState<string | null>(null);
  const [pauseKind, setPauseKind] = useState<StatusResponse['pause_kind']>(null);
  const [relay, setRelay] = useState<StatusResponse['relay'] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [listenFor, setListenFor] = useState<string[]>([]);
  const pauseKindRef = useRef<StatusResponse['pause_kind']>(null);

  const active = enabled && !!sessionId && joined;

  const apply = useCallback((out: StatusResponse) => {
    if (out.state) setState(out.state);
    setChildText(out.child_text ?? null);
    setPauseKind(out.pause_kind ?? null);
    pauseKindRef.current = out.state === 'paused' ? out.pause_kind ?? null : null;
    if (out.relay) setRelay(out.relay);
    if (out.listen_for) {
      const next = out.listen_for;
      setListenFor((prev) => (prev.join('|') === next.join('|') ? prev : next));
    }
    // A swearing nudge and a first warning are private reminders to this adult.
    if ((out.action === 'warn' || out.action === 'nudge') && out.message) setWarning(out.message);
    if (out.action && out.action !== 'none' && out.action !== 'warn' && out.action !== 'nudge') {
      setMessage(out.message ?? null);
    }
    if (out.state === 'active') setMessage(null);
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await fetch(`${basePath(kind, sessionId)}/status`, {
        credentials: 'include',
        headers: authHeader(auth),
      });
      if (res.ok) apply((await res.json()) as StatusResponse);
      else setState('unknown');
    } catch {
      // Can't reach the server: we don't know, so we claim nothing.
      setState('unknown');
    }
  }, [kind, sessionId, auth, apply]);

  // Status: poll, and ask again straight away when the server signals a change.
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => void fetchStatus(), 0);
    const timer = setInterval(() => void fetchStatus(), STATUS_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, fetchStatus]);

  useEffect(() => {
    if (!active || !call) return;
    const onMessage = (ev: { data?: unknown }) => {
      const msg = ev?.data as { type?: string; action?: string; child_text?: string } | undefined;
      if (!msg || msg.type !== 'call_monitor') return;
      if (msg.action === 'pause') {
        setState('paused');
        setChildText(msg.child_text ?? null);
      }
      if (msg.action === 'end') {
        setState('ended');
        setChildText(msg.child_text ?? null);
      }
      void fetchStatus();
    };
    call.on('app-message', onMessage);
    return () => {
      call.off('app-message', onMessage);
    };
  }, [active, call, fetchStatus]);

  // Microphone relay: only on an adult's device, and only once the server has
  // said this adult is the one being checked.
  const relayOn = active && auth !== 'child' && !!relay && !!call;
  const clipSeconds = relay?.clip_seconds ?? 8;
  useEffect(() => {
    if (!relayOn || !call || !sessionId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clipMs = Math.max(4, clipSeconds) * 1000;
    const url = `${basePath(kind, sessionId)}/audio`;

    const send = async (micState: 'audio' | 'silent' | 'muted', blob?: Blob) => {
      const form = new FormData();
      form.append('state', micState);
      if (blob) form.append('audio', blob, blob.type.includes('mp4') ? 'clip.mp4' : 'clip.webm');
      try {
        const res = await fetch(url, {
          method: 'POST',
          credentials: 'include',
        headers: authHeader(auth),
          body: form,
        });
        if (res.ok) {
          const out = (await res.json()) as StatusResponse;
          apply(out);
          if (out.action === 'end' || out.action === 'ended') stopped = true;
        }
      } catch {
        // Network blip: keep trying. The server acts on its own if uploads stop.
      }
    };

    const next = () => {
      if (stopped) return;
      const local = call.participants()?.local;
      const track = local?.tracks?.audio?.persistentTrack as MediaStreamTrack | undefined;
      const usable = !!track && track.readyState === 'live' && typeof MediaRecorder !== 'undefined';
      // While the server has paused us because clips couldn't be checked, keep
      // sending real clips: one that is checked is what lifts the pause.
      const probing = pauseKindRef.current === 'unchecked' || pauseKindRef.current === 'monitoring';
      const micOn = local?.tracks?.audio?.state === 'playable';

      if (!usable || (!micOn && !probing)) {
        void send('muted');
        timer = setTimeout(next, clipMs);
        return;
      }
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(new MediaStream([track]), { mimeType: mime });
      } catch {
        void send('muted');
        timer = setTimeout(next, clipMs);
        return;
      }
      const meter = levelMeter(track);
      const parts: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onstop = () => {
        const peak = meter.peak();
        meter.stop();
        if (!probing && peak !== null && peak < QUIET_PEAK) void send('silent');
        else void send('audio', new Blob(parts, { type: mime }));
        next();
      };
      recorder.start();
      timer = setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, clipMs);
    };

    next();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [relayOn, call, sessionId, kind, auth, clipSeconds, apply]);

  // Child's device: say when it hears a monitored adult speak, so an adult
  // device that claims "muted" or "silent" while talking is caught. A yes is
  // the only thing sent: no audio, words or levels leave the child's device.
  const listenKey = listenFor.join('|');
  useEffect(() => {
    if (!active || auth !== 'child' || !call || !sessionId || !listenKey) return;
    const ids = new Set(listenKey.split('|'));
    const meters = new Map<string, { track: MediaStreamTrack; meter: ReturnType<typeof liveMeter> }>();
    const url = `${basePath(kind, sessionId)}/heard`;
    const tick = () => {
      let ps: ReturnType<DailyCall['participants']>;
      try {
        ps = call.participants();
      } catch {
        return;
      }
      for (const p of Object.values(ps)) {
        if (p.local || !ids.has(String(p.user_id))) continue;
        const track = p.tracks?.audio?.persistentTrack as MediaStreamTrack | undefined;
        const live = track && track.readyState === 'live' && p.tracks.audio.state === 'playable';
        const have = meters.get(p.session_id);
        if (!live) {
          have?.meter.stop();
          meters.delete(p.session_id);
          continue;
        }
        if (!have || have.track !== track) {
          have?.meter.stop();
          meters.set(p.session_id, { track, meter: liveMeter(track) });
          continue; // measure for a full interval first
        }
        const peak = have.meter.take();
        if (peak !== null && peak >= HEARD_PEAK) {
          void fetch(url, {
            method: 'POST',
            credentials: 'include',
            headers: { ...authHeader(auth), 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: String(p.user_id) }),
          }).catch(() => undefined);
        }
      }
    };
    const timer = setInterval(tick, HEAR_EVERY_MS);
    tick();
    return () => {
      clearInterval(timer);
      meters.forEach(({ meter }) => meter.stop());
    };
  }, [active, auth, call, sessionId, kind, listenKey]);

  const acknowledge = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await fetch(`${basePath(kind, sessionId)}/acknowledge`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeader(auth),
      });
      if (res.ok) {
        setMessage(null);
        apply((await res.json()) as StatusResponse);
      }
    } catch {
      // Stay paused; the button can be pressed again.
    }
  }, [kind, sessionId, auth, apply]);

  const shown: CallMonitorState = active ? state : 'unknown';
  return {
    /** Server-reported state; 'unknown' until the server has answered. */
    state: shown,
    /** True only while the server confirmed a check in the last 30 seconds. */
    isProtected: shown === 'active',
    /** True when this device is relaying its microphone for checking. */
    isRelaying: relayOn,
    /** Calm, fixed text for the child's screen while paused or after the server ended the call. */
    childText: active ? childText : null,
    pauseKind: shown === 'paused' ? pauseKind ?? null : null,
    /** Adults only: what the server said about a pause / gap / end. */
    message: active ? message : null,
    /** Adults only: a private reminder after something was flagged. */
    warning: active ? warning : null,
    dismissWarning: () => setWarning(null),
    /** Adults only: shown once so they know their microphone is checked. */
    notice: relay?.notice ?? null,
    acknowledge,
  };
}
