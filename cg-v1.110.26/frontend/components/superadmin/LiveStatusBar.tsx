'use client';

/**
 * Sticky bottom status bar — live platform vitals for any /superadmin page.
 *
 * Polls:
 *   - getPlatformHealth() every 20s → active_sessions + errors_24h + status
 *   - listAlertHistory({open_only: true, page_size: 1}) every 60s → firing count
 *
 * /admin/health also returns the 5-minute error rate (5xx share of requests,
 * sampled by the API worker that answers) and database round-trip time.
 *
 * 36px tall, fixed at the bottom. Pages should include pb-9 on their main
 * content to avoid being hidden behind it (the superadmin layout handles
 * this).
 */

import { useEffect, useState } from 'react';
import { Radio, AlertCircle, Activity, Database, Users as UsersIcon } from 'lucide-react';
import { adminAPI, type PlatformHealth } from '@/lib/admin-api';
import { timeAgo } from './helpers';

export function LiveStatusBar() {
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  const [firing, setFiring] = useState<number | null>(null);
  const [lastCheck, setLastCheck] = useState<string | null>(null);

  // Platform health — 20s
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const h = await adminAPI.getPlatformHealth();
        if (!cancelled) {
          setHealth(h);
          setLastCheck(new Date().toISOString());
        }
      } catch {
        // transient network — keep previous values
      }
    };
    tick();
    const handle = setInterval(tick, 20_000);
    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, []);

  // Firing alerts — 60s (lighter polling to keep request count low)
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const result = await adminAPI.listAlertHistory({ open_only: true, page_size: 1 });
        if (!cancelled) setFiring(result.total);
      } catch {
        // alert endpoint might not exist pre-migration — no-op
      }
    };
    tick();
    const handle = setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, []);

  // Color for the pulse dot matching the layout header's healthColor logic
  const healthColor =
    health?.status === 'healthy'
      ? 'bg-cg-sage'
      : health?.status === 'degraded'
        ? 'bg-cg-amber'
        : health?.status === 'critical'
          ? 'bg-red-500'
          : 'bg-cg-slate-strong';

  const firingColor = (firing ?? 0) > 0 ? 'text-red-400' : 'text-cg-slate-tint';

  const errorRate = health?.error_rate_5m_pct;
  const errorRateColor =
    errorRate === undefined ? 'text-white' : errorRate >= 5 ? 'text-red-400' : errorRate >= 1 ? 'text-cg-amber' : 'text-white';
  const latency = health?.db_latency_ms;
  const latencyColor =
    latency === undefined ? 'text-white' : latency >= 1000 ? 'text-red-400' : latency >= 300 ? 'text-cg-amber' : 'text-white';
  return (
    <div className="fixed bottom-0 left-0 right-0 z-30 h-9 bg-cg-ink/95 border-t border-cg-slate/20 flex items-center px-4 text-xs">
      <div className="flex items-center gap-2 mr-4">
        <div className={`relative flex items-center justify-center w-2 h-2`}>
          <span className={`absolute inline-flex h-full w-full rounded-full ${healthColor} ${health?.status === 'healthy' ? 'animate-pulse' : ''} opacity-75`} />
          <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${healthColor}`} />
        </div>
        <Radio className="w-3 h-3 text-cg-sage-light" aria-hidden="true" />
        <span className="text-cg-sage-light/90 font-medium">Live</span>
      </div>

      <div className="hidden sm:flex items-center gap-1.5 mr-4 text-cg-slate-muted">
        <UsersIcon className="w-3 h-3" aria-hidden="true" />
        <span title="Customer accounts active in the last hour (admins not counted)">Online users:</span>
        <span className="text-white font-medium">
          {health?.active_sessions ?? '—'}
        </span>
      </div>

      <div className="hidden md:flex items-center gap-1.5 mr-4 text-cg-slate-muted">
        <Activity className="w-3 h-3" aria-hidden="true" />
        <span>Error rate (5m):</span>
        <span
          className={`font-medium ${errorRateColor}`}
          title={health?.requests_5m !== undefined ? `${health.errors_5m ?? 0} server errors in ${health.requests_5m} requests` : undefined}
        >
          {errorRate === undefined ? '—' : `${errorRate.toFixed(errorRate < 10 ? 1 : 0)}%`}
        </span>
      </div>

      <div className="flex items-center gap-1.5 mr-4">
        <AlertCircle className={`w-3 h-3 ${firingColor}`} />
        <span className="text-cg-slate-muted">Alerts firing:</span>
        <span className={`font-medium ${firingColor}`}>
          {firing ?? '—'}
        </span>
      </div>

      <div className="hidden lg:flex items-center gap-1.5 mr-4 text-cg-slate-muted">
        <Database className="w-3 h-3" aria-hidden="true" />
        <span>DB latency:</span>
        <span className={`font-medium ${latencyColor}`}>
          {latency === undefined ? '—' : `${Math.round(latency)} ms`}
        </span>
      </div>

      <div className="flex-1" />

      <div className="hidden sm:block text-muted-foreground">
        Checked {timeAgo(lastCheck)}
      </div>
    </div>
  );
}
