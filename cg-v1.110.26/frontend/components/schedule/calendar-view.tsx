'use client';

import { useState, useEffect, useRef, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Briefcase,
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Gavel,
  GraduationCap,
  HelpCircle,
  Plus,
  Stethoscope,
  Trophy,
  User,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import {
  calendarAPI,
  CalendarDataV2,
  EventV2,
  BusyPeriod,
  ExchangeInstanceForCalendar,
  CourtEventForCalendar,
  EventCategory,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import CourtEventDetails from './court-event-details';
import { useAuth } from '@/lib/auth-context';
import { formatInUserTimezone } from '@/lib/timezone';

type ViewMode = 'month' | 'week';

interface CalendarViewProps {
  caseId: string;
  agreementId?: string; // Filter events by SharedCare Agreement
  onCreateEvent?: (date: Date) => void;
  onEventClick?: (event: EventV2) => void;
  onExchangeClick?: (exchange: ExchangeInstanceForCalendar) => void;
}

// Hours to display in week view (6 AM to 10 PM)
const WEEK_VIEW_START_HOUR = 6;
const WEEK_VIEW_END_HOUR = 22;
const HOUR_HEIGHT = 48; // px per hour slot

const WEEKDAYS = [
  { short: 'Sun', long: 'Sunday' },
  { short: 'Mon', long: 'Monday' },
  { short: 'Tue', long: 'Tuesday' },
  { short: 'Wed', long: 'Wednesday' },
  { short: 'Thu', long: 'Thursday' },
  { short: 'Fri', long: 'Friday' },
  { short: 'Sat', long: 'Saturday' },
];

// Hatched pattern for the other parent's busy time, so it reads without colour.
const BUSY_PATTERN: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(135deg, var(--cg-slate-subtle) 0 6px, var(--card) 6px 10px)',
};

// Kids' activities: shown with an icon and a category word, not colour alone.
const KID_CATEGORIES: Partial<Record<EventCategory, { icon: LucideIcon; label: string }>> = {
  school: { icon: GraduationCap, label: 'School' },
  sports: { icon: Trophy, label: 'Sports' },
  medical: { icon: Stethoscope, label: 'Medical' },
};

// --- Pure date helpers ---

function getWeekRange(date: Date) {
  const start = new Date(date);
  start.setDate(start.getDate() - start.getDay()); // Sunday
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6); // Saturday
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function generateWeekDays(date: Date): Date[] {
  const { start } = getWeekRange(date);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
}

/** Month grid as weeks of 7 cells; null for padding cells outside the month. */
function generateMonthWeeks(date: Date): (Date | null)[][] {
  const year = date.getFullYear();
  const month = date.getMonth();
  const startingDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (Date | null)[] = [];
  for (let i = 0; i < startingDayOfWeek; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

function isSameDate(a: Date, b: Date): boolean {
  return a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
}

function isToday(date: Date): boolean {
  return isSameDate(date, new Date());
}

function isSameMonth(a: Date, b: Date): boolean {
  return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function formatLongDate(date: Date): string {
  return date.toLocaleDateString('default', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('default', { weekday: 'long', month: 'long', day: 'numeric' });
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return '12 PM';
  return `${hour - 12} PM`;
}

function formatTimeString(timeString: string): string {
  // Handle time strings like "09:00:00" or "14:30:00"
  const [hours, minutes] = timeString.split(':');
  const hour = parseInt(hours, 10);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minutes} ${ampm}`;
}

function countLabel(count: number): string {
  if (count === 0) return 'no events';
  return `${count} event${count === 1 ? '' : 's'}`;
}

function isProfessionalEvent(event: EventV2): boolean {
  return !!event.is_professional_event || !!event.professional_id;
}

/** Who/what an event is, in words — used for screen readers and tooltips. */
function describeEvent(event: EventV2): string {
  const kid = KID_CATEGORIES[event.event_category];
  const owner = isProfessionalEvent(event)
    ? 'Professional event'
    : event.is_owner
      ? 'Your event'
      : "The other parent's event";
  return kid ? `${owner}, ${kid.label.toLowerCase()}` : owner;
}

function renderEventIcon(event: EventV2, className: string) {
  const kid = KID_CATEGORIES[event.event_category];
  const Icon = kid?.icon ?? (isProfessionalEvent(event) ? Briefcase : event.is_owner ? User : Users);
  return <Icon className={className} aria-hidden="true" />;
}

function rsvpWord(status?: string): string {
  if (status === 'going' || status === 'attending') return 'going';
  if (status === 'not_going' || status === 'not_attending') return 'not going';
  if (status === 'maybe') return 'maybe';
  return '';
}

/**
 * Legend for the shared calendar. Each entry shows the same shape, pattern and
 * icon used on the calendar, so nothing depends on colour alone.
 */
export function CalendarLegend() {
  const chip = 'inline-flex items-center gap-1 rounded px-1.5 min-h-6 text-xs font-medium';
  return (
    <div className="bg-card px-4 py-3 rounded-2xl border border-border">
      <h2 className="sr-only">Calendar key</h2>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-foreground">
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-cg-sage text-white`} aria-hidden="true">
            <User className="h-3 w-3" />
            Event
          </span>
          Your events
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-card border border-cg-slate text-cg-slate-dark`} aria-hidden="true">
            <Users className="h-3 w-3" />
            Event
          </span>
          The other parent&apos;s events
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-card border border-border text-foreground`} aria-hidden="true">
            <GraduationCap className="h-3 w-3" />
            <Trophy className="h-3 w-3" />
            <Stethoscope className="h-3 w-3" />
          </span>
          Kids&apos; events
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-cg-amber text-white`} aria-hidden="true">
            <ArrowLeftRight className="h-3 w-3" />
            Handoff
          </span>
          Handoffs
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-cg-slate-dark text-white`} aria-hidden="true">
            <Gavel className="h-3 w-3" />
            Court
          </span>
          Court events
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} bg-cg-slate text-white`} aria-hidden="true">
            <Briefcase className="h-3 w-3" />
            Event
          </span>
          Professional events
        </li>
        <li className="flex items-center gap-2">
          <span className={`${chip} text-cg-slate-dark border border-cg-slate-subtle`} style={BUSY_PATTERN} aria-hidden="true">
            Busy
          </span>
          The other parent is busy
        </li>
      </ul>
    </div>
  );
}

export default function CalendarView({
  caseId,
  onCreateEvent,
  onEventClick,
  onExchangeClick,
}: CalendarViewProps) {
  const { timezone } = useAuth();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [calendarData, setCalendarData] = useState<CalendarDataV2 | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedCourtEvent, setSelectedCourtEvent] = useState<CourtEventForCalendar | null>(null);
  const [focusedDate, setFocusedDate] = useState<Date | null>(null);
  const weekScrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const moveFocusRef = useRef(false);

  // Timezone-aware time formatter
  const formatEventTime = (dateString: string): string => {
    return formatInUserTimezone(dateString, timezone, 'h:mm a');
  };

  useEffect(() => {
    let alive = true;

    const load = async () => {
      setIsLoading(true);
      setError(null);

      let firstDay: Date;
      let lastDay: Date;

      // Local-day boundaries (the grid is drawn in local days). UTC midnights
      // cut off evening items on the last day for anyone west of UTC.
      if (viewMode === 'month') {
        const year = currentDate.getFullYear();
        const month = currentDate.getMonth();
        firstDay = new Date(year, month, 1, 0, 0, 0);
        lastDay = new Date(year, month + 1, 0, 23, 59, 59);
      } else {
        const { start, end } = getWeekRange(currentDate);
        firstDay = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0);
        lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
      }

      try {
        const data = await calendarAPI.getData(
          caseId,
          firstDay.toISOString(),
          lastDay.toISOString(),
          true // Include busy periods
        );
        if (alive) setCalendarData(data);
      } catch (err: unknown) {
        console.error('Error loading calendar:', err);
        if (alive) setError("We couldn't load your calendar. Check your connection and try again.");
      } finally {
        if (alive) setIsLoading(false);
      }
    };

    load();
    return () => {
      alive = false;
    };
  }, [caseId, currentDate, viewMode, reloadToken]);

  // Auto-scroll week view to 7 AM on mount
  useEffect(() => {
    if (viewMode === 'week' && weekScrollRef.current) {
      weekScrollRef.current.scrollTop = (7 - WEEK_VIEW_START_HOUR) * HOUR_HEIGHT;
    }
  }, [viewMode, calendarData]);

  // The day cell that owns the grid's single tab stop.
  const activeDate =
    focusedDate && isSameMonth(focusedDate, currentDate)
      ? focusedDate
      : isSameMonth(new Date(), currentDate)
        ? new Date()
        : new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
  const activeKey = dateKey(activeDate);

  // After arrow-key navigation, move DOM focus to the newly active cell.
  useEffect(() => {
    if (!moveFocusRef.current) return;
    moveFocusRef.current = false;
    const cell = gridRef.current?.querySelector<HTMLElement>(`[data-date="${activeKey}"]`);
    cell?.focus();
  }, [activeKey, viewMode]);

  // --- Navigation ---

  const goToPrevious = () => {
    if (viewMode === 'month') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1));
    } else {
      const prev = new Date(currentDate);
      prev.setDate(prev.getDate() - 7);
      setCurrentDate(prev);
    }
  };

  const goToNext = () => {
    if (viewMode === 'month') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1));
    } else {
      const next = new Date(currentDate);
      next.setDate(next.getDate() + 7);
      setCurrentDate(next);
    }
  };

  const goToToday = () => {
    setCurrentDate(new Date());
    setFocusedDate(new Date());
  };

  const focusDate = (target: Date) => {
    moveFocusRef.current = true;
    setFocusedDate(target);
    if (!isSameMonth(target, currentDate)) {
      setCurrentDate(new Date(target.getFullYear(), target.getMonth(), 1));
    }
  };

  const handleGridKeyDown = (e: KeyboardEvent<HTMLDivElement>, date: Date) => {
    const target = new Date(date);
    switch (e.key) {
      case 'ArrowLeft':
        target.setDate(target.getDate() - 1);
        break;
      case 'ArrowRight':
        target.setDate(target.getDate() + 1);
        break;
      case 'ArrowUp':
        target.setDate(target.getDate() - 7);
        break;
      case 'ArrowDown':
        target.setDate(target.getDate() + 7);
        break;
      case 'Home':
        target.setDate(target.getDate() - target.getDay());
        break;
      case 'End':
        target.setDate(target.getDate() + (6 - target.getDay()));
        break;
      case 'PageUp':
        target.setMonth(target.getMonth() - 1);
        break;
      case 'PageDown':
        target.setMonth(target.getMonth() + 1);
        break;
      default:
        return;
    }
    e.preventDefault();
    focusDate(target);
  };

  // --- Data lookups ---

  const getEventsForDate = (date: Date): EventV2[] =>
    calendarData?.events.filter((event) => isSameDate(new Date(event.start_time), date)) ?? [];

  const getBusyPeriodsForDate = (date: Date): BusyPeriod[] =>
    calendarData?.busy_periods.filter((period) => isSameDate(new Date(period.start_time), date)) ?? [];

  const getExchangesForDate = (date: Date): ExchangeInstanceForCalendar[] =>
    calendarData?.exchanges?.filter((exchange) => isSameDate(new Date(exchange.scheduled_time), date)) ?? [];

  const getCourtEventsForDate = (date: Date): CourtEventForCalendar[] =>
    calendarData?.court_events?.filter((event) => isSameDate(new Date(event.event_date), date)) ?? [];

  // --- Event appearance (shared between month and week views) ---
  // Yours: solid fill. The other parent's: outlined. Professional: slate fill + briefcase.

  const getEventStyle = (event: EventV2): { className: string; style?: React.CSSProperties } => {
    if (isProfessionalEvent(event)) {
      return { className: 'bg-cg-slate text-white' };
    }
    if (event.is_owner) {
      const collection = calendarData?.my_collections.find((c) => c.id === event.collection_id);
      return collection?.color
        ? { className: 'text-white', style: { backgroundColor: collection.color } }
        : { className: 'bg-cg-sage text-white' };
    }
    return { className: 'bg-card border border-cg-slate text-cg-slate-dark' };
  };

  // --- Header text ---

  const getHeaderText = (): string => {
    if (viewMode === 'month') {
      return currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });
    }
    const weekDays = generateWeekDays(currentDate);
    const start = weekDays[0];
    const end = weekDays[6];
    const startMonth = start.toLocaleString('default', { month: 'short' });
    const endMonth = end.toLocaleString('default', { month: 'short' });
    if (start.getMonth() === end.getMonth()) {
      return `${startMonth} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`;
    }
    return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
  };

  // --- Compute hour position for week view events ---

  const getEventTopAndHeight = (startTime: string, endTime?: string) => {
    const start = new Date(startTime);
    const startHour = start.getHours() + start.getMinutes() / 60;
    const clampedStart = Math.max(startHour, WEEK_VIEW_START_HOUR);
    const top = (clampedStart - WEEK_VIEW_START_HOUR) * HOUR_HEIGHT;

    let height = HOUR_HEIGHT; // default 1 hour
    if (endTime) {
      const end = new Date(endTime);
      const endHour = end.getHours() + end.getMinutes() / 60;
      const clampedEnd = Math.min(endHour, WEEK_VIEW_END_HOUR);
      height = Math.max((clampedEnd - clampedStart) * HOUR_HEIGHT, 24); // min 24px target
    }

    return { top, height };
  };

  if (isLoading && !calendarData) {
    return (
      <div className="flex items-center justify-center p-8" role="status">
        <p className="text-muted-foreground">Loading your calendar…</p>
      </div>
    );
  }

  const summaryPeriod = viewMode === 'month' ? 'month' : 'week';
  const periodLabel = viewMode === 'month' ? 'month' : 'week';
  const monthWeeks = generateMonthWeeks(currentDate);
  const weekDays = generateWeekDays(currentDate);
  const chipBase = 'w-full min-h-6 rounded px-1.5 sm:px-2 py-0.5 text-xs sm:text-sm text-left truncate flex items-center gap-1 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-1';

  return (
    <div className="space-y-4">
      {/* Calendar Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h2 id="calendar-heading" aria-live="polite" className="text-xl sm:text-2xl font-semibold text-foreground">
          {getHeaderText()}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle */}
          <div className="flex items-center rounded-lg border border-border overflow-hidden" role="group" aria-label="Calendar view">
            {([
              { mode: 'month' as const, label: 'Month', icon: Calendar },
              { mode: 'week' as const, label: 'Week', icon: CalendarDays },
            ]).map(({ mode, label, icon: Icon }) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                aria-pressed={viewMode === mode}
                className={`flex items-center gap-1.5 px-3 min-h-11 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cg-sage ${
                  viewMode === mode ? 'bg-cg-sage text-white' : 'bg-card text-foreground hover:bg-muted'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <Button type="button" onClick={goToToday} variant="outline">
            Today
          </Button>
          <Button type="button" aria-label={`Previous ${periodLabel}`} onClick={goToPrevious} variant="outline" size="icon">
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button type="button" aria-label={`Next ${periodLabel}`} onClick={goToNext} variant="outline" size="icon">
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-cg-error-subtle border border-cg-error/30 text-cg-error px-4 py-3 rounded-lg">
          <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1 text-sm font-medium">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setReloadToken((t) => t + 1)}>
            Try again
          </Button>
        </div>
      )}

      {/* Collections key */}
      {calendarData && calendarData.my_collections.length > 0 && (
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-sm bg-card p-3 rounded-lg border border-border">
          <span className="font-medium text-foreground">Your collections:</span>
          {calendarData.my_collections.map((collection) => (
            <span key={collection.id} className="flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: collection.color }}
                aria-hidden="true"
              />
              <span className="text-muted-foreground">{collection.name}</span>
            </span>
          ))}
        </div>
      )}

      {/* ==================== MONTH VIEW ==================== */}
      {viewMode === 'month' && (
        <Card className="overflow-x-auto bg-card border-border">
          <div
            ref={gridRef}
            role="grid"
            aria-labelledby="calendar-heading"
            aria-describedby="calendar-grid-help"
            className="min-w-[320px] sm:min-w-[600px]"
          >
            <p id="calendar-grid-help" className="sr-only">
              Use the arrow keys to move between days. Page Up and Page Down change the month. Press Tab to reach a day&apos;s events and its add button.
            </p>
            {/* Weekday Headers */}
            <div role="row" className="grid grid-cols-7 bg-cg-sage text-white border-b border-cg-sage-dark">
              {WEEKDAYS.map((day) => (
                <div key={day.short} role="columnheader" aria-label={day.long} className="p-2 sm:p-3 text-center text-sm font-semibold">
                  <span className="hidden sm:inline" aria-hidden="true">{day.short}</span>
                  <span className="sm:hidden" aria-hidden="true">{day.short.charAt(0)}</span>
                </div>
              ))}
            </div>

            {/* Calendar Days */}
            {monthWeeks.map((week, weekIdx) => (
              <div key={weekIdx} role="row" className="grid grid-cols-7">
                {week.map((date, dayIdx) => {
                  if (!date) {
                    return (
                      <div
                        key={`empty-${weekIdx}-${dayIdx}`}
                        role="gridcell"
                        aria-hidden="true"
                        className="border-r border-b border-border bg-muted/40 min-h-[88px] sm:min-h-[110px]"
                      />
                    );
                  }

                  const events = getEventsForDate(date);
                  const exchanges = getExchangesForDate(date);
                  const courtEvents = getCourtEventsForDate(date);
                  const busyPeriods = getBusyPeriodsForDate(date);
                  const isTodayDate = isToday(date);
                  const key = dateKey(date);
                  const isActive = key === activeKey;
                  const innerTab = isActive ? 0 : -1;
                  const total = events.length + exchanges.length + courtEvents.length + busyPeriods.length;
                  const shown =
                    Math.min(events.length, 2) +
                    Math.min(exchanges.length, 2) +
                    Math.min(courtEvents.length, 2) +
                    Math.min(busyPeriods.length, 1);
                  const hidden = total - shown;

                  return (
                    <div
                      key={key}
                      role="gridcell"
                      data-date={key}
                      tabIndex={innerTab}
                      aria-label={`${formatLongDate(date)}${isTodayDate ? ', today' : ''}, ${countLabel(total)}`}
                      aria-current={isTodayDate ? 'date' : undefined}
                      onKeyDown={(e) => handleGridKeyDown(e, date)}
                      onFocus={(e) => {
                        if (e.target === e.currentTarget && !isActive) setFocusedDate(date);
                      }}
                      className={`border-r border-b border-border p-1 sm:p-2 min-h-[88px] sm:min-h-[110px] min-w-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cg-sage ${
                        isTodayDate ? 'bg-cg-sage-subtle' : 'bg-card hover:bg-muted/50'
                      }`}
                    >
                      {/* Day Number + add */}
                      <div className="flex items-center justify-between mb-1">
                        <span
                          aria-hidden="true"
                          className={`text-sm font-medium flex items-center justify-center w-6 h-6 ${
                            isTodayDate ? 'bg-cg-sage text-white rounded-full' : 'text-foreground'
                          }`}
                        >
                          {date.getDate()}
                        </span>
                        <button
                          type="button"
                          tabIndex={innerTab}
                          onClick={() => onCreateEvent?.(date)}
                          className="flex items-center justify-center w-6 h-6 rounded text-muted-foreground hover:text-cg-sage hover:bg-cg-sage-subtle focus-visible:text-cg-sage focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                          aria-label={`Add event on ${formatShortDate(date)}`}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {/* Events */}
                      <div className="space-y-1">
                        {events.slice(0, 2).map((event) => {
                          const { className, style } = getEventStyle(event);
                          const rsvp = rsvpWord(event.my_attendance?.rsvp_status);
                          const description = `${describeEvent(event)}: ${event.title}, ${formatEventTime(event.start_time)}${rsvp ? `, you're ${rsvp}` : ''}`;

                          return (
                            <button
                              key={event.id}
                              type="button"
                              tabIndex={innerTab}
                              onClick={() => onEventClick?.(event)}
                              className={`${chipBase} ${className}`}
                              style={style}
                              title={description}
                              aria-label={description}
                            >
                              {renderEventIcon(event, 'h-3 w-3 flex-shrink-0')}
                              {rsvp === 'going' && <Check className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                              {rsvp === 'not going' && <XCircle className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                              {rsvp === 'maybe' && <HelpCircle className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                              <span className="truncate">
                                <span className="hidden sm:inline">{formatEventTime(event.start_time)} </span>
                                {event.title}
                              </span>
                            </button>
                          );
                        })}

                        {/* Handoffs */}
                        {exchanges.slice(0, 2).map((exchange) => {
                          const description = `Handoff: ${exchange.title}, ${formatEventTime(exchange.scheduled_time)}, ${exchange.location || 'no location set'}. Open to check in`;
                          return (
                            <button
                              key={exchange.id}
                              type="button"
                              tabIndex={innerTab}
                              onClick={() => onExchangeClick?.(exchange)}
                              className={`${chipBase} bg-cg-amber text-white`}
                              title={description}
                              aria-label={description}
                            >
                              <ArrowLeftRight className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                <span className="hidden sm:inline">{formatEventTime(exchange.scheduled_time)} </span>
                                {exchange.title}
                              </span>
                            </button>
                          );
                        })}

                        {/* Court Events */}
                        {courtEvents.slice(0, 2).map((courtEvent) => {
                          const rsvp = rsvpWord(courtEvent.my_rsvp_status);
                          const RsvpIcon = rsvp === 'going' ? Check : rsvp === 'not going' ? XCircle : rsvp === 'maybe' ? HelpCircle : null;
                          const description = `Court event: ${courtEvent.title}${courtEvent.is_mandatory ? ', required' : ''}${courtEvent.start_time ? `, ${formatTimeString(courtEvent.start_time)}` : ''}${rsvp ? `, you're ${rsvp}` : ''}. Open to respond`;

                          return (
                            <button
                              key={courtEvent.id}
                              type="button"
                              tabIndex={innerTab}
                              onClick={() => setSelectedCourtEvent(courtEvent)}
                              className={`${chipBase} bg-cg-slate-dark text-white`}
                              title={description}
                              aria-label={description}
                            >
                              <Gavel className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                              {courtEvent.is_mandatory && <AlertCircle className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                              {RsvpIcon && <RsvpIcon className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                              <span className="truncate">
                                <span className="hidden sm:inline">{courtEvent.start_time ? formatTimeString(courtEvent.start_time) : ''} </span>
                                {courtEvent.title}
                              </span>
                            </button>
                          );
                        })}

                        {/* Busy Periods */}
                        {busyPeriods.slice(0, 1).map((period, i) => (
                          <div
                            key={i}
                            className="min-h-6 px-1.5 sm:px-2 py-0.5 rounded text-xs sm:text-sm text-cg-slate-dark border border-cg-slate-subtle truncate flex items-center"
                            style={BUSY_PATTERN}
                            title={`The other parent is busy: ${period.label}`}
                          >
                            <span className="sr-only">The other parent is busy: </span>
                            <span className="truncate">{period.label}</span>
                          </div>
                        ))}

                        {hidden > 0 && (
                          <p className="text-xs text-muted-foreground px-1">+{hidden} more</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ==================== WEEK VIEW ==================== */}
      {viewMode === 'week' && (
        <Card className="overflow-hidden bg-card border-border">
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              {/* Day Headers */}
              <div className="grid border-b border-cg-sage-dark" style={{ gridTemplateColumns: '56px repeat(7, 1fr)' }}>
                <div className="bg-cg-sage p-2" />
                {weekDays.map((date) => {
                  const isTodayDate = isToday(date);
                  const dayName = date.toLocaleString('default', { weekday: 'short' });
                  return (
                    <div
                      key={date.toISOString()}
                      className={`text-white p-2 text-center border-l border-cg-sage-dark ${
                        isTodayDate ? 'bg-cg-sage-dark' : 'bg-cg-sage'
                      }`}
                    >
                      <div className="text-sm font-semibold">{dayName}</div>
                      <div
                        className={`text-base sm:text-lg font-semibold mt-0.5 ${
                          isTodayDate ? 'bg-white text-cg-sage rounded-full w-8 h-8 flex items-center justify-center mx-auto' : ''
                        }`}
                      >
                        {date.getDate()}
                        {isTodayDate && <span className="sr-only"> (today)</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() => onCreateEvent?.(date)}
                        className="mt-1 inline-flex items-center justify-center w-7 h-7 rounded hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        aria-label={`Add event on ${formatShortDate(date)}`}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* All-day row */}
              {weekDays.some((date) => getExchangesForDate(date).length > 0 || getBusyPeriodsForDate(date).length > 0) && (
                <div className="grid border-b border-border bg-card" style={{ gridTemplateColumns: '56px repeat(7, 1fr)' }}>
                  <div className="p-1 text-xs text-muted-foreground text-right pr-2 pt-2">All day</div>
                  {weekDays.map((date) => (
                    <div key={date.toISOString()} className="border-l border-border p-1 min-h-[32px] space-y-1">
                      {getExchangesForDate(date).map((exchange) => {
                        const description = `Handoff: ${exchange.title}, ${formatEventTime(exchange.scheduled_time)}, ${exchange.location || 'no location set'}. Open to check in`;
                        return (
                          <button
                            key={exchange.id}
                            type="button"
                            onClick={() => onExchangeClick?.(exchange)}
                            className={`${chipBase} bg-cg-amber text-white`}
                            title={description}
                            aria-label={description}
                          >
                            <ArrowLeftRight className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                            <span className="truncate">{exchange.title}</span>
                          </button>
                        );
                      })}
                      {getBusyPeriodsForDate(date).map((period, i) => (
                        <div
                          key={i}
                          className="min-h-6 px-1.5 py-0.5 rounded text-xs text-cg-slate-dark border border-cg-slate-subtle truncate flex items-center"
                          style={BUSY_PATTERN}
                          title={`The other parent is busy: ${period.label}`}
                        >
                          <span className="sr-only">The other parent is busy: </span>
                          <span className="truncate">{period.label}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Hourly Grid */}
              <div ref={weekScrollRef} className="overflow-y-auto" style={{ maxHeight: '500px' }}>
                <div className="grid relative" style={{ gridTemplateColumns: '56px repeat(7, 1fr)' }}>
                  {/* Time labels + slots */}
                  {Array.from({ length: WEEK_VIEW_END_HOUR - WEEK_VIEW_START_HOUR }, (_, i) => {
                    const hour = WEEK_VIEW_START_HOUR + i;
                    const label = formatHourLabel(hour);
                    return (
                      <div key={`time-${hour}`} className="contents">
                        <div
                          className="text-xs text-muted-foreground text-right pr-2 border-b border-border relative"
                          style={{ height: `${HOUR_HEIGHT}px`, gridColumn: '1', gridRow: i + 1 }}
                        >
                          <span className="relative -top-2">{label}</span>
                        </div>
                        {/* Mouse shortcut for adding at a time. Keyboard users use the add button in each day header. */}
                        {weekDays.map((day, dayIdx) => (
                          <button
                            key={`slot-${hour}-${dayIdx}`}
                            type="button"
                            tabIndex={-1}
                            aria-hidden="true"
                            className="border-l border-b border-border hover:bg-cg-sage-subtle/50 transition-colors cursor-pointer"
                            style={{ height: `${HOUR_HEIGHT}px`, gridColumn: dayIdx + 2, gridRow: i + 1 }}
                            onClick={() => {
                              const clickDate = new Date(day);
                              clickDate.setHours(hour, 0, 0, 0);
                              onCreateEvent?.(clickDate);
                            }}
                          />
                        ))}
                      </div>
                    );
                  })}

                  {/* Positioned Events */}
                  {weekDays.map((date, dayIdx) => {
                    const events = getEventsForDate(date);
                    const courtEvents = getCourtEventsForDate(date);

                    return (
                      <div
                        key={`events-col-${dayIdx}`}
                        className="relative pointer-events-none"
                        style={{
                          gridColumn: dayIdx + 2,
                          gridRow: `1 / ${WEEK_VIEW_END_HOUR - WEEK_VIEW_START_HOUR + 1}`,
                        }}
                      >
                        {events.map((event) => {
                          const { top, height } = getEventTopAndHeight(event.start_time, event.end_time);
                          const { className, style } = getEventStyle(event);
                          const description = `${describeEvent(event)}: ${event.title}, ${formatShortDate(new Date(event.start_time))} at ${formatEventTime(event.start_time)}`;

                          return (
                            <button
                              key={event.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEventClick?.(event);
                              }}
                              className={`absolute left-0.5 right-0.5 sm:left-1 sm:right-1 rounded px-1 sm:px-1.5 py-0.5 text-xs overflow-hidden hover:opacity-90 transition-opacity pointer-events-auto text-left cursor-pointer z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage ${className}`}
                              style={{ ...style, top: `${top}px`, height: `${height}px`, minHeight: '24px' }}
                              title={description}
                              aria-label={description}
                            >
                              <span className="font-medium truncate leading-tight flex items-center gap-1">
                                {renderEventIcon(event, 'h-3 w-3 flex-shrink-0')}
                                <span className="truncate">{event.title}</span>
                              </span>
                              {height >= 40 && (
                                <span className="block text-xs truncate leading-tight">{formatEventTime(event.start_time)}</span>
                              )}
                            </button>
                          );
                        })}

                        {courtEvents.map((courtEvent) => {
                          // Court events may have a time string like "09:00:00"; default to 9 AM.
                          let top = 3 * HOUR_HEIGHT;
                          if (courtEvent.start_time) {
                            const [h, m] = courtEvent.start_time.split(':').map(Number);
                            const startHour = h + (m || 0) / 60;
                            top = Math.max(startHour - WEEK_VIEW_START_HOUR, 0) * HOUR_HEIGHT;
                          }
                          const description = `Court event: ${courtEvent.title}${courtEvent.is_mandatory ? ', required' : ''}${courtEvent.start_time ? `, ${formatTimeString(courtEvent.start_time)}` : ''}. Open to respond`;

                          return (
                            <button
                              key={courtEvent.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCourtEvent(courtEvent);
                              }}
                              className="absolute left-0.5 right-0.5 sm:left-1 sm:right-1 rounded px-1 sm:px-1.5 py-0.5 text-xs text-white bg-cg-slate-dark overflow-hidden hover:opacity-90 transition-opacity pointer-events-auto text-left cursor-pointer z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                              style={{ top: `${top}px`, height: `${HOUR_HEIGHT}px` }}
                              title={description}
                              aria-label={description}
                            >
                              <span className="font-medium truncate leading-tight flex items-center gap-1">
                                <Gavel className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                                {courtEvent.is_mandatory && <AlertCircle className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                                <span className="truncate">{courtEvent.title}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}

                  {/* Current time indicator */}
                  {(() => {
                    const now = new Date();
                    const todayIdx = weekDays.findIndex((d) => isToday(d));
                    if (todayIdx === -1) return null;

                    const currentHour = now.getHours() + now.getMinutes() / 60;
                    if (currentHour < WEEK_VIEW_START_HOUR || currentHour > WEEK_VIEW_END_HOUR) return null;

                    const top = (currentHour - WEEK_VIEW_START_HOUR) * HOUR_HEIGHT;

                    return (
                      <div
                        className="absolute pointer-events-none z-20"
                        aria-hidden="true"
                        style={{
                          gridColumn: `${todayIdx + 2}`,
                          gridRow: `1 / ${WEEK_VIEW_END_HOUR - WEEK_VIEW_START_HOUR + 1}`,
                          top: `${top}px`,
                          left: 0,
                          right: 0,
                        }}
                      >
                        <div className="flex items-center">
                          <div className="w-2 h-2 rounded-full bg-cg-sage-dark -ml-1" />
                          <div className="flex-1 h-0.5 bg-cg-sage-dark" />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Summary */}
      {calendarData && (
        <p className="text-sm text-muted-foreground text-center">
          {calendarData.events.length === 0 &&
          (calendarData.exchanges?.length || 0) === 0 &&
          (calendarData.court_events?.length || 0) === 0 &&
          calendarData.busy_periods.length === 0 ? (
            <>
              No events this {summaryPeriod}. Events, handoffs and court dates you or the other parent add will show here. Use + on any day to add one.
            </>
          ) : (
            <>
              {calendarData.events.length} event{calendarData.events.length !== 1 ? 's' : ''}
              {(calendarData.exchanges?.length || 0) > 0 && (
                <span> · {calendarData.exchanges.length} handoff{calendarData.exchanges.length !== 1 ? 's' : ''}</span>
              )}
              {(calendarData.court_events?.length || 0) > 0 && (
                <span> · {calendarData.court_events.length} court event{calendarData.court_events.length !== 1 ? 's' : ''}</span>
              )}
              {calendarData.busy_periods.length > 0 && (
                <span> · {calendarData.busy_periods.length} busy period{calendarData.busy_periods.length !== 1 ? 's' : ''}</span>
              )}
            </>
          )}
        </p>
      )}

      {/* Court Event Details Modal */}
      {selectedCourtEvent && (
        <CourtEventDetails
          event={selectedCourtEvent}
          onClose={() => setSelectedCourtEvent(null)}
          onRsvpUpdate={() => {
            setSelectedCourtEvent(null);
            setReloadToken((t) => t + 1); // Refresh calendar after RSVP
          }}
        />
      )}
    </div>
  );
}
