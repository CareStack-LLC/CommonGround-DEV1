'use client';

import { useEffect, useRef } from 'react';
import {
  matchCategories,
  phraseLanguage,
  speechTag,
  type WellbeingCategory,
} from '@/components/aria/wellbeing-phrases';

/**
 * Child wellbeing signal, on the child's own device.
 *
 * During a call, the browser's own speech recognition listens for a short list
 * of phrases ("help me", "I'm scared"...). It runs ONLY when the browser can
 * recognise speech on the device itself (Web Speech API with local
 * processing). If it can't, the feature is off: audio is never streamed to a
 * speech service or anywhere else.
 *
 * On a match the device sends only `{category, at}`. The words are dropped as
 * soon as they are matched; nothing is stored or sent. The child sees nothing:
 * this hook renders no UI.
 *
 * The server decides whether it is on (family setting), requires parental
 * consent, and rate-limits; this hook also waits 5 minutes per category.
 */

const API = process.env.NEXT_PUBLIC_API_URL || '';
const COOLDOWN_MS = 5 * 60 * 1000;
const RESTART_DELAY_MS = 1500;
const MAX_RESTARTS = 30;

interface Options {
  /** /aria-family/calls/{sessionId}: a Circle call or a KidComs session id. */
  sessionId: string | null | undefined;
  /** True once the child has joined the call. */
  active: boolean;
}

// Minimal Web Speech API shapes (on-device recognition is newer than lib.dom).
interface SpeechAlternative { transcript: string }
interface SpeechResult { isFinal: boolean; 0: SpeechAlternative; length: number }
interface SpeechResultEvent { resultIndex: number; results: { length: number; [i: number]: SpeechResult } }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  mode?: string;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
interface RecognitionCtor {
  new (): Recognition;
  /** Newer Chrome: availability of on-device recognition. */
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
  /** Earlier on-device origin trial shape. */
  availableOnDevice?: (lang: string) => Promise<string>;
}

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * A recogniser that is guaranteed to stay on the device, or null.
 * 'downloadable' is treated as unavailable: we never trigger a download here.
 */
async function onDeviceRecognizer(lang: string): Promise<Recognition | null> {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  try {
    if (typeof Ctor.available === 'function') {
      const status = await Ctor.available({ langs: [lang], processLocally: true });
      if (status !== 'available') return null;
      const rec = new Ctor();
      if (!('processLocally' in rec)) return null;
      rec.processLocally = true;
      return rec;
    }
    if (typeof Ctor.availableOnDevice === 'function') {
      const status = await Ctor.availableOnDevice(lang);
      if (status !== 'available') return null;
      const rec = new Ctor();
      if (!('mode' in rec)) return null;
      rec.mode = 'ondevice-only';
      return rec;
    }
  } catch {
    return null;
  }
  // Recognition exists but can't promise on-device processing: off.
  return null;
}

function childToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('child_token');
}

export function useChildWellbeingFlag({ sessionId, active }: Options): void {
  const lastSent = useRef<Partial<Record<WellbeingCategory, number>>>({});

  useEffect(() => {
    if (!active || !sessionId) return;
    const token = childToken();
    if (!token) return;

    let stopped = false;
    let rec: Recognition | null = null;
    let restarts = 0;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    const url = `${API}/api/v1/aria-family/calls/${sessionId}/child-flag`;
    const headers = { Authorization: `Bearer ${token}` };

    const send = (category: WellbeingCategory) => {
      const now = Date.now();
      const last = lastSent.current[category];
      if (last && now - last < COOLDOWN_MS) return;
      lastSent.current[category] = now;
      // Only the category and the time. Never the words.
      void fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, at: new Date(now).toISOString() }),
      }).catch(() => undefined);
    };

    (async () => {
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) return;
        const cfg = (await res.json()) as { enabled?: boolean };
        if (!cfg.enabled || stopped) return;
      } catch {
        return;
      }

      const lang = phraseLanguage(typeof navigator !== 'undefined' ? navigator.language : 'en');
      rec = await onDeviceRecognizer(speechTag(lang));
      if (!rec || stopped) return;

      rec.lang = speechTag(lang);
      rec.continuous = true;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i += 1) {
          const result = e.results[i];
          if (!result?.isFinal) continue;
          // Match and drop: the transcript goes no further than this line.
          matchCategories(result[0]?.transcript || '', lang).forEach(send);
        }
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'language-not-supported') {
          stopped = true;
        }
      };
      rec.onend = () => {
        if (stopped || restarts >= MAX_RESTARTS) return;
        restarts += 1;
        restartTimer = setTimeout(() => {
          try {
            if (!stopped) rec?.start();
          } catch {
            /* already started */
          }
        }, RESTART_DELAY_MS);
      };
      try {
        rec.start();
      } catch {
        /* the browser refused; the feature stays off */
      }
    })();

    return () => {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (rec) {
        rec.onresult = null;
        rec.onend = null;
        rec.onerror = null;
        try {
          rec.abort();
        } catch {
          /* not running */
        }
      }
    };
  }, [sessionId, active]);
}
