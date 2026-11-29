"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Calendar as CalendarIcon,
  Plus,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Video,
  Briefcase,
  Scale,
  FileText,
  Users,
  MoreHorizontal,
  AlertTriangle,
  Eye,
  RefreshCw,
  Bell,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { badgeVariants } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProfessionalAuth } from "../layout";
import { EventForm } from "@/components/professional/event-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type EventFormSubmitData = Parameters<React.ComponentProps<typeof EventForm>["onSubmit"]>[0];

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Helper for date input
const toInputDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Helper function for API calls
async function professionalFetch<T>(
  endpoint: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_BASE}/api/v1${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: "Request failed" }));
    throw new Error(error.detail || "Request failed");
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

// Types
interface ProfessionalEvent {
  id: string;
  professional_id: string;
  firm_id?: string;
  title: string;
  description?: string;
  event_type: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  timezone?: string;
  location?: string;
  virtual_meeting_url?: string;
  family_file_id?: string;
  family_file_title?: string;
  attendee_ids?: string[];
  attendee_emails?: string[];
  parent_visibility: string;
  is_recurring: boolean;
  recurrence_rule?: string;
  parent_event_id?: string;
  reminder_minutes?: number;
  notes?: string;
  color?: string;
  is_cancelled: boolean;
  cancelled_at?: string;
  cancellation_reason?: string;
}

interface EventConflict {
  event_id: string;
  title: string;
  event_type: string;
  start_time: string;
  end_time: string;
  overlap_minutes: number;
}

interface CalendarSummary {
  total_events: number;
  active_events: number;
  cancelled_events: number;
  events_by_type: Record<string, number>;
  period_start: string;
  period_end: string;
}

// Event type configuration (token colours only; all are AA as text on a light tint)
const EVENT_TYPE_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  court_hearing: { label: "Court date", color: "var(--cg-slate-dark)", icon: <Scale className="h-4 w-4" aria-hidden="true" /> },
  filing_deadline: { label: "Filing deadline", color: "var(--cg-amber)", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
  meeting: { label: "Client meeting", color: "var(--cg-slate)", icon: <Users className="h-4 w-4" aria-hidden="true" /> },
  custody_exchange: { label: "Handoff", color: "var(--cg-sage)", icon: <CalendarIcon className="h-4 w-4" aria-hidden="true" /> },
  intake_session: { label: "Intake session", color: "var(--cg-sage)", icon: <Briefcase className="h-4 w-4" aria-hidden="true" /> },
  video_call: { label: "Video call", color: "var(--cg-sage)", icon: <Video className="h-4 w-4" aria-hidden="true" /> },
  document_deadline: { label: "Document deadline", color: "var(--cg-amber)", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
  consultation: { label: "Consultation", color: "var(--cg-slate)", icon: <Briefcase className="h-4 w-4" aria-hidden="true" /> },
  deposition: { label: "Deposition", color: "var(--foreground)", icon: <Scale className="h-4 w-4" aria-hidden="true" /> },
  mediation: { label: "Mediation", color: "var(--cg-slate)", icon: <Users className="h-4 w-4" aria-hidden="true" /> },
  other: { label: "Other", color: "var(--muted-foreground)", icon: <CalendarIcon className="h-4 w-4" aria-hidden="true" /> },
};

// Light tint of an event colour. color-mix works for both hex and var() colours
// (the previous `${color}15` hex-alpha suffix produced invalid CSS for var() colours).
const tint = (color: string, percent = 9) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

async function loadMonthEvents(token: string, year: number, month: number) {
  const startDate = new Date(year, month, 1).toISOString();
  const endDate = new Date(year, month + 1, 0, 23, 59, 59).toISOString();
  const [eventsResponse, summaryResponse] = await Promise.all([
    professionalFetch<{ events: ProfessionalEvent[]; total: number }>(
      `/professional/events?start_date=${startDate}&end_date=${endDate}&limit=500`,
      token
    ),
    professionalFetch<CalendarSummary>(
      `/professional/events/summary?start_date=${startDate}&end_date=${endDate}`,
      token
    ),
  ]);
  return { events: eventsResponse.events || [], summary: summaryResponse };
}

// Calendar helpers
const getMonthDays = (year: number, month: number) => {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = firstDay.getDay();
  const daysInMonth = lastDay.getDate();

  const days: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) days.push(null);
  for (let i = 1; i <= daysInMonth; i++) days.push(i);
  return days;
};

