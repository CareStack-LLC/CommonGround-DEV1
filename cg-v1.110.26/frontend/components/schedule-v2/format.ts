/**
 * Shared wording and date helpers for the custody tracker, swaps and feed.
 *
 * Dates from the schedule engine are family-local and carry no offset
 * ("2026-12-05" or "2026-12-05T10:00:00"). We treat them as wall-clock values
 * and format them in UTC so the reader's own time zone never shifts the day.
 */
import { APIError } from '@/lib/api';
import type { FamilyFile } from '@/lib/api';

export interface ParentNames {
  /** The signed-in parent's id. */
  meId: string | undefined;
  /** Name for a parent id: "you", the other parent's first name, or "the other parent". */
  name: (parentId: string | null | undefined) => string;
  /** Same, capitalised for the start of a sentence ("You"). */
  Name: (parentId: string | null | undefined) => string;
  otherId: string | null;
}

export function parentNames(family: Pick<FamilyFile, 'parent_a_id' | 'parent_b_id' | 'parent_a_info' | 'parent_b_info'>, meId: string | undefined): ParentNames {
  const otherId = meId === family.parent_a_id ? family.parent_b_id ?? null : family.parent_a_id;
  const otherInfo = meId === family.parent_a_id ? family.parent_b_info : family.parent_a_info;
  const otherName = otherInfo?.first_name?.trim() || 'the other parent';
  const name = (id: string | null | undefined) => {
    if (!id) return 'no one scheduled';
    if (id === meId) return 'you';
    return otherName;
  };
  const Name = (id: string | null | undefined) => {
    const n = name(id);
    return n.charAt(0).toUpperCase() + n.slice(1);
  };
  return { meId, name, Name, otherId };
}

/** "2026-12-05" -> Date at UTC midnight. */
export function parseDay(day: string): Date {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Date (UTC midnight) -> "2026-12-05". */
export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
}

export function startOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export function addMonths(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' });
const LONG_DAY = fmt({ weekday: 'long', month: 'long', day: 'numeric' });
const SHORT_DAY = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
const MONTH_YEAR = fmt({ month: 'long', year: 'numeric' });
const TIME = fmt({ hour: 'numeric', minute: '2-digit' });

/** "Tuesday, March 4" -> "Tuesday March 4" (matches the spoken cell labels). */
export const formatLongDay = (d: Date) => LONG_DAY.format(d).replace(',', '');
export const formatShortDay = (d: Date) => SHORT_DAY.format(d);
export const formatMonthYear = (d: Date) => MONTH_YEAR.format(d);

/** Family-local "2026-12-05T10:00:00" -> Date with those wall-clock values in UTC. */
export function parseLocal(value: string): Date {
  const [datePart, timePart = '00:00:00'] = value.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh = 0, mm = 0] = timePart.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm));
}

/** "Sat, Dec 5, 10:00 AM" */
export function formatLocalDateTime(value: string): string {
  const d = parseLocal(value);
  return `${SHORT_DAY.format(d)}, ${TIME.format(d)}`;
}

/** Today's date in a time zone, as "YYYY-MM-DD". */
export function todayIn(timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
}

/** Readable time-zone name, e.g. "Pacific Time". Falls back to the IANA id. */
export function timeZoneLabel(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longGeneric' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName');
    return part?.value || timeZone;
  } catch {
    return timeZone;
  }
}

/** The reader's IANA zone, or undefined. */
export function readerTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** A plain-language message for a failed request: the server's own words for 4xx, else the fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof APIError && err.status >= 400 && err.status < 500) {
    const msg = err.data?.error?.message || err.message;
    if (typeof msg === 'string' && msg && !msg.startsWith('HTTP ') && !msg.includes('[object')) return msg;
  }
  return fallback;
}

export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
