'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import { adminAPI, type LegalHold } from '@/lib/admin-api';

/**
 * Legal-hold register (super admin). Nightly retention skips anything an
 * active hold covers: the whole family file, or one record type.
 */
export default function LegalHoldsPage() {
  const [holds, setHolds] = useState<LegalHold[] | null>(null);
  const [recordTypes, setRecordTypes] = useState<string[]>([]);
  const [includeReleased, setIncludeReleased] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ family_file_id: '', record_type: '', reason: '', review_date: '' });

  const load = useCallback(async () => {
    try {
      const [res, types] = await Promise.all([
        adminAPI.listLegalHolds({ includeReleased }),
        adminAPI.legalHoldRecordTypes(),
      ]);
      setHolds(res.items);
      setRecordTypes(types.record_types);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We couldn’t load the holds. Try again.');
    }
  }, [includeReleased]);

  useEffect(() => {
    load();
  }, [load]);

  const place = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await adminAPI.placeLegalHold({
        family_file_id: form.family_file_id.trim(),
        record_type: form.record_type || null,
        reason: form.reason.trim(),
        review_date: form.review_date || null,
      });
      setForm({ family_file_id: '', record_type: '', reason: '', review_date: '' });
      setNotice('Hold placed. Retention will skip this data from the next run.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t place the hold.');
    } finally {
      setBusy(false);
    }
  };

  const release = async (hold: LegalHold) => {
    const reason = window.prompt('Why is this hold being released?');
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await adminAPI.releaseLegalHold(hold.id, reason.trim());
      setNotice('Hold released. Normal retention applies again.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t release the hold.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Scale className="h-7 w-7 text-slate-700" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Legal holds</h1>
            <p className="text-sm text-slate-500">
              Data under an active hold is never deleted by retention. Holds set on individual records
              (calls, messages, recordings) still count too.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      <form onSubmit={place} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="font-semibold text-slate-900">Place a hold</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Family file ID</span>
            <input
              required
              value={form.family_file_id}
              onChange={(e) => setForm({ ...form, family_file_id: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
            />
          </label>
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Record type</span>
            <select
              value={form.record_type}
              onChange={(e) => setForm({ ...form, record_type: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
            >
              <option value="">Everything in the family file</option>
              {recordTypes.map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm md:col-span-2">
            <span className="block font-medium text-slate-700">Reason (court order, subpoena, request…)</span>
            <textarea
              required
              minLength={3}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              rows={2}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
            />
          </label>
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Review date</span>
            <input
              type="date"
              value={form.review_date}
              onChange={(e) => setForm({ ...form, review_date: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Place hold
        </button>
      </form>

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="font-semibold text-slate-900">Register</h2>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={includeReleased}
              onChange={(e) => setIncludeReleased(e.target.checked)}
            />
            Show released holds
          </label>
        </div>
        {holds === null ? (
          <p role="status" className="p-4 text-sm text-slate-500">Loading…</p>
        ) : holds.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No holds.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-2">Family file</th>
                <th className="px-4 py-2">Covers</th>
                <th className="px-4 py-2">Reason</th>
                <th className="px-4 py-2">Placed</th>
                <th className="px-4 py-2">Review</th>
                <th className="px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {holds.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{h.family_file_number || h.family_file_id}</div>
                    {h.family_title && <div className="text-slate-500">{h.family_title}</div>}
                  </td>
                  <td className="px-4 py-2">{h.record_type ? h.record_type.replace(/_/g, ' ') : 'Everything'}</td>
                  <td className="px-4 py-2 max-w-xs">{h.reason}</td>
                  <td className="px-4 py-2">
                    {h.placed_at ? new Date(h.placed_at + 'Z').toLocaleDateString() : '—'}
                    <div className="text-xs text-slate-500">by {h.placed_by}</div>
                  </td>
                  <td className={`px-4 py-2 ${h.review_overdue ? 'text-red-700 font-medium' : ''}`}>
                    {h.review_date || '—'}
                    {h.review_overdue && <div className="text-xs">Review overdue</div>}
                  </td>
                  <td className="px-4 py-2">
                    {h.is_active ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => release(h)}
                        className="rounded-md border border-slate-300 px-3 py-1 text-sm"
                      >
                        Release
                      </button>
                    ) : (
                      <span className="text-slate-500">
                        Released {h.released_at ? new Date(h.released_at + 'Z').toLocaleDateString() : ''}
                        {h.release_reason && <span className="block text-xs">{h.release_reason}</span>}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