const formatTime = (dateStr: string) => {
  return new Date(dateStr).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

const formatDate = (dateStr: string) => {
  return new Date(dateStr).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
};

const isSameDay = (date1: Date, date2: Date) => {
  return (
    date1.getFullYear() === date2.getFullYear() &&
    date1.getMonth() === date2.getMonth() &&
    date1.getDate() === date2.getDate()
  );
};

const getWeekDates = (date: Date): Date[] => {
  const start = new Date(date);
  start.setDate(start.getDate() - start.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
};

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 7am to 8pm

export default function ProfessionalCalendarPage() {
  const { token } = useProfessionalAuth();
  const [events, setEvents] = useState<ProfessionalEvent[]>([]);
  const [summary, setSummary] = useState<CalendarSummary | null>(null);
  const [cases, setCases] = useState<{ id: string; title: string }[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<ProfessionalEvent | null>(null);
  const [showEventForm, setShowEventForm] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ProfessionalEvent | null>(null);
  const [view, setView] = useState<"month" | "week" | "day">("month");

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = currentDate.toLocaleString("default", { month: "long" });

  // Loading is derived: true until the current month (and reload) has been fetched.
  const loadKey = `${year}-${month}-${reloadTick}`;
  const loading = loadedKey !== loadKey;

  // Re-fetch events for the current month (shows the loading state again)
  const fetchEvents = () => setReloadTick((t) => t + 1);

  // Fetch cases for the event form
  useEffect(() => {
    if (!token) return;
    const fetchCases = async () => {
      try {
        const response = await professionalFetch<Array<{ family_file_id: string; family_file_title: string }>>(
          "/professional/cases",
          token
        );
        setCases(
          response.map((c) => ({
            id: c.family_file_id,
            title: c.family_file_title || "Untitled case",
          }))
        );
      } catch (error) {
        console.error("[Calendar] Failed to fetch cases:", error);
      }
    };
    fetchCases();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    loadMonthEvents(token, year, month)
      .then(({ events: monthEvents, summary: monthSummary }) => {
        if (!alive) return;
        setEvents(monthEvents);
        setSummary(monthSummary);
      })
      .catch((error) => console.error("[Calendar] Failed to fetch events:", error))
      .finally(() => {
        if (alive) setLoadedKey(loadKey);
      });
    return () => {
      alive = false;
    };
  }, [token, year, month, loadKey]);

  // Get events for a specific day
  const getEventsForDay = (day: number | null) => {
    if (!day) return [];
    const targetDate = new Date(year, month, day);
    return events.filter((event) => {
      const eventStart = new Date(event.start_time);
      return isSameDay(eventStart, targetDate);
    });
  };

  const getEventsForDate = (date: Date) => {
    return events.filter((event) => isSameDay(new Date(event.start_time), date));
  };

  // Navigation
  const prevPeriod = () => {
    if (view === "month") setCurrentDate(new Date(year, month - 1, 1));
    else if (view === "week") setCurrentDate(new Date(currentDate.getTime() - 7 * 86400000));
    else setCurrentDate(new Date(currentDate.getTime() - 86400000));
  };
  const nextPeriod = () => {
    if (view === "month") setCurrentDate(new Date(year, month + 1, 1));
    else if (view === "week") setCurrentDate(new Date(currentDate.getTime() + 7 * 86400000));
    else setCurrentDate(new Date(currentDate.getTime() + 86400000));
  };
  const goToToday = () => setCurrentDate(new Date());

  const weekDates = getWeekDates(currentDate);

  // Handle event actions
  const handleCancelEvent = async (eventId: string) => {
    if (!token) return;
    try {
      await professionalFetch(`/professional/events/${eventId}/cancel`, token, { method: "POST" });
      fetchEvents();
      setSelectedEvent(null);
    } catch (error) {
      console.error("[Calendar] Failed to cancel event:", error);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!token) return;
    try {
      await professionalFetch(`/professional/events/${eventId}`, token, { method: "DELETE" });
      fetchEvents();
      setSelectedEvent(null);
    } catch (error) {
      console.error("[Calendar] Failed to delete event:", error);
    }
  };

  // Create new event
  const handleCreateEvent = async (data: EventFormSubmitData) => {
    if (!token) return;
    // Convert local datetime strings to ISO format
    const payload = {
      ...data,
      start_time: new Date(data.start_time).toISOString(),
      end_time: new Date(data.end_time).toISOString(),
      family_file_id: data.family_file_id || null,
    };

    await professionalFetch("/professional/events", token, {
      method: "POST",
      body: JSON.stringify(payload),
    });

    setShowEventForm(false);
    fetchEvents();
  };

  // Update existing event
  const handleUpdateEvent = async (data: EventFormSubmitData) => {
    if (!token || !editingEvent) return;
    const payload = {
      ...data,
      start_time: new Date(data.start_time).toISOString(),
      end_time: new Date(data.end_time).toISOString(),
      family_file_id: data.family_file_id || null,
    };

    try {
      await professionalFetch(`/professional/events/${editingEvent.id}`, token, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setEditingEvent(null);
      setSelectedEvent(null);
      fetchEvents();
    } catch (error) {
      console.error("[Calendar] Failed to update event:", error);
    }
  };

  // Check for conflicts
  const handleCheckConflicts = async (startTime: string, endTime: string): Promise<EventConflict[]> => {
    if (!token) return [];
    try {
      const params = new URLSearchParams({ start_time: startTime, end_time: endTime });
      const response = await professionalFetch<{ has_conflicts: boolean; conflicts: EventConflict[] }>(
        `/professional/events/conflicts?${params}`,
        token
      );
      return response.conflicts || [];
    } catch (error) {
      console.error("[Calendar] Failed to check conflicts:", error);
      return [];
    }
  };

  const days = getMonthDays(year, month);
  const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date();

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2">
        <div>
          <h1 className="text-3xl font-serif text-foreground tracking-tight">
            Calendar
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Hearings, meetings and deadlines for your cases.
          </p>
        </div>
        <Button onClick={() => setShowEventForm(true)} className="font-semibold px-5 rounded-xl">
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          Add event
        </Button>
      </div>

      {/* Calendar Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="border border-border bg-card rounded-2xl">
            <CardContent className="pt-4">
              <div className="text-2xl font-bold text-foreground">{summary.active_events}</div>
              <div className="text-sm text-muted-foreground font-semibold mt-1">Events this month</div>
            </CardContent>
          </Card>
          <Card className="border border-border bg-card rounded-2xl">
            <CardContent className="pt-4">
              <div className="text-2xl font-bold text-foreground">
                {summary.events_by_type?.court_hearing || 0}
              </div>
              <div className="text-sm text-muted-foreground font-semibold mt-1">Court dates</div>
            </CardContent>
          </Card>
          <Card className="border border-border bg-card rounded-2xl">
            <CardContent className="pt-4">
              <div className="text-2xl font-bold text-foreground">
                {summary.events_by_type?.meeting || 0}
              </div>
              <div className="text-sm text-muted-foreground font-semibold mt-1">Client meetings</div>
            </CardContent>
          </Card>
          <Card className="border border-border bg-card rounded-2xl">
            <CardContent className="pt-4">
              <div className="text-2xl font-bold text-foreground">
                {summary.events_by_type?.document_deadline || 0}
              </div>
              <div className="text-sm text-muted-foreground font-semibold mt-1">Document deadlines</div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Calendar Navigation */}
      <Card className="border border-border bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <Button variant="outline" size="icon" aria-label={`Previous ${view}`} onClick={prevPeriod} className="border-border hover:bg-background rounded-lg">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <h2 className="text-lg font-semibold text-foreground min-w-[160px] text-center" aria-live="polite">
                {view === "day"
                  ? currentDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
                  : view === "week"
                    ? `${weekDates[0].toLocaleDateString("en-US", { month: "long", day: "numeric" })} – ${weekDates[6].toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
                    : `${monthName} ${year}`}
              </h2>
              <Button variant="outline" size="icon" aria-label={`Next ${view}`} onClick={nextPeriod} className="border-border hover:bg-background rounded-lg">
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Label htmlFor="calendar-jump-date" className="text-sm text-muted-foreground">
                Go to date
              </Label>
              <Input
                id="calendar-jump-date"
                type="date"
                value={toInputDate(currentDate)}
                onChange={(e) => {
                  if (e.target.value) {
                    const [y, m, d] = e.target.value.split("-").map(Number);
                    setCurrentDate(new Date(y, m - 1, d));
                  }
                }}
                className="w-auto border-border rounded-lg"
              />
              <Button variant="outline" onClick={goToToday} className="border-border hover:bg-background rounded-lg">
                Go to today
              </Button>
            </div>
            <div className="flex bg-muted rounded-lg p-0.5 gap-0.5" role="group" aria-label="Calendar view">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setView("month")}
                aria-pressed={view === "month"}
                className={`h-11 ${view === "month" ? "bg-card text-foreground rounded-md" : "text-muted-foreground hover:text-foreground rounded-md"}`}
              >
                Month
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setView("week")}
                aria-pressed={view === "week"}
                className={`h-11 ${view === "week" ? "bg-card text-foreground rounded-md" : "text-muted-foreground hover:text-foreground rounded-md"}`}
              >
                Week
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setView("day")}
                aria-pressed={view === "day"}
                className={`h-11 ${view === "day" ? "bg-card text-foreground rounded-md" : "text-muted-foreground hover:text-foreground rounded-md"}`}
              >
                Day
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center h-96" role="status">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
              <span className="sr-only">Loading your calendar…</span>
            </div>
          ) : view === "month" ? (
            /* ── Month View ── */
            <div className="grid grid-cols-7 gap-px bg-border rounded-xl overflow-hidden">
              {weekDays.map((day) => (
                <div key={day} className="bg-background p-2 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {day}
                </div>
              ))}
              {days.map((day, index) => {
                const dayEvents = getEventsForDay(day);
                const isToday = day !== null && isSameDay(new Date(year, month, day), today);
                const isSelected = day !== null && selectedDate && isSameDay(new Date(year, month, day), selectedDate);
                return (
                  <div
                    key={index}
                    className={`relative min-h-[100px] p-1.5 transition-colors ${!day ? "bg-background" : "bg-card hover:bg-background"} ${isSelected ? "ring-2 ring-cg-sage ring-inset" : ""}`}
                  >
                    {day && (
                      <>
                        {/* Whole-cell target that selects the day; event chips sit above it */}
                        <button
                          type="button"
                          className="absolute inset-0 w-full h-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cg-sage"
                          onClick={() => setSelectedDate(new Date(year, month, day))}
                          aria-pressed={!!isSelected}
                          aria-label={`Select ${new Date(year, month, day).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length !== 1 ? "s" : ""}` : ""}`}
                        />
                        <div className={`relative pointer-events-none text-sm font-semibold w-7 h-7 flex items-center justify-center rounded-full ${isToday ? "bg-cg-sage text-white" : "text-foreground"}`} aria-hidden="true">
                          {day}
                        </div>
                        <div className="relative pointer-events-none space-y-1 mt-1">
                          {dayEvents.slice(0, 3).map((event) => {
                            const config = EVENT_TYPE_CONFIG[event.event_type] || EVENT_TYPE_CONFIG.other;
                            return (
                              <button type="button" key={event.id} className="pointer-events-auto block w-full text-left text-xs p-1 rounded-md truncate hover:opacity-80" style={{ backgroundColor: tint(event.color || config.color), color: event.color || config.color }}
                                onClick={() => setSelectedEvent(event)}>
                                {event.all_day ? "All day" : formatTime(event.start_time)} {event.title}
                              </button>
                            );
                          })}
                          {dayEvents.length > 3 && <div className="relative pointer-events-none text-xs text-muted-foreground pl-1">{dayEvents.length - 3} more</div>}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : view === "week" ? (
            /* ── Week View ── */
            <div className="grid grid-cols-8 gap-px bg-border rounded-xl overflow-hidden">
              {/* Time gutter header */}
              <div className="bg-background p-2" />
              {weekDates.map((d, i) => {
                const isToday = isSameDay(d, today);
                return (
                  <div key={i} className="bg-background p-2 text-center">
                    <div className="text-xs font-semibold text-muted-foreground uppercase">{weekDays[i]}</div>
                    <div className={`text-lg font-bold mt-0.5 ${isToday ? "text-cg-sage" : "text-foreground"}`}>{d.getDate()}</div>
                  </div>
                );
              })}
              {/* Time rows */}
              {HOURS.map((hour) => (
                <React.Fragment key={hour}>
                  <div className="bg-card p-2 text-right text-xs text-muted-foreground font-medium border-r border-border">
                    {hour > 12 ? `${hour - 12}p` : hour === 12 ? "12p" : `${hour}a`}
                  </div>
                  {weekDates.map((d, i) => {
                    const dayEvents = getEventsForDate(d).filter((e) => {
                      if (e.all_day) return hour === 7;
                      const h = new Date(e.start_time).getHours();
                      return h === hour;
                    });
                    return (
                      <div key={i} className="relative bg-card min-h-[48px] p-0.5 border-b border-border hover:bg-background">
                        {/* Whole-cell target that opens the day view; event chips sit above it */}
                        <button
                          type="button"
                          className="absolute inset-0 w-full h-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cg-sage"
                          onClick={() => { setSelectedDate(d); setCurrentDate(d); setView("day"); }}
                          aria-label={`Open ${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })} in day view`}
                        />
                        {dayEvents.map((event) => {
                          const config = EVENT_TYPE_CONFIG[event.event_type] || EVENT_TYPE_CONFIG.other;
                          return (
                            <button type="button" key={event.id} className="relative block w-full text-left text-xs p-1.5 rounded-md mb-0.5 truncate" style={{ backgroundColor: tint(event.color || config.color), color: event.color || config.color }}
                              onClick={() => setSelectedEvent(event)}>
                              {event.all_day ? "All day" : formatTime(event.start_time)} {event.title}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          ) : (
            /* ── Day View ── */
            <div className="space-y-0">
              {HOURS.map((hour) => {
                const hourEvents = getEventsForDate(currentDate).filter((e) => {
                  if (e.all_day) return hour === 7;
                  const h = new Date(e.start_time).getHours();
                  return h === hour;
                });
                return (
                  <div key={hour} className="flex border-b border-border min-h-[56px]">
                    <div className="w-20 shrink-0 p-2 text-right text-xs text-muted-foreground font-medium border-r border-border">
                      {hour > 12 ? `${hour - 12}:00 PM` : hour === 12 ? "12:00 PM" : `${hour}:00 AM`}
                    </div>
                    <div className="flex-1 p-1 hover:bg-background/30 transition-colors">
                      {hourEvents.map((event) => {
                        const config = EVENT_TYPE_CONFIG[event.event_type] || EVENT_TYPE_CONFIG.other;
                        return (
                          <button type="button" key={event.id} className="block w-full text-left p-2 rounded-lg mb-1 hover:opacity-90 transition-opacity" style={{ backgroundColor: tint(event.color || config.color), borderLeft: `3px solid ${event.color || config.color}` }}
                            onClick={() => setSelectedEvent(event)}>
                            <span className="block text-sm font-semibold" style={{ color: event.color || config.color }}>{event.title}</span>
                            <span className="block text-sm text-muted-foreground mt-0.5">
                              {event.all_day ? "All day" : `${formatTime(event.start_time)} – ${formatTime(event.end_time)}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Upcoming Events Sidebar */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Upcoming events</CardTitle>
        </CardHeader>
        <CardContent>
          {events
            .filter((e) => new Date(e.start_time) >= today && !e.is_cancelled)
            .slice(0, 5)
            .map((event) => {
              const config = EVENT_TYPE_CONFIG[event.event_type] || EVENT_TYPE_CONFIG.other;
              return (
                <button
                  type="button"
                  key={event.id}
                  className="flex w-full text-left items-start gap-3 p-3 rounded-lg hover:bg-muted/50"
                  onClick={() => setSelectedEvent(event)}
                >
                  <span
                    className="w-1 h-12 rounded-full shrink-0"
                    style={{ backgroundColor: event.color || config.color }}
                    aria-hidden="true"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium truncate">{event.title}</span>
                    <span className="text-sm text-muted-foreground flex items-center gap-2">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatDate(event.start_time)} at {formatTime(event.start_time)}
                    </span>
                    {event.location && (
                      <span className="text-sm text-muted-foreground flex items-center gap-2">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {event.location}
                      </span>
                    )}
                    {event.family_file_title && (
                      <span className={badgeVariants({ variant: "secondary", className: "mt-1 text-xs" })}>
                        {event.family_file_title}
                      </span>
                    )}
                  </span>
                  <span
                    className={badgeVariants()}
                    style={{ backgroundColor: tint(event.color || config.color, 12), color: event.color || config.color }}
                  >
                    {config.label}
                  </span>
                </button>
              );
            })}
          {events.filter((e) => new Date(e.start_time) >= today && !e.is_cancelled).length === 0 && (
            <div className="text-center text-muted-foreground py-8 space-y-3">
              <p>No upcoming events this month. Hearings, meetings and deadlines you add will appear here.</p>
              <Button variant="outline" onClick={() => setShowEventForm(true)}>
                <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                Add event
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Event Detail Dialog */}
      <Dialog open={!!selectedEvent} onOpenChange={() => setSelectedEvent(null)}>
        <DialogContent className="max-w-lg border border-border rounded-2xl p-0 overflow-hidden">
          {selectedEvent && (() => {
            const config = EVENT_TYPE_CONFIG[selectedEvent.event_type] || EVENT_TYPE_CONFIG.other;
            return (
              <>
                {/* Color bar + header */}
                <div className="px-6 pt-5 pb-4" style={{ borderTop: `4px solid ${selectedEvent.color || config.color}` }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="shrink-0 mt-1" style={{ color: selectedEvent.color || config.color }}>{config.icon}</div>
                      <div className="min-w-0">
                        <DialogHeader className="p-0 space-y-0">
                          <DialogTitle className="text-lg font-semibold text-foreground leading-tight">
                            {selectedEvent.title}
                          </DialogTitle>
                          <DialogDescription className="sr-only">
                            {config.label} on {formatDate(selectedEvent.start_time)}
                          </DialogDescription>
                        </DialogHeader>
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full mt-1.5 inline-block" style={{ backgroundColor: tint(selectedEvent.color || config.color), color: selectedEvent.color || config.color }}>
                          {config.label}
                        </span>
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="rounded-lg shrink-0 mr-8" aria-label="Event actions">
                          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => { setEditingEvent(selectedEvent); setSelectedEvent(null); }}>Edit event</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleCancelEvent(selectedEvent.id)}>Cancel event</DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteEvent(selectedEvent.id)}>Delete event</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Content */}
                <div className="px-6 pb-6 space-y-4">
                  {selectedEvent.is_cancelled && (
                    <div className="flex items-center gap-2 text-cg-amber-deep bg-cg-amber-subtle p-3 rounded-xl border border-cg-amber-tint text-sm font-medium">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      This event was cancelled.
                      {selectedEvent.cancellation_reason && (
                        <span className="font-normal ml-1">Reason: {selectedEvent.cancellation_reason}</span>
                      )}
                    </div>
                  )}

                  {/* Date & Time card */}
                  <div className="bg-background rounded-xl p-4 space-y-3 border border-border">
                    <div className="flex items-center gap-3">
                      <CalendarIcon className="h-4 w-4 text-cg-sage shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {new Date(selectedEvent.start_time).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                        </p>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          {selectedEvent.all_day
                            ? "All day"
                            : `${formatTime(selectedEvent.start_time)} – ${formatTime(selectedEvent.end_time)}`}
                        </p>
                      </div>
                    </div>

                    {selectedEvent.location && (
                      <div className="flex items-center gap-3">
                        <MapPin className="h-4 w-4 text-cg-sage shrink-0" aria-hidden="true" />
                        <p className="text-sm text-foreground">{selectedEvent.location}</p>
                      </div>
                    )}

                    {selectedEvent.virtual_meeting_url && (
                      <div className="flex items-center gap-3">
                        <Video className="h-4 w-4 text-cg-sage shrink-0" aria-hidden="true" />
                        <a href={selectedEvent.virtual_meeting_url} target="_blank" rel="noopener noreferrer"
                          className="text-sm text-cg-sage font-medium hover:underline">
                          Join video call<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </div>
                    )}

                    {selectedEvent.is_recurring && (
                      <div className="flex items-center gap-3">
                        <RefreshCw className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                        <p className="text-sm text-muted-foreground">Recurring event</p>
                      </div>
                    )}

                    {selectedEvent.reminder_minutes != null && selectedEvent.reminder_minutes > 0 && (
                      <div className="flex items-center gap-3">
                        <Bell className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                        <p className="text-sm text-muted-foreground">Reminder {selectedEvent.reminder_minutes} minutes before</p>
                      </div>
                    )}
                  </div>

                  {/* Linked Case */}
                  {selectedEvent.family_file_title && (
                    <Link href={`/professional/cases/${selectedEvent.family_file_id}`} className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-cg-sage/30 hover:bg-background transition-colors group">
                      <Briefcase className="h-4 w-4 text-cg-sage shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-muted-foreground">Linked case</p>
                        <p className="text-sm font-medium text-foreground truncate group-hover:text-cg-sage transition-colors">{selectedEvent.family_file_title}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-cg-sage transition-colors" aria-hidden="true" />
                    </Link>
                  )}

                  {/* Description */}
                  {selectedEvent.description && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Description</p>
                      <p className="text-sm text-foreground leading-relaxed">{selectedEvent.description}</p>
                    </div>
                  )}

                  {/* Notes */}
                  {selectedEvent.notes && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Notes</p>
                      <p className="text-sm text-foreground leading-relaxed bg-background rounded-lg p-3 border border-border">{selectedEvent.notes}</p>
                    </div>
                  )}

                  {/* Attendees */}
                  {selectedEvent.attendee_emails && selectedEvent.attendee_emails.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Attendees</p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedEvent.attendee_emails.map((email, i) => (
                          <span key={i} className="text-sm px-2.5 py-1 rounded-full bg-background text-foreground border border-border font-medium">
                            {email}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Footer actions */}
                  <div className="flex items-center justify-between pt-2 border-t border-border">
                    <div className="flex items-center gap-2">
                      {selectedEvent.parent_visibility === "visible" && (
                        <span className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                          <Eye className="h-3 w-3" aria-hidden="true" /> Visible to parents
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="rounded-lg border-border text-sm" onClick={() => { setEditingEvent(selectedEvent); setSelectedEvent(null); }}>
                        Edit event
                      </Button>
                      <Button variant="outline" className="rounded-lg border-border text-sm" onClick={() => setSelectedEvent(null)}>
                        Close
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Event Form Dialog */}
      <Dialog open={showEventForm} onOpenChange={setShowEventForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add event</DialogTitle>
            <DialogDescription>Add a hearing, meeting or deadline to your calendar.</DialogDescription>
          </DialogHeader>
          <EventForm
            onSubmit={handleCreateEvent}
            onCancel={() => setShowEventForm(false)}
            cases={cases}
            onCheckConflicts={handleCheckConflicts}
            initialData={
              selectedDate
                ? {
                  start_time: `${toInputDate(selectedDate)}T09:00`,
                  end_time: `${toInputDate(selectedDate)}T10:00`,
                }
                : undefined
            }
          />
        </DialogContent>
      </Dialog>

      {/* Edit Event Dialog */}
      <Dialog open={!!editingEvent} onOpenChange={(open) => { if (!open) setEditingEvent(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit event</DialogTitle>
            <DialogDescription>Change the details of this calendar event.</DialogDescription>
          </DialogHeader>
          {editingEvent && (
            <EventForm
              onSubmit={handleUpdateEvent}
              onCancel={() => setEditingEvent(null)}
              cases={cases}
              onCheckConflicts={handleCheckConflicts}
              initialData={{
                title: editingEvent.title,
                description: editingEvent.description || "",
                event_type: editingEvent.event_type,
                start_time: editingEvent.start_time.slice(0, 16),
                end_time: editingEvent.end_time.slice(0, 16),
                all_day: editingEvent.all_day,
                location: editingEvent.location || "",
                virtual_meeting_url: editingEvent.virtual_meeting_url || "",
                family_file_id: editingEvent.family_file_id || "",
                parent_visibility: editingEvent.parent_visibility,
                reminder_minutes: editingEvent.reminder_minutes,
                notes: editingEvent.notes || "",
                color: editingEvent.color || "",
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
