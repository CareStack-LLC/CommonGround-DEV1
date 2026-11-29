'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { ParentLetter, SchedulePreview } from '@/lib/court-order-api';

/**
 * 12-week preview of who has the children each day.
 *
 * Wide screens get a 7-column grid (role="grid", one tab stop, arrow keys move
 * between days, Home/End jump within a week, Page Up/Down by four weeks).
 * Phones get a plain list grouped by week. Every day carries a text label, and
 * the parent is shown as a letter as well as a color.
 */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface DayInfo {
  key: string; // YYYY-MM-DD
  date: Date; // local midnight, used only for formatting
  parent: ParentLetter | null; // who has the children at noon
  handoffs: { time: string; to: ParentLetter | null }[];
  label: string;
}

function parseLocal(iso: string): Date {
  // Naive local ISO ("2026-12-01T18:00:00") -> Date in the browser's zone with the same wall clock.
  const [d, t = '00:00:00'] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm, ss] = t.split(':').map((x) => parseInt(x, 10) || 0);
  return new Date(y, m - 1, day, hh, mm, ss);
}

function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const longFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const shortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function buildDays(
  preview: SchedulePreview,
  names: Record<ParentLetter, string>,
  days = 84,
): DayInfo[] {
  if (preview.blocks.length === 0) return [];
  const blocks = preview.blocks.map((b) => ({
    parent: b.parent,
    start: parseLocal(b.start_local),
    end: parseLocal(b.end_local),
  }));
  const idToParent = new Map<string, ParentLetter>();
  for (const b of preview.blocks) if (b.parent_id) idToParent.set(b.parent_id, b.parent);

  const handoffsByDay = new Map<string, { at: Date; to: ParentLetter | null }[]>();
  for (const h of preview.handoffs) {
    const at = parseLocal(h.at_local);
    const k = dayKey(at);
    const list = handoffsByDay.get(k) ?? [];
    list.push({ at, to: h.to_parent_id ? idToParent.get(h.to_parent_id) ?? null : null });
    handoffsByDay.set(k, list);
  }

  const first = new Date(blocks[0].start);
  first.setHours(0, 0, 0, 0);
  // Start the grid on the Monday on or before the first day.
  const offset = (first.getDay() + 6) % 7;
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - offset);

  const total = Math.ceil((offset + days) / 7) * 7;
  const out: DayInfo[] = [];
  for (let i = 0; i < total; i++) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + i);
    const noon = new Date(date);
    noon.setHours(12, 0, 0, 0);
    const inRange = i >= offset && i < offset + days;
    const block = inRange ? blocks.find((b) => b.start <= noon && noon < b.end) : undefined;
    const parent = block?.parent ?? null;
    const hs = inRange ? handoffsByDay.get(dayKey(date)) ?? [] : [];
    const handoffs = hs
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((h) => ({ time: timeFmt.format(h.at), to: h.to }));

    let label = longFmt.format(date);
    if (!inRange) label += ': outside the preview';
    else {
      label += `: ${parent ? names[parent] : 'no one scheduled'}`;
      for (const h of handoffs) label += `. Handoff at ${h.time}${h.to ? ` to ${names[h.to]}` : ''}`;
    }
    out.push({ key: dayKey(date), date, parent: inRange ? parent : null, handoffs, label });
  }
  return out;
}

const tone: Record<ParentLetter, string> = {
  A: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage/40',
  B: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber/40',
};

