'use client';

/**
 * KidSpace Calendar — shows the child a chronological list of upcoming
 * events, grouped by day. Sources:
 *
 *   - Parent-created events that tag this child in ``child_ids``
 *   - Events the child created themselves via KidSpace
 *
 * Backend: ``GET /events/child/upcoming`` (child_events/upcoming in
 * ``backend/app/api/v1/endpoints/events.py``). The endpoint already filters
 * to scheduled + upcoming and limits rows, so the client render is kept
 * deliberately simple — no pagination, no filters, no settings. This mirrors
 * the KidSpace design language: big type, gentle colors, no jargon.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  MapPin,
  Sparkles,
  PartyPopper,
  GraduationCap,
  Stethoscope,
  Trophy,
  Users as UsersIcon,
} from 'lucide-react';

import { childEventsAPI, type ChildEvent } from '@/lib/api';
import { hasSession } from '@/lib/participant-session';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

/** Map backend ``event_type`` to a kid-friendly icon + label + flat fill (white icon is AA on each). */
function iconFor(eventType: string): {
  Icon: React.ComponentType<{ className?: string }>;
  label: string;
  accent: string;
} {
  const t = (eventType || 'custom').toLowerCase();
  if (t.includes('birthday') || t.includes('party')) {
    return { Icon: PartyPopper, label: 'Celebration', accent: 'bg-kid-warm' };
  }
  if (t.includes('school') || t.includes('class')) {
    return { Icon: GraduationCap, label: 'School', accent: 'bg-kid-info' };
  }
  if (t.includes('medical') || t.includes('doctor') || t.includes('appointment')) {
    return { Icon: Stethoscope, label: 'Appointment', accent: 'bg-kid-go' };
  }
  if (t.includes('sport') || t.includes('game') || t.includes('practice')) {
    return { Icon: Trophy, label: 'Sports', accent: 'bg-kid-warm' };
  }
  if (t.includes('exchange') || t.includes('pickup') || t.includes('dropoff')) {
    return { Icon: UsersIcon, label: 'With a grown-up', accent: 'bg-kid-info' };
  }
  return { Icon: CalendarDays, label: 'Event', accent: 'bg-kid-go' };
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDayKey(iso: string): string {
  // YYYY-MM-DD in the viewer's local tz — so events group by the calendar
  // day the child would see them on, not a UTC day.
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayHeader(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);

  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

export default function KidSpaceCalendarPage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [events, setEvents] = useState<ChildEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const signedIn = hasSession('child');
    const userStr = localStorage.getItem('child_user');
    if (!signedIn || !userStr) {
      router.push('/my-circle/child');
      return;
    }
    try {
      setUserData(JSON.parse(userStr) as ChildUserData);
    } catch {
      router.push('/my-circle/child');
    }
  }, [router]);

  const loadEvents = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const data = await childEventsAPI.getUpcoming(50);
      setEvents(data);
    } catch (err: unknown) {
      setError((err as { message?: string } | null)?.message || "Couldn't load your calendar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!userData) return;
    loadEvents();
  }, [userData, loadEvents]);

  // Group events by local calendar day — keeps the list readable on a phone.
  const grouped = events.reduce<Record<string, ChildEvent[]>>((acc, ev) => {
    const key = formatDayKey(ev.start_time);
    if (!acc[key]) acc[key] = [];
    acc[key].push(ev);
    return acc;
  }, {});
  const dayKeys = Object.keys(grouped).sort();

  if (!userData) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-kid-line border-t-kid-go rounded-full animate-spin" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-kid-cream text-kid-ink">
      <header className="flex items-center gap-3 px-4 py-3 bg-kid-cream border-b border-kid-line sticky top-0 z-20">
        <button
          onClick={() => router.push('/my-circle/child/dashboard')}
          className="kid-target rounded-kid !p-0 flex items-center justify-center bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
          aria-label="Back to dashboard"
        >
          <ArrowLeft className="h-7 w-7" aria-hidden="true" />
        </button>
        <div className="flex-1">
          <h1
            className="!text-2xl font-bold text-kid-ink flex items-center gap-2"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            <CalendarDays className="h-7 w-7 text-kid-info" aria-hidden="true" />
            My Calendar
          </h1>
          <p className="text-base text-kid-muted">
            What&apos;s coming up, {userData.childName}
          </p>
        </div>
      </header>

      <main className="p-4 space-y-6 pb-24">
        {loading && (
          <div className="flex items-center justify-center py-16">
            <div className="w-10 h-10 border-4 border-kid-line border-t-kid-go rounded-full animate-spin" aria-label="Loading" />
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="bg-kid-card border border-kid-line rounded-kid p-5">
            <p className="text-lg text-kid-ink">
              We couldn&apos;t open your calendar just now.
            </p>
            <button
              onClick={loadEvents}
              className="kid-target rounded-kid mt-3 bg-kid-go hover:bg-kid-go-hover text-white text-lg font-bold"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && events.length === 0 && (
          <div className="bg-kid-wash border border-kid-line rounded-kid p-8 text-center">
            <Sparkles className="h-10 w-10 text-kid-warm mx-auto mb-3" aria-hidden="true" />
            <p className="text-xl font-bold text-kid-ink mb-1">
              Nothing coming up
            </p>
            <p className="text-base text-kid-muted">
              When a grown-up adds something to your calendar, it shows up
              right here.
            </p>
          </div>
        )}

        {!loading && !error && dayKeys.map((day) => (
          <section key={day} className="space-y-3">
            <h2
              className="!text-xl font-bold text-kid-ink px-2"
              style={{ fontFamily: 'var(--portal-font-heading)' }}
            >
              {formatDayHeader(grouped[day][0].start_time)}
            </h2>

            <div className="space-y-3">
              {grouped[day].map((ev) => {
                const { Icon, label, accent } = iconFor(ev.event_type);
                return (
                  <article
                    key={ev.id}
                    className="bg-kid-card border border-kid-line rounded-kid p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-14 h-14 rounded-2xl ${accent} flex items-center justify-center flex-shrink-0`}
                      >
                        <Icon className="h-7 w-7 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-base font-semibold text-kid-muted">
                          {label}
                        </p>
                        <h3 className="!text-xl font-bold text-kid-ink leading-snug">
                          {ev.title}
                        </h3>
                        {ev.description && (
                          <p className="text-base text-kid-ink mt-1">
                            {ev.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 mt-2 text-base font-semibold text-kid-muted">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-5 w-5" aria-hidden="true" />
                            {formatTime(ev.start_time)}
                          </span>
                          {ev.created_by_child && (
                            <span className="inline-flex items-center gap-1 text-kid-go">
                              <Sparkles className="h-5 w-5" aria-hidden="true" />
                              You added this
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
