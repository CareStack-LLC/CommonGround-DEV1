'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { useCallMonitor, type CallMonitorAuth, type CallMonitorState } from '@/hooks/use-call-monitor';

/**
 * ARIA Sentiment Shield: compatibility wrapper over the call monitor.
 *
 * This hook used to start Daily's client-side transcription (which needs an
 * owner token and a paid plan) and post each line to
 * `/api/v1/calls/{id}/transcript-chunk`, a route that never existed. Nothing
 * was checked, yet `isMonitoring` turned true and screens showed "Protected".
 *
 * It now delegates to `useCallMonitor` (hooks/use-call-monitor.ts), the one
 * working path: an adult's device relays its own microphone to the server,
 * which transcribes, checks and enforces. The return shape is unchanged so
 * existing call pages keep working, with one honest difference:
 *
 *   `isMonitoring` is true only while the SERVER confirmed a check in the
 *   last 30 seconds. It is not "we asked for monitoring".
 *
 * New code should use `useCallMonitor` directly.
 */

export type SensitivityLevel = 'strict' | 'moderate' | 'relaxed' | 'off';

export interface ARIAIntervention {
  id: string;
  type: 'warning' | 'mute' | 'terminate';
  message: string;
  severity: string;
  speakerId?: string;
  muteDurationSeconds?: number;
  timestamp: Date;
}

export interface TranscriptChunk {
  sessionId: string;
  speakerId: string;
  speakerName: string;
  text: string;
  timestamp: Date;
  isFinal: boolean;
}

export interface UseARIASentimentShieldOptions {
  callRef: React.MutableRefObject<DailyCall | null>;
  /** KidComs session id. */
  sessionId: string;
  sessionType: 'parent_call' | 'my_circle';
  userId: string;
  userName: string;
  /** Kept for compatibility. Sensitivity is decided by the server, never the client. */
  sensitivityLevel?: SensitivityLevel;
  callStartTime?: number;
  /** Whose device this is. Defaults from the page: /my-circle/child is a child, otherwise a contact. */
  auth?: CallMonitorAuth;
  onIntervention?: (intervention: ARIAIntervention) => void;
  /** Never called: transcripts stay on the server. */
  onTranscript?: (chunk: TranscriptChunk) => void;
  onError?: (error: Error) => void;
}

export interface UseARIASentimentShieldReturn {
  /** True only while the server confirmed a check in the last 30 seconds. */
  isMonitoring: boolean;
  /** True while this device is relaying its microphone for checking. */
  isTranscribing: boolean;
  startMonitoring: () => Promise<void>;
  stopMonitoring: () => void;
  interventions: ARIAIntervention[];
  /** Always empty: transcripts stay on the server. */
  latestTranscript: string;
  clearInterventions: () => void;
  /** Server-reported state, for screens that show more than a badge. */
  monitorState: CallMonitorState;
  pauseKind: string | null | undefined;
  acknowledge: () => Promise<unknown> | void;
}

/** A contact paused for something they said is let back in after this long on
 * pages that have no "I understand" button of their own. One more ends the call. */

function defaultAuth(): CallMonitorAuth {
  if (typeof window !== 'undefined' && window.location.pathname.includes('/my-circle/child')) return 'child';
  return 'circle';
}

export function useARIASentimentShield({
  callRef,
  sessionId,
  sessionType,
  userId,
  auth,
  onIntervention,
}: UseARIASentimentShieldOptions): UseARIASentimentShieldReturn {
  const [call, setCall] = useState<DailyCall | null>(null);
  const [interventions, setInterventions] = useState<ARIAIntervention[]>([]);
  const onInterventionRef = useRef(onIntervention);
  useEffect(() => {
    onInterventionRef.current = onIntervention;
  }, [onIntervention]);

  const who = auth ?? defaultAuth();
  const monitor = useCallMonitor({
    kind: 'kidcoms',
    sessionId: sessionId || null,
    auth: who,
    call,
    joined: !!call,
    // Parent-to-parent calls have no child on them and are not covered here.
    enabled: sessionType === 'my_circle',
  });

  const startMonitoring = useCallback(async () => {
    setCall(callRef.current);
  }, [callRef]);

  const stopMonitoring = useCallback(() => {
    setCall(null);
  }, []);

  // Stop when the call is left, even if the page never calls stopMonitoring.
  useEffect(() => {
    if (!call) return;
    const onLeft = () => setCall(null);
    call.on('left-meeting', onLeft);
    return () => {
      call.off('left-meeting', onLeft);
    };
  }, [call]);

  const emit = useCallback((type: ARIAIntervention['type'], message: string, severity: string) => {
    const intervention: ARIAIntervention = {
      id: `monitor-${Date.now()}`,
      type,
      message,
      severity,
      speakerId: userId,
      muteDurationSeconds: undefined,
      timestamp: new Date(),
    };
    // Deferred: this is called from effects that mirror server state.
    setTimeout(() => {
      setInterventions((prev) => [...prev, intervention]);
      onInterventionRef.current?.(intervention);
    }, 0);
  }, [userId]);

  // Adults only: turn the server's private messages into the old intervention shape.
  const { warning, dismissWarning, state, pauseKind, message, acknowledge } = monitor;
  const adult = who !== 'child';
  useEffect(() => {
    if (!adult || !warning) return;
    emit('warning', warning, 'medium');
    const timer = setTimeout(dismissWarning, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adult, warning, emit]);

  useEffect(() => {
    if (!adult) return;
    if (state === 'paused' && pauseKind === 'violation') {
      emit(
        'mute',
        `${message || 'Your microphone and camera are paused.'} Choose "I understand" to carry on.`,
        'high',
      );
      // No automatic resume: a pause for something that was said lifts only
      // when the adult acknowledges it (the page calls `acknowledge`).
      return undefined;
    }
    if (state === 'paused') {
      emit('mute', message || "Safety checks aren't available right now, so your microphone and camera are paused.", 'medium');
    }
    if (state === 'ended' && message) emit('terminate', message, 'severe');
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adult, state, pauseKind, emit]);

  const clearInterventions = useCallback(() => setInterventions([]), []);

  return {
    isMonitoring: monitor.isProtected,
    isTranscribing: monitor.isRelaying,
    startMonitoring,
    stopMonitoring,
    interventions,
    latestTranscript: '',
    clearInterventions,
    monitorState: monitor.state,
    pauseKind: monitor.pauseKind,
    acknowledge,
  };
}

export default useARIASentimentShield;