export function ParentLegend({ names }: { names: Record<ParentLetter, string> }) {
  return (
    <ul className="flex flex-wrap gap-3 text-sm" aria-label="Legend">
      {(['A', 'B'] as ParentLetter[]).map((p) => (
        <li key={p} className="flex items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md border text-xs font-bold ${tone[p]}`}
            aria-hidden="true"
          >
            {p}
          </span>
          {names[p]}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <ArrowLeftRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        Handoff day
      </li>
    </ul>
  );
}

export function SchedulePreviewGrid({
  preview,
  names,
  caption,
}: {
  preview: SchedulePreview;
  names: Record<ParentLetter, string>;
  caption: string;
}) {
  const days = useMemo(() => buildDays(preview, names), [preview, names]);
  const firstInRange = Math.max(0, days.findIndex((d) => !d.label.endsWith('outside the preview')));
  const [active, setActive] = useState(firstInRange);
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const activeIndex = Math.min(active, Math.max(0, days.length - 1));

  const weeks: DayInfo[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));

  const move = (to: number) => {
    const next = Math.max(0, Math.min(days.length - 1, to));
    setActive(next);
    cellRefs.current[next]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, i: number) => {
    const col = i % 7;
    const map: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i + 7,
      ArrowUp: i - 7,
      Home: e.ctrlKey ? 0 : i - col,
      End: e.ctrlKey ? days.length - 1 : i - col + 6,
      PageDown: i + 28,
      PageUp: i - 28,
    };
    if (e.key in map) {
      e.preventDefault();
      move(map[e.key]);
    }
  };

  if (days.length === 0) {
    return <p className="text-sm text-muted-foreground">No parenting time to show for this schedule.</p>;
  }

  return (
    <div>
      {/* Wide screens: grid */}
      <div
        role="grid"
        aria-label={caption}
        aria-readonly="true"
        className="hidden md:block"
      >
        <div role="row" className="grid grid-cols-7 gap-1 mb-1">
          {WEEKDAYS.map((d) => (
            <div key={d} role="columnheader" className="text-xs font-semibold text-muted-foreground text-center py-1">
              {d}
            </div>
          ))}
        </div>
        {weeks.map((week, w) => (
          <div key={week[0].key} role="row" className="grid grid-cols-7 gap-1 mb-1">
            {week.map((day, c) => {
              const i = w * 7 + c;
              const out = day.label.endsWith('outside the preview');
              return (
                <div
                  key={day.key}
                  ref={(el) => {
                    cellRefs.current[i] = el;
                  }}
                  role="gridcell"
                  tabIndex={i === activeIndex ? 0 : -1}
                  aria-label={day.label}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  onFocus={() => setActive(i)}
                  className={`relative min-h-14 rounded-lg border p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-1 ${
                    out
                      ? 'border-dashed border-border bg-transparent text-muted-foreground/60'
                      : day.parent
                        ? tone[day.parent]
                        : 'border-border bg-muted text-muted-foreground'
                  }`}
                >
                  <span className="block text-xs font-medium" aria-hidden="true">
                    {day.date.getDate() === 1 || i === 0 ? shortFmt.format(day.date) : day.date.getDate()}
                  </span>
                  {!out && day.parent && (
                    <span className="block text-sm font-bold" aria-hidden="true">
                      {day.parent}
                    </span>
                  )}
                  {day.handoffs.length > 0 && (
                    <ArrowLeftRight className="absolute right-1.5 top-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Phones: list */}
      <div className="md:hidden space-y-4" aria-label={caption} role="region">
        {weeks.map((week) => {
          const inRange = week.filter((d) => !d.label.endsWith('outside the preview'));
          if (inRange.length === 0) return null;
          return (
            <section key={week[0].key}>
              <h4 className="text-sm font-semibold text-foreground mb-1.5">
                Week of {shortFmt.format(inRange[0].date)}
              </h4>
              <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {inRange.map((day) => (
                  <li key={day.key} className="flex items-center gap-3 px-3 py-2 bg-card">
                    <span
                      className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                        day.parent ? tone[day.parent] : 'border-border bg-muted'
                      }`}
                      aria-hidden="true"
                    >
                      {day.parent ?? '-'}
                    </span>
                    <span className="sr-only">{day.label}</span>
                    <span className="flex-1 min-w-0 text-sm" aria-hidden="true">
                      <span className="font-medium text-foreground">{longFmt.format(day.date)}</span>
                      <span className="block text-muted-foreground">
                        {day.parent ? names[day.parent] : 'No one scheduled'}
                        {day.handoffs.map((h) => ` · Handoff ${h.time}`).join('')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
