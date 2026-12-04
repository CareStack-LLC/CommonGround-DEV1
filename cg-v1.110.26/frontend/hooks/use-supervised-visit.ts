'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { getAccessToken, type SupervisionInfo } from '@/lib/api';

export type SupervisionState = 'off' | 'active' | 'paused' | 'ended';

interface Options {
  /** From the join response; present only for the supervised parent. */
  supervision: SupervisionInfo | null | undefined;
  call: DailyCall | null;
  /** True once the Daily call has joined. */
  joined: boolean;
}

interface SupervisionMessage {
  type: 'supervision';
  action: 'warn' | 'pause' | 'resume' | 'end';
  reason?: string;
  child_text?: string;
  for_user_id?: string;
}

const API = process.env.NEXT_PUBLIC_API_URL || '';

/**
 * Supervised visits (client-relay mode).
 *
 * Supervised parent: records their OWN microphone in self-contained clips
 * (a fresh MediaRecorder per clip, so each upload is a complete file) and
 * sends them for checking. Every upload carries the Daily local-audio state
 * (`mic_state`: live | muted). While muted it sends a tiny heartbeat instead;
 * the server only counts a heartbeat that says "muted", checks that against
 * Daily when it can, and otherwise lists it as a self-reported mute. If
 * uploads stop, or clips can't be checked, the server pauses and then ends
 * the visit.
 *
 * Every participant: reacts to the server's warn / pause / resume / end
 * messages, delivered through Daily app messages.
 */
export function useSupervisedVisit({ supervision, call, joined }: Options) {
  const isSupervised = !!supervision;
  const [state, setState] = useState<SupervisionState>(isSupervised ? 'active' : 'off');
  const [warning, setWarning] = useState<string | null>(null);
  const [pauseReason, setPauseReason] = useState<string | null>(null);
  const stopped = useRef(false);

  const applyAction = useCallback((action?: string, reason?: string | null) => {
    if (action === 'warn') setWarning(reason || 'Please keep to the visit rules.');
    if (action === 'pause') {
      setState('paused');
      // The room-wide pause message carries no reason; keep the one we have.
      setPauseReason((prev) => reason || prev);
    }
    if (action === 'resume') {
      setState(isSupervised ? 'active' : 'off');
      setPauseReason(null);
    }
    if (action === 'end' || action === 'ended') {
      setState('ended');
      stopped.current = true;
    }
  }, [isSupervised]);

  // Server messages through Daily (all participants).
  useEffect(() => {
    if (!call) return;
    const onMessage = (ev: { data?: unknown }) => {
      const msg = ev?.data as SupervisionMessage | undefined;
      if (!msg || msg.type !== 'supervision') return;
      // Warnings are private to the supervised parent.
      if (msg.action === 'warn' && !isSupervised) return;
      applyAction(msg.action, msg.reason);
      if (msg.action === 'pause' && !isSupervised) {
        setState('paused');
        setPauseReason('The visit is paused for a moment.');
      }
    };
    call.on('app-message', onMessage);
    return () => {
      call.off('app-message', onMessage);
    };
  }, [call, isSupervised, applyAction]);

  // Audio relay (supervised parent only).
  useEffect(() => {
    if (!supervision || !call || !joined) return;
    stopped.current = false;
    const clipMs = Math.max(4, supervision.audio_chunk_seconds || 8) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const upload = async (blob: Blob, micState: 'live' | 'muted') => {
      const form = new FormData();
      form.append('audio', blob, blob.type.includes('mp4') ? 'clip.mp4' : 'clip.webm');
      form.append('mic_state', micState);
      try {
        const res = await fetch(`${API}/api/v1/supervision/sessions/${supervision.session_id}/audio`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${getAccessToken()}` },
          body: form,
        });
        if (res.ok) {
          const out = await res.json();
          applyAction(out.action, out.reason);
          if (out.status === 'paused') setState('paused');
        }
      } catch {
        // Network blip: the server's watchdog decides; keep trying.
      }
    };

    const recordClip = () => {
      if (stopped.current) return;
      const local = call.participants()?.local;
      const track = local?.tracks?.audio?.persistentTrack;
      const live = !!track && local?.tracks?.audio?.state === 'playable';
      if (!live || typeof MediaRecorder === 'undefined') {
        // Muted (or no recorder support): heartbeat only.
        void upload(new Blob([new Uint8Array(8)], { type: 'audio/webm' }), 'muted');
        timer = setTimeout(recordClip, clipMs);
        return;
      }
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(new MediaStream([track as MediaStreamTrack]), { mimeType: mime });
      const parts: BlobPart[] = [];
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      recorder.onstop = () => {
        void upload(new Blob(parts, { type: mime }), 'live');
        if (!stopped.current) recordClip();
      };
      recorder.start();
      timer = setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), clipMs);
    };

    recordClip();
    return () => {
      stopped.current = true;
      if (timer) clearTimeout(timer);
    };
  }, [supervision, call, joined, applyAction]);

  const acknowledge = useCallback(async () => {
    if (!supervision) return;
    const res = await fetch(`${API}/api/v1/supervision/sessions/${supervision.session_id}/resume`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    if (res.ok) applyAction('resume');
  }, [supervision, applyAction]);

  return {
    isSupervised,
    state,
    warning,
    dismissWarning: () => setWarning(null),
    pauseReason,
    acknowledge,
    consentText: supervision?.consent_text ?? null,
    rules: supervision?.rules ?? [],
  };
}
