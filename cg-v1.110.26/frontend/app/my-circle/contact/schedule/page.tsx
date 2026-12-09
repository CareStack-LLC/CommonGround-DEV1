'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Calendar, Clock, Shield, MessageSquare, Video, Phone, Film, Loader2, Check, X } from 'lucide-react';
import { hasSession, participantFetch } from '@/lib/participant-session';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

interface ChildSchedule {
  child_id: string;
  child_name: string;
  can_chat: boolean;
  can_video_call: boolean;
  can_voice_call: boolean;
  can_theater: boolean;
  allowed_days_readable: string[];
  allowed_start_time: string | null;
  allowed_end_time: string | null;
  always_available: boolean;
}

export default function CircleContactSchedulePage() {
  const router = useRouter();
  const [children, setChildren] = useState<ChildSchedule[]>([]);
  // The family's timezone: the hours below are on the children's clock.
  const [timezone, setTimezone] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'empty'>('loading');

  useEffect(() => {
    if (!hasSession('circle')) {
      router.push('/my-circle/contact');
      return;
    }
    (async () => {
      try {
        // The contact's HttpOnly session cookie authenticates this.
        const res = await participantFetch(`${API_BASE}/api/v1/my-circle/circle-users/schedule`);
        if (!res.ok) throw new Error(`Schedule request failed (${res.status})`);
        const data = await res.json();
        const list: ChildSchedule[] = data.children || [];
        setChildren(list);
        setTimezone(typeof data.timezone === 'string' ? data.timezone : null);
        setStatus(list.length === 0 ? 'empty' : 'ready');
      } catch (err: unknown) {
        console.error('Circle schedule load failed:', err);
        setStatus('error');
      }
    })();
  }, [router]);

  return (
    <main className="min-h-screen bg-background pb-20">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <Link
          href="/my-circle/contact/dashboard"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to dashboard
        </Link>

        <div className="flex items-center gap-3 mb-6">
          <Calendar className="w-7 h-7 text-cg-slate shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              When can I call?
            </h1>
            <p className="text-sm text-muted-foreground font-medium">
              The times parents have set for each child. Only parents can change them.
            </p>
          </div>
        </div>

        {status === 'loading' && (
          <div role="status" className="flex items-center gap-2 text-muted-foreground font-medium p-8 justify-center">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            Loading call times…
          </div>
        )}

        {status === 'error' && (
          <div role="alert" className="p-5 bg-cg-error-subtle border border-cg-error/30 rounded-2xl">
            <p className="text-sm font-semibold text-cg-error-deep">We couldn&apos;t load the call times.</p>
            <p className="text-sm text-cg-error-deep mt-1">
              Refresh the page to try again. If this keeps happening, email support@commonground.family.
            </p>
          </div>
        )}

        {status === 'empty' && (
          <div className="p-8 bg-card border border-border rounded-2xl text-center">
            <Shield className="w-10 h-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
            <p className="font-bold text-foreground">No children in your Circle yet.</p>
            <p className="text-sm text-muted-foreground mt-1">
              When a parent adds you to a child&apos;s Circle, the child appears here with the times you can call.
            </p>
          </div>
        )}

        {status === 'ready' && (
          <div className="space-y-4">
            {children.map((c) => (
              <section
                key={c.child_id}
                aria-labelledby={`child-${c.child_id}`}
                className="bg-card rounded-2xl border border-border overflow-hidden"
              >
                <div className="bg-cg-sage-subtle px-5 py-4 border-b border-border">
                  <h2 id={`child-${c.child_id}`} className="text-lg font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                    {c.child_name}
                  </h2>
                </div>

                <div className="p-5 space-y-4">
                  {/* What you can do */}
                  <div>
                    <h3 className="text-sm font-bold text-muted-foreground mb-2">
                      What you can do
                    </h3>
                    <ul className="flex flex-wrap gap-2">
                      <Capability label="Chat" icon={<MessageSquare className="w-4 h-4" aria-hidden="true" />} enabled={c.can_chat} />
                      <Capability label="Video call" icon={<Video className="w-4 h-4" aria-hidden="true" />} enabled={c.can_video_call} />
                      <Capability label="Voice call" icon={<Phone className="w-4 h-4" aria-hidden="true" />} enabled={c.can_voice_call} />
                      <Capability label="Watch together" icon={<Film className="w-4 h-4" aria-hidden="true" />} enabled={c.can_theater} />
                    </ul>
                  </div>

                  {/* Schedule */}
                  <div>
                    <h3 className="text-sm font-bold text-muted-foreground mb-2">
                      Allowed times
                    </h3>
                    {c.always_available ? (
                      <p className="text-sm font-semibold text-cg-sage flex items-center gap-1.5">
                        <Clock className="w-4 h-4" aria-hidden="true" />
                        Any day, any time
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {c.allowed_days_readable.length === 0 ? (
                            <span className="text-sm text-muted-foreground">Not available on any day</span>
                          ) : (
                            c.allowed_days_readable.map((d) => (
                              <span
                                key={d}
                                className="text-sm font-bold px-2.5 py-1 bg-cg-sage-subtle text-cg-slate-dark rounded-full"
                              >
                                {d}
                              </span>
                            ))
                          )}
                        </div>
                        {(c.allowed_start_time || c.allowed_end_time) && (
                          <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                            {c.allowed_start_time || '—'} to {c.allowed_end_time || '—'}
                            {timezone && (
                              <span className="font-normal text-muted-foreground">
                                {' '}({timezone.replace(/_/g, ' ')} time)
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            ))}

            <p className="text-sm text-muted-foreground text-center pt-2">
              If these times don&apos;t work, ask the parents. They set them and can change them.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

function Capability({ label, icon, enabled }: { label: string; icon: React.ReactNode; enabled: boolean }) {
  return (
    <li
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm font-bold border ${
        enabled
          ? 'bg-cg-sage-subtle text-cg-sage-deep border-cg-sage-tint'
          : 'bg-background text-muted-foreground border-border line-through'
      }`}
    >
      {icon}
      {label}
      {enabled ? (
        <Check className="w-4 h-4" aria-hidden="true" />
      ) : (
        <X className="w-4 h-4" aria-hidden="true" />
      )}
      <span className="sr-only">{enabled ? '(allowed)' : '(not allowed)'}</span>
    </li>
  );
}
