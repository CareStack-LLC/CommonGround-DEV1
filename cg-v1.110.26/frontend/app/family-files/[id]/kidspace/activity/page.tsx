'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BookOpen, Film, Gamepad2, Loader2, Moon, Phone, type LucideIcon } from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { familyFilesAPI } from '@/lib/api';
import {
  activityHistoryAPI,
  type ActivityItem,
  type ChildActivity,
  type ChildActivityItem,
  type SharedActivityHistory,
} from '@/lib/call-windows';

const ICONS: Record<ActivityItem['kind'], LucideIcon> = {
  call: Phone,
  game: Gamepad2,
  book: BookOpen,
  short: Film,
  goodnight: Moon,
};

const CHILD_ICONS: Record<ChildActivityItem['kind'], LucideIcon> = {
  movie: Film,
  book: BookOpen,
  call: Phone,
};

const CHILD_VERB: Record<ChildActivityItem['kind'], string> = {
  movie: 'Watched',
  book: 'Read',
  call: '',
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
 * One child's KidSpace activity (PAR-04): what they watched, read and who
 * they called. Parents only; the server refuses anyone else.
 */
function ChildActivitySection({ familyFileId }: { familyFileId: string }) {
  const [children, setChildren] = useState<{ id: string; first_name: string }[]>([]);
  const [childId, setChildId] = useState<string | null>(null);
  const [data, setData] = useState<ChildActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    familyFilesAPI
      .get(familyFileId)
      .then((ff) => {
        const kids = (ff.children || []).map((c) => ({ id: c.id, first_name: c.first_name }));
        setChildren(kids);
        if (kids.length) setChildId(kids[0].id);
        else setLoading(false);
      })
      .catch(() => {
        setError("We couldn't load this. Check your connection and refresh the page.");
        setLoading(false);
      });
  }, [familyFileId]);

  useEffect(() => {
    if (!childId) return;
    let live = true;
    activityHistoryAPI
      .child(childId)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch(() => live && setError("We couldn't load this. Check your connection and refresh the page."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [childId]);

  const name = children.find((c) => c.id === childId)?.first_name ?? 'your child';

  return (
    <section aria-labelledby="child-activity" className="rounded-2xl border border-border bg-card p-5">
      <h2 id="child-activity" className="text-lg font-semibold text-foreground">
        What {name} watched, read and who they called
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Movies and books in KidSpace and calls that connected
        {data ? `, over the last ${data.window_days} days` : ''}. Only you and your co-parent see this.
      </p>
      {children.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Choose a child">
          {children.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === childId}
              onClick={() => {
                if (c.id === childId) return;
                setLoading(true);
                setData(null);
                setChildId(c.id);
              }}
              className={`rounded-full border px-3 py-1 text-sm ${
                c.id === childId
                  ? 'border-cg-sage bg-cg-sage text-white'
                  : 'border-border text-foreground hover:bg-muted'
              }`}
            >
              {c.first_name}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-3 rounded-xl bg-cg-error-subtle px-4 py-3 text-sm text-cg-error">
          {error}
        </div>
      )}
      {loading ? (
        <div className="flex justify-center py-8" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />
        </div>
      ) : children.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Add a child to the family file to see their activity.</p>
      ) : data && data.items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing in the last {data.window_days} days.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border" aria-label={`${name}'s activity`}>
          {data?.items.map((item) => {
            const Icon = CHILD_ICONS[item.kind] ?? Phone;
            const length = duration(item.duration_seconds);
            const verb = CHILD_VERB[item.kind];
            return (
              <li key={item.id} className="flex items-start gap-3 py-3">
                <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {verb ? <span className="font-normal text-muted-foreground">{verb} </span> : null}
                    {item.title}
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
  );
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
      <div className="min-h-screen bg-background pb-20">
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
              <h1 className="mt-2 text-2xl font-bold text-foreground">KidSpace activity</h1>
            </div>

            <ChildActivitySection familyFileId={familyFileId} />

            <div>
              <h2 className="text-xl font-bold text-foreground">Time together</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Calls, games, stories and shorts each parent shared with the children in KidSpace
                {data ? ` over the last ${data.window_days} days` : ''}. Both parents see both lists.
                Everything a child did, on their own or with anyone, is in the section above.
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
                  <h3 id={`h-${p.parent_id}`} className="text-lg font-semibold text-foreground">
                    {p.is_me ? 'Your time together' : `${p.first_name}'s time together`}
                  </h3>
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
