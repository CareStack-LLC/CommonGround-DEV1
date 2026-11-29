'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';
import { familyFilesAPI, type FamilyFile, type FamilyFileChild } from '@/lib/api';
import { getCustodyDays, type CustodyDay, type CustodyDaysResponse } from '@/lib/schedule-v2-api';
import {
  addDays,
  addMonths,
  dayKey,
  errorMessage,
  formatLongDay,
  formatMonthYear,
  parentNames,
  parseDay,
  percent,
  plural,
  readerTimeZone,
  startOfMonth,
  timeZoneLabel,
  todayIn,
} from './format';

const METHOD_LABEL: Record<string, string> = {
  scheduled: 'as scheduled',
  exchange_completed: 'exchange checked in',
  missed_exchange: 'missed exchange',
  manual_override: 'recorded by a parent',
  check_in: 'checked in',
  backfilled: 'filled in from the schedule',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  family: FamilyFile;
  meId: string | undefined;
  /** Reports the family's time zone once known, so sibling panels can label times. */
  onTimezone?: (tz: string) => void;
  /** Bump to refetch (e.g. after a schedule change is approved). */
  refreshKey?: number;
}

/**
 * Month view of who had the children each night, planned against actual.
 * A night counts for whoever has the children at 11 PM family time.
 */
