'use client';

import { useEffect, useState } from 'react';
import { kidspaceFetch } from '@/lib/kidspace-fetch';

const API = process.env.NEXT_PUBLIC_API_URL || '';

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
 */
export function useScreenTime(active: boolean): ScreenTime | null {
  const [st, setSt] = useState<ScreenTime | null>(null);

  useEffect(() => {
    kidspaceFetch(`${API}/api/v1/kidspace/usage/today`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSt(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) return;
    const beat = () =>
      kidspaceFetch(`${API}/api/v1/kidspace/usage/heartbeat`, { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setSt(d))
        .catch(() => {});
    const id = window.setInterval(beat, 60_000);
    return () => window.clearInterval(id);
  }, [active]);

  return st;
}
