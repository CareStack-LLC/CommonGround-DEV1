'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { childrenAPI, ChildProfileBasic } from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import {
  ArrowLeft,
  Plus,
  Users,
  CheckCircle,
  Clock,
  Archive,
  ChevronRight,
  Loader2,
  AlertCircle,
  Heart,
  Eye,
  EyeOff,
  Baby,
} from 'lucide-react';

/* =============================================================================
   HELPER FUNCTIONS
   ============================================================================= */

function calculateAge(dateOfBirth: string): number {
  const today = new Date();
  const birth = new Date(dateOfBirth);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

function formatAge(dateOfBirth: string): string {
  const age = calculateAge(dateOfBirth);
  if (age < 1) {
    const today = new Date();
    const birth = new Date(dateOfBirth);
    const months = (today.getFullYear() - birth.getFullYear()) * 12 + today.getMonth() - birth.getMonth();
    return `${months} months`;
  }
  return `${age} years old`;
}

/* =============================================================================
   HELPER COMPONENTS
   ============================================================================= */

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { icon: React.ReactNode; className: string; label: string }> = {
    active: {
      icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-sage-subtle text-cg-sage border-cg-sage/20',
      label: 'Active',
    },
    pending_approval: {
      icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-amber-subtle text-cg-amber border-cg-amber/20',
      label: 'Pending',
    },
    archived: {
      icon: <Archive className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-muted text-muted-foreground border-border',
      label: 'Archived',
    },
  };

  const { icon, className, label } = config[status] || config.active;

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-sm font-medium rounded-full border ${className}`}>
      {icon}
      {label}
    </span>
  );
}

function ChildCard({
  child,
  caseId,
  onApprove,
}: {
  child: ChildProfileBasic;
  caseId: string;
  onApprove: (childId: string) => void;
}) {
  const isPending = child.status === 'pending_approval';
  const isArchived = child.status === 'archived';

  return (
    <div className={`cg-card-interactive relative p-5 group ${isArchived ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-4">
        {/* Profile Photo */}
        <div className="w-16 h-16 rounded-2xl bg-cg-sage-subtle flex items-center justify-center overflow-hidden flex-shrink-0">
          {child.photo_url ? (
            <img src={child.photo_url} alt="" className="w-full h-full object-cover" />
          ) : (
            <Baby className="h-8 w-8 text-cg-sage" aria-hidden="true" />
          )}
        </div>

        {/* Child Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3 mb-1">
            <h3 className="font-semibold text-foreground text-lg truncate group-hover:text-cg-sage transition-colors">
              <Link
                href={`/cases/${caseId}/children/${child.id}`}
                className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-cg-sage"
              >
                {child.first_name} {child.last_name}
              </Link>
            </h3>
            <StatusBadge status={child.status} />
          </div>

          <p className="text-muted-foreground text-sm">
            {formatAge(child.date_of_birth)}
            {child.school_name && (
              <>
                <span className="mx-2" aria-hidden="true">•</span>
                {child.school_name}
              </>
            )}
            {child.grade_level && `, ${child.grade_level}`}
          </p>

          {/* Pending Approval Notice */}
          {isPending && (
            <div className="mt-3 p-3 bg-cg-amber-subtle/50 rounded-lg border border-cg-amber/10">
              <p className="text-sm text-cg-amber font-medium mb-2">Waiting for approval</p>
              <button
                type="button"
                onClick={() => onApprove(child.id)}
                className="cg-btn-primary relative z-10 text-sm min-h-11 py-2 px-4"
              >
                <CheckCircle className="h-4 w-4 mr-1" aria-hidden="true" />
                Approve {child.first_name}&apos;s profile
              </button>
            </div>
          )}
        </div>

        {/* Arrow */}
        <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-cg-sage transition-colors flex-shrink-0 mt-1" aria-hidden="true" />
      </div>
    </div>
  );
}

function EmptyState({ caseId }: { caseId: string }) {
  return (
    <div className="cg-card">
      <div className="text-center py-16 px-6">
        <Baby className="h-12 w-12 mx-auto mb-6 text-cg-sage" aria-hidden="true" />
        <h3 className="font-serif text-xl font-semibold text-foreground mb-2">No children added yet</h3>
        <p className="text-muted-foreground mb-6 max-w-sm mx-auto">
          Each child&apos;s shared profile shows up here, with medical, school and other details both parents can see.
          Start by adding your first child.
        </p>
        <Link href={`/cases/${caseId}/children/new`} className="cg-btn-primary">
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          Add a child
        </Link>
      </div>
    </div>
  );
}