export function CustodyTracker({ family, meId, onTimezone, refreshKey = 0 }: Props) {
  const names = parentNames(family, meId);
  const [month, setMonth] = useState(() => startOfMonth(parseDay(todayIn())));
  const [childId, setChildId] = useState('');
  const [state, setState] = useState<{ key: string; data?: CustodyDaysResponse; error?: string } | null>(null);

  const start = dayKey(month);
  const end = dayKey(addMonths(month, 1));
  const key = `${family.id}|${start}|${childId}|${refreshKey}`;

  useEffect(() => {
    let alive = true;
    getCustodyDays(family.id, start, end, childId || undefined)
      .then((data) => {
        if (!alive) return;
        setState({ key, data });
        onTimezone?.(data.timezone);
      })
      .catch((err) => {
        if (alive) setState({ key, error: errorMessage(err, "We couldn't load custody days. Try again in a moment.") });
      });
    return () => {
      alive = false;
    };
    // onTimezone is a callback from the parent; refetch only when the query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Children for the per-child picker; the schedule page only holds the family summary.
  const [kids, setKids] = useState<{ id: string; items: FamilyFileChild[] } | null>(null);
  useEffect(() => {
    let alive = true;
    familyFilesAPI
      .getChildren(family.id)
      .then((r) => alive && setKids({ id: family.id, items: r.items }))
      .catch(() => alive && setKids({ id: family.id, items: [] }));
    return () => {
      alive = false;
    };
  }, [family.id]);
  const children = kids?.id === family.id ? kids.items : [];

  const loading = state?.key !== key;
  const data = loading ? undefined : state?.data;
  const error = loading ? undefined : state?.error;
  const today = todayIn(data?.timezone);

  const byDay = useMemo(() => new Map((data?.days ?? []).map((d) => [d.day, d])), [data]);

  // Leading blanks so the 1st lands on its weekday, then every day of the month.
  const cells: (Date | null)[] = [];
  for (let i = 0; i < month.getUTCDay(); i++) cells.push(null);
  for (let d = month; d < addMonths(month, 1); d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  const tz = data?.timezone;
  const showTz = tz && tz !== readerTimeZone();

  const otherId = names.otherId;
  const mine = meId ? data?.actual_overnights_to_date[meId] ?? 0 : 0;
  const theirs = otherId ? data?.actual_overnights_to_date[otherId] ?? 0 : 0;
  const plannedMine = meId ? data?.planned_overnights[meId] ?? 0 : 0;
  const plannedTheirs = otherId ? data?.planned_overnights[otherId] ?? 0 : 0;

  return (
    <section aria-labelledby="custody-tracker-title" className="bg-card rounded-2xl border-2 border-border p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 id="custody-tracker-title" className="text-lg font-semibold text-foreground">
            Parenting time
          </h2>
          <p className="text-sm text-muted-foreground">
            Who had the children each night, compared with the schedule.
            {showTz && ` Days follow ${timeZoneLabel(tz)}.`}
          </p>
        </div>
        {children.length > 1 && (
          <label className="text-sm text-muted-foreground flex items-center gap-2">
            Child
            <select
              value={childId}
              onChange={(e) => setChildId(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground"
            >
              <option value="">All children</option>
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.preferred_name || c.first_name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-muted"
          aria-label="Previous month"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="font-medium text-foreground" aria-live="polite">
          {formatMonthYear(month)}
        </p>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-muted"
          aria-label="Next month"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {error ? (
        <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          {error}
        </div>
      ) : (
        <>
          <table className="w-full table-fixed border-separate border-spacing-1" aria-busy={loading}>
            <caption className="sr-only">Custody for {formatMonthYear(month)}</caption>
            <thead>
              <tr>
                {WEEKDAYS.map((w) => (
                  <th key={w} scope="col" className="text-xs font-medium text-muted-foreground pb-1">
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, wi) => (
                <tr key={wi}>
                  {week.map((d, di) =>
                    d ? (
                      <DayCell key={di} date={d} day={byDay.get(dayKey(d))} today={today} meId={meId} names={names} loading={loading} />
                    ) : (
                      <td key={di} />
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-cg-sage" aria-hidden /> You
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-cg-slate" aria-hidden /> {names.Name(otherId)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm ring-2 ring-cg-amber" aria-hidden /> Didn&apos;t match the schedule
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm border border-dashed border-muted-foreground" aria-hidden /> Planned (not yet)
            </span>
          </div>

          {data && (
            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="Your nights so far" value={`${mine}`} hint={`${percent(mine, mine + theirs)}% of nights so far`} />
              <Stat
                label={`${names.Name(otherId)}'s nights so far`}
                value={`${theirs}`}
                hint={`${percent(theirs, mine + theirs)}% of nights so far`}
              />
              <Stat
                label="Planned this month"
                value={`${plannedMine} / ${plannedTheirs}`}
                hint={`You / ${names.name(otherId)}`}
              />
              <Stat
                label="Needs attention"
                value={`${data.missed_days + data.disputed_days}`}
                hint={`${plural(data.missed_days, 'missed exchange', 'missed exchanges')}, ${plural(data.disputed_days, 'disputed day', 'disputed days')}`}
              />
            </dl>
          )}
        </>
      )}
    </section>
  );
}

function DayCell({
  date,
  day,
  today,
  meId,
  names,
  loading,
}: {
  date: Date;
  day: CustodyDay | undefined;
  today: string;
  meId: string | undefined;
  names: ReturnType<typeof parentNames>;
  loading: boolean;
}) {
  const key = dayKey(date);
  const future = key > today;
  const who = future ? day?.planned_parent_id : day?.actual_parent_id ?? day?.planned_parent_id;
  const mismatch = !future && !!day?.actual_parent_id && !!day.planned_parent_id && day.actual_parent_id !== day.planned_parent_id;
  const attention = !future && (mismatch || day?.disputed || day?.method === 'missed_exchange');

  const color = !who ? 'bg-muted' : who === meId ? 'bg-cg-sage' : 'bg-cg-slate';
  const tone = future ? `${color} opacity-30` : color;

  let label = formatLongDay(date);
  if (loading || !day) {
    label += ': no data';
  } else if (future) {
    label += `: planned with ${names.name(day.planned_parent_id)}`;
  } else {
    label += `: with ${names.name(who)}`;
    if (mismatch) label += `, planned with ${names.name(day.planned_parent_id)}`;
    const how = METHOD_LABEL[day.method];
    if (how) label += `, ${how}`;
    if (day.disputed) label += ', disputed';
  }
  if (key === today) label += ' (today)';

  return (
    <td className="p-0 align-top">
      <div
        role="img"
        aria-label={label}
        title={label}
        className={`relative h-12 sm:h-14 rounded-lg border ${future ? 'border-dashed border-border' : 'border-transparent'} ${
          attention ? 'ring-2 ring-cg-amber' : ''
        } ${key === today ? 'outline outline-2 outline-offset-1 outline-foreground/40' : ''}`}
      >
        <span className="absolute top-1 left-1.5 text-xs font-medium text-foreground">{date.getUTCDate()}</span>
        {!loading && day && <span className={`absolute inset-x-1 bottom-1 h-2 sm:h-2.5 rounded-sm ${tone}`} aria-hidden />}
      </div>
    </td>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl bg-muted/50 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold text-foreground">{value}</dd>
      <dd className="text-xs text-muted-foreground">{hint}</dd>
    </div>
  );
}
