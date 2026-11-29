'use client';

import { useEffect, useState } from 'react';
import { kidcomsAPI } from '@/lib/api';

const API = process.env.NEXT_PUBLIC_API_URL || '';
const OPTIONS: Array<[string, number | null]> = [
  ['No limit', null], ['30 minutes', 30], ['45 minutes', 45], ['1 hour', 60],
  ['1½ hours', 90], ['2 hours', 120],
];

interface Title { id: string; title: string; kind: 'Movie' | 'Book'; ages?: string }

/**
 * Parent controls for KidSpace videos and books: a daily time budget per
 * child and titles to hide from this family. Saved separately from the rest
 * of the KidComs settings form.
 */
export function KidSpaceMediaControls({ familyFileId }: { familyFileId: string }) {
  const [minutes, setMinutes] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [titles, setTitles] = useState<Title[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    kidcomsAPI.getSettings(familyFileId).then((s) => {
      setMinutes(s.media_daily_minutes ?? null);
      setBlocked(new Set(s.blocked_media_ids ?? []));
    }).catch(() => {});
    Promise.all([
      fetch(`${API}/api/v1/kidspace/movies?limit=200`).then((r) => r.json()).catch(() => ({ movies: [] })),
      fetch(`${API}/api/v1/kidspace/books?limit=200`).then((r) => r.json()).catch(() => ({ books: [] })),
    ]).then(([m, b]) => {
      const ages = (x: { age_min?: number; age_max?: number }) => (x.age_min != null ? `ages ${x.age_min}–${x.age_max}` : undefined);
      setTitles([
        ...(m.movies || []).map((x: { id: string; title: string; age_min?: number; age_max?: number }) => ({ id: x.id, title: x.title, kind: 'Movie' as const, ages: ages(x) })),
        ...(b.books || []).map((x: { id: string; title: string; age_min?: number; age_max?: number }) => ({ id: x.id, title: x.title, kind: 'Book' as const, ages: ages(x) })),
      ]);
    });
  }, [familyFileId]);

  async function save() {
    setSaving(true);
    setStatus(null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await kidcomsAPI.updateSettings(familyFileId, { media_daily_minutes: minutes, blocked_media_ids: [...blocked] } as any);
      setStatus('Saved.');
    } catch {
      setStatus("Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="ks-media-title" className="rounded-xl border border-border bg-card p-6">
      <h2 id="ks-media-title" className="text-lg font-semibold text-foreground">KidSpace videos and books</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Titles are already filtered by each child&apos;s age. You can also set a daily time limit and hide titles.
      </p>

      <label htmlFor="ks-minutes" className="mt-5 block text-sm font-medium text-foreground">Daily watching and reading time, per child</label>
      <select id="ks-minutes" value={minutes === null ? '' : String(minutes)}
              onChange={(e) => setMinutes(e.target.value === '' ? null : Number(e.target.value))}
              className="mt-2 w-full max-w-xs rounded-md border border-border bg-background px-3 py-2 text-sm">
        {OPTIONS.map(([label, v]) => <option key={label} value={v === null ? '' : v}>{label}</option>)}
      </select>
      <p className="mt-1 text-xs text-muted-foreground">Games, chat and calls don&apos;t count toward this.</p>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-foreground">Hide titles</legend>
        {titles.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No titles yet.</p>}
        <ul className="mt-2 max-h-72 space-y-1 overflow-auto pr-1">
          {titles.map((t) => (
            <li key={t.id}>
              <label className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted">
                <input type="checkbox" checked={blocked.has(t.id)}
                       onChange={(e) => setBlocked((prev) => {
                         const next = new Set(prev);
                         if (e.target.checked) next.add(t.id); else next.delete(t.id);
                         return next;
                       })}
                       className="h-5 w-5" />
                <span className="text-sm text-foreground">{t.title}</span>
                <span className="text-xs text-muted-foreground">{t.kind}{t.ages ? ` · ${t.ages}` : ''}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="mt-5 flex items-center gap-3">
        <button type="button" onClick={save} disabled={saving}
                className="rounded-md bg-cg-sage px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? 'Saving…' : 'Save KidSpace controls'}
        </button>
        {status && <p role="status" className="text-sm text-foreground">{status}</p>}
      </div>
    </section>
  );
}
