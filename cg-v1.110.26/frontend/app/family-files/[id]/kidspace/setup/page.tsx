'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Check, ChevronRight, Loader2 } from 'lucide-react';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import {
  kidspaceSetupAPI,
  type KidSpaceChildSetup,
  type KidSpaceSetup,
  type KidSpaceSetupStepKey,
} from '@/lib/call-windows';

/** Where each step is done. The steps themselves live on their own pages. */
function stepHref(familyFileId: string, childId: string, key: KidSpaceSetupStepKey): string {
  const base = `/family-files/${familyFileId}`;
  switch (key) {
    case 'consent':
    case 'login':
      // "Set up a child account" asks for permission first, then the name and PIN.
      return `${base}/my-circle?setup=login&child=${encodeURIComponent(childId)}`;
    case 'contacts':
      return `${base}/my-circle?tab=contacts`;
    case 'screen_time':
    case 'content':
      return `${base}/kidcoms/settings#ks-media-title`;
  }
}

function ChildSteps({ familyFileId, child }: { familyFileId: string; child: KidSpaceChildSetup }) {
  const required = child.steps.filter((s) => !s.optional);
  const doneCount = required.filter((s) => s.done).length;
  return (
    <section
      aria-labelledby={`setup-${child.child_id}`}
      className="rounded-2xl border border-border bg-card p-5"
      data-testid={`setup-${child.child_id}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`setup-${child.child_id}`} className="text-lg font-semibold text-foreground">
          {child.first_name}
        </h2>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {child.complete
            ? `${child.first_name} is ready for KidSpace`
            : `${doneCount} of ${required.length} steps done`}
        </p>
      </div>
      <ol className="mt-3 space-y-2">
        {child.steps.map((step, i) => {
          const isNext = step.key === child.next_step;
          const status = step.done ? 'Done' : step.optional ? 'Optional' : isNext ? 'Next' : 'To do';
          return (
            <li key={step.key}>
              <Link
                href={stepHref(familyFileId, child.child_id, step.key)}
                aria-current={isNext ? 'step' : undefined}
                aria-label={`Step ${i + 1}: ${step.title}. ${status}${step.detail ? `. ${step.detail}` : ''}`}
                className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2 transition-colors hover:bg-muted/50 ${
                  isNext ? 'border-cg-sage' : 'border-border'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    step.done ? 'bg-cg-sage text-white' : 'bg-muted text-foreground'
                  }`}
                >
                  {step.done ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{step.title}</span>
                  {step.detail && <span className="block text-sm text-muted-foreground">{step.detail}</span>}
                </span>
                <span
                  aria-hidden="true"
                  className={`text-xs font-medium ${step.done ? 'text-cg-sage-dark' : 'text-muted-foreground'}`}
                >
                  {status}
                </span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Guided KidSpace setup (PAR-03): the existing setup steps for each child, in
 * order, with what is already done. Each step opens the page where it is done.
 */
export default function KidSpaceSetupPage() {
  const params = useParams();
  const familyFileId = params.id as string;
  const [data, setData] = useState<KidSpaceSetup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    kidspaceSetupAPI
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
              <h1 className="mt-2 text-2xl font-bold text-foreground">Set up KidSpace</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Follow the steps in order for each child. Each step opens the page where you do it; come back here
                to see what&apos;s left.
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
            ) : data && data.children.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add your children to the family file first, then come back to set up KidSpace.
              </p>
            ) : (
              data?.children.map((child) => (
                <ChildSteps key={child.child_id} familyFileId={familyFileId} child={child} />
              ))
            )}
          </div>
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
