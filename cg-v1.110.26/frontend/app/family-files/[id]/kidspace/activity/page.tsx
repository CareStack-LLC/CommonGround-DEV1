'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BookOpen, Film, Gamepad2, Loader2, Moon, Phone, type LucideIcon } from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { activityHistoryAPI, type ActivityItem, type SharedActivityHistory } from '@/lib/call-windows';

const ICONS: Record<ActivityItem['kind'], LucideIcon> = {
  call: Phone,
  game: Gamepad2,
  book: BookOpen,
  short: Film,
  goodnight: Moon,
};

function duration(seconds?: number | null): string | null {
  if (!seconds) return null;
  const m = Math.round(seconds / 60);
  return m < 1 ? 'under a minute' : `${m} min`;
}

function when(iso: string): string {
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/**
 * Time together: what each parent did with the children in KidSpace. Each
 * parent's list stands on its own. There are no totals and no comparison.
 */
export default function KidSpaceActivityPage() {
  const params = useParams();
  const familyFileId = params.id as string;
  const [data, setData] = useState<SharedActivityHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    activityHistoryAPI
      .get(familyFileId)
      .then(setData)
      .catch(() => setError("We couldn't load this. Check your connection and refresh the page."))
      .finally(() => setLoading(false));
  }, [familyFileId]);

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer>
          <div className="mx-auto max-w-3xl space-y-6 py-6">
            <div>
              <Link
                href={`/family-files/${familyFileId}/kidcoms`}
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> KidSpace
              </Link>
              <h1 className="mt-2 text-2xl font-bold text-foreground">Time together</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Calls, games, stories and shorts each parent shared with the children in KidSpace
                {data ? ` over the last ${data.window_days} days` : ''}. Both parents see both lists.
                What the children do on their own, or with other people in their circle, isn&apos;t shown here.
              </p>
            </div>

            {error && (
              <div role="alert" className="rounded-xl bg-cg-error-subtle px-4 py-3 text-sm text-cg-error">
                {error}
              </div>
            )}

            {loading ? (
              <div className="flex justify-center py-16" role="status">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />
              </div>
            ) : (
              data?.parents.map((p) => (
                <section
                  key={p.parent_id}
                  aria-labelledby={`h-${p.parent_id}`}
                  className="rounded-2xl border border-border bg-card p-5"
                >
                  <h2 id={`h-${p.parent_id}`} className="text-lg font-semibold text-foreground">
                    {p.is_me ? 'Your time together' : `${p.first_name}'s time together`}
                  </h2>
                  {p.items.length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">Nothing in the last {data.window_days} days.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-border">
                      {p.items.map((item) => {
                        const Icon = ICONS[item.kind] ?? Phone;
                        const length = duration(item.duration_seconds);
                        return (
                          <li key={item.id} className="flex items-start gap-3 py-3">
                            <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground">
                                {item.title} <span className="font-normal text-muted-foreground">with {item.child_name}</span>
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {when(item.at)}
                                {length ? ` · ${length}` : ''}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              ))
            )}
          </div>
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