/* =============================================================================
   MAIN COMPONENT
   ============================================================================= */

function ChildrenListContent() {
  const params = useParams();
  const caseId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [children, setChildren] = useState<ChildProfileBasic[]>([]);
  const [showArchived, setShowArchived] = useState(false);

  const loadChildren = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await childrenAPI.listForCase(caseId, true, showArchived);
      setChildren(response.children);
    } catch (err: unknown) {
      console.error('Failed to load children:', err);
      setError("We couldn't load the children's profiles. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadChildren();
    };
    void run();
  }, [caseId, showArchived]);

  const handleApprove = async (childId: string) => {
    try {
      await childrenAPI.approve(childId);
      loadChildren();
    } catch (err: unknown) {
      console.error('Failed to approve child profile:', err);
      setError("We couldn't approve this profile. Try again in a moment.");
    }
  };

  const activeChildren = children.filter((c) => c.status !== 'archived');
  const archivedChildren = children.filter((c) => c.status === 'archived');

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      {/* Back Link */}
      <div className="bg-card border-b border-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <Link
            href={`/cases/${caseId}`}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-cg-sage transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to case
          </Link>
        </div>
      </div>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground flex items-center gap-3">
              <Heart className="h-6 w-6 text-cg-sage" aria-hidden="true" />
              Children
            </h1>
            <p className="text-muted-foreground mt-1">Your shared child profiles</p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-pressed={showArchived}
              onClick={() => setShowArchived(!showArchived)}
              className={`cg-btn-secondary text-sm min-h-11 py-2 px-4 ${showArchived ? 'bg-muted' : ''}`}
            >
              {showArchived ? (
                <>
                  <EyeOff className="h-4 w-4 mr-2" aria-hidden="true" />
                  Hide archived
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4 mr-2" aria-hidden="true" />
                  Show archived
                </>
              )}
            </button>
            <Link href={`/cases/${caseId}/children/new`} className="cg-btn-primary text-sm min-h-11 py-2">
              <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
              Add child
            </Link>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark font-medium">{error}</p>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="flex items-center justify-center py-20" role="status">
            <div className="text-center">
              <Loader2 className="h-10 w-10 animate-spin text-cg-sage mx-auto" aria-hidden="true" />
              <p className="mt-4 text-muted-foreground">Loading children&apos;s profiles…</p>
            </div>
          </div>
        )}

        {/* Content */}
        {!loading && (
          <>
            {/* Empty State */}
            {children.length === 0 && <EmptyState caseId={caseId} />}

            {/* Active Children */}
            {activeChildren.length > 0 && (
              <div className="space-y-4 mb-8">
                {activeChildren.map((child) => (
                  <ChildCard key={child.id} child={child} caseId={caseId} onApprove={handleApprove} />
                ))}
              </div>
            )}

            {/* Archived Children */}
            {showArchived && archivedChildren.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                  <Archive className="h-4 w-4" aria-hidden="true" />
                  Archived
                </h2>
                {archivedChildren.map((child) => (
                  <ChildCard key={child.id} child={child} caseId={caseId} onApprove={handleApprove} />
                ))}
              </div>
            )}

            {/* Info Card */}
            <div className="cg-card p-5 bg-cg-sage-subtle/30 border-cg-sage/10 mt-8">
              <div className="flex items-start gap-4">
                <Users className="h-5 w-5 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-medium text-foreground mb-2">About child profiles</h3>
                  <ul className="text-sm text-muted-foreground space-y-1.5">
                    <li className="flex items-start gap-2">
                      <span className="text-cg-sage" aria-hidden="true">•</span>
                      Both parents can contribute to create a complete profile
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-cg-sage" aria-hidden="true">•</span>
                      New profiles require approval from the other parent
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-cg-sage" aria-hidden="true">•</span>
                      Track medical info, school details, and preferences
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-cg-sage" aria-hidden="true">•</span>
                      All changes are logged for transparency
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function ChildrenListPage() {
  return (
    <ProtectedRoute>
      <ChildrenListContent />
    </ProtectedRoute>
  );
}
