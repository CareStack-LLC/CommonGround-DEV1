'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  casesAPI,
  courtFormsAPI,
  Case,
  CourtFormSubmission,
  CaseFormProgress,
  CourtFormType,
  CourtFormStatus,
} from '@/lib/api';
import {
  FileText,
  Plus,
  ArrowLeft,
  AlertCircle,
  CheckCircle,
  Clock,
  FileCheck,
  Scale,
  Send,
  Eye,
  Edit,
  ChevronRight,
} from 'lucide-react';

const FORM_LABELS: Record<CourtFormType, { name: string; description: string; icon: typeof FileText }> = {
  'FL-300': {
    name: 'Request for Order',
    description: 'Initial request to the court for custody/visitation orders',
    icon: FileText,
  },
  'FL-311': {
    name: 'Child Custody Application',
    description: 'Detailed custody and visitation schedule proposal',
    icon: FileCheck,
  },
  'FL-320': {
    name: 'Responsive Declaration',
    description: 'Response to the other parent\'s request for order',
    icon: FileText,
  },
  'FL-340': {
    name: 'Findings and Order',
    description: 'Official court order after hearing',
    icon: Scale,
  },
  'FL-341': {
    name: 'Custody Order Attachment',
    description: 'Custody/visitation details attached to FL-340',
    icon: FileCheck,
  },
  'FL-342': {
    name: 'Child Support Attachment',
    description: 'Child support order attached to FL-340',
    icon: FileCheck,
  },
};

const STATUS_CONFIG: Record<
  CourtFormStatus,
  { label: string; variant: 'default' | 'success' | 'warning' | 'error' | 'secondary'; icon: typeof Clock }
> = {
  draft: { label: 'Draft', variant: 'secondary', icon: Edit },
  pending_submission: { label: 'Ready to submit', variant: 'warning', icon: Send },
  submitted: { label: 'Submitted', variant: 'default', icon: Clock },
  under_court_review: { label: 'Under review', variant: 'warning', icon: Eye },
  approved: { label: 'Approved', variant: 'success', icon: CheckCircle },
  rejected: { label: 'Rejected', variant: 'error', icon: AlertCircle },
  resubmit_required: { label: 'Needs resubmission', variant: 'error', icon: AlertCircle },
  served: { label: 'Served', variant: 'success', icon: CheckCircle },
  entered: { label: 'Entered', variant: 'success', icon: Scale },
  withdrawn: { label: 'Withdrawn', variant: 'secondary', icon: AlertCircle },
};

function CourtFormsPageContent() {
  const params = useParams();
  const caseId = params.id as string;

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [forms, setForms] = useState<CourtFormSubmission[]>([]);
  const [progress, setProgress] = useState<CaseFormProgress | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const [caseResult, formsResult, progressResult] = await Promise.all([
        casesAPI.get(caseId),
        courtFormsAPI.listCaseForms(caseId),
        courtFormsAPI.getCaseProgress(caseId).catch(() => null),
      ]);

      setCaseData(caseResult);
      setForms(formsResult.forms);
      setProgress(progressResult);
    } catch (err: unknown) {
      console.error('Failed to load court forms:', err);
      setError("We couldn't load your court forms. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadData();
    };
    void run();
  }, [caseId]);

  const getStatusBadge = (status: CourtFormStatus) => {
    const config = STATUS_CONFIG[status] || STATUS_CONFIG.draft;
    const Icon = config.icon;
    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        <Icon className="h-3 w-3" aria-hidden="true" />
        {config.label}
      </Badge>
    );
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3" role="status">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cg-slate" aria-hidden="true" />
        <p className="text-muted-foreground">Loading your court forms…</p>
      </div>
    );
  }

  if (error || !caseData) {
    return (
      <div className="min-h-screen bg-background p-8">
        <Card className="max-w-lg mx-auto bg-cg-error-subtle border-cg-error-subtle">
          <CardContent className="pt-6">
            <p className="text-cg-error-dark" role="alert">{error || "We couldn't find this case. Go back to your cases and pick it again."}</p>
            <Link href="/cases" className={buttonVariants({ variant: 'outline', className: 'mt-4' })}>
              Back to cases
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link href="/cases" className="hover:text-cg-slate">
              Cases
            </Link>
            <span aria-hidden="true">/</span>
            <Link href={`/cases/${caseId}`} className="hover:text-cg-slate">
              {caseData.case_name}
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">Court forms</span>
          </nav>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground">Court forms</h1>
              <p className="text-muted-foreground">
                California family court forms for {caseData.case_name}
              </p>
            </div>
            <Link href={`/cases/${caseId}/court-forms/new`} className={buttonVariants()}>
              <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
              Start a new request
            </Link>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Progress Overview */}
        {progress && (
          <Card className="bg-cg-slate-subtle border-cg-slate-subtle">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Scale className="h-5 w-5" aria-hidden="true" />
                Case progress
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-card rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-cg-slate">
                    {progress.total_forms}
                  </p>
                  <p className="text-sm text-muted-foreground">Total forms</p>
                </div>
                <div className="bg-card rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-cg-sage-dark">
                    {progress.approved_forms}
                  </p>
                  <p className="text-sm text-muted-foreground">Approved</p>
                </div>
                <div className="bg-card rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-cg-amber-dark">
                    {progress.pending_forms}
                  </p>
                  <p className="text-sm text-muted-foreground">Pending</p>
                </div>
                <div className="bg-card rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-muted-foreground">
                    {progress.activation_status?.replace(/_/g, ' ') || 'Pending'}
                  </p>
                  <p className="text-sm text-muted-foreground">Status</p>
                </div>
              </div>

              {/* Next Steps */}
              {progress.next_action && (
                <Alert className="mt-4 bg-card">
                  <AlertCircle className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                  <AlertDescription className="text-cg-slate-dark">
                    <strong>Next step:</strong> {progress.next_action}
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        )}

        {/* Info Card */}
        <Card className="bg-cg-slate-subtle border-cg-slate-subtle">
          <CardContent className="pt-6">
            <h3 className="font-medium text-foreground mb-2">
              California family court forms
            </h3>
            <p className="text-sm text-cg-slate-dark mb-3">
              We guide you through the California family court process. Forms are
              submitted electronically and tracked through the hearing.
            </p>
            <div className="grid md:grid-cols-2 gap-4 text-sm text-cg-slate-dark">
              <div>
                <p className="font-medium mb-1">Petitioner forms</p>
                <ul className="space-y-1 ml-4">
                  <li><span aria-hidden="true">&#x2022; </span>FL-300 - Request for Order</li>
                  <li><span aria-hidden="true">&#x2022; </span>FL-311 - Custody Application</li>
                </ul>
              </div>
              <div>
                <p className="font-medium mb-1">Respondent forms</p>
                <ul className="space-y-1 ml-4">
                  <li><span aria-hidden="true">&#x2022; </span>FL-320 - Responsive Declaration</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Forms List */}
        <Card>
          <CardHeader>
            <CardTitle>Your court forms</CardTitle>
            <CardDescription>
              {forms.length > 0
                ? `${forms.length} form${forms.length > 1 ? 's' : ''} in this case`
                : 'No forms started yet'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {forms.length === 0 ? (
              <div className="text-center py-8">
                <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                <p className="text-muted-foreground mb-4">
                  Forms you start for this case show up here, with their status at court.
                </p>
                <Link href={`/cases/${caseId}/court-forms/new`} className={buttonVariants()}>
                  <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                  Start your first form
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {forms.map((form) => {
                  const formInfo = FORM_LABELS[form.form_type];
                  const Icon = formInfo?.icon || FileText;
                  return (
                    <Link
                      key={form.id}
                      href={`/cases/${caseId}/court-forms/${form.id}`}
                      className="flex items-center justify-between p-4 bg-background rounded-lg hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                    >
                      <div className="flex items-center gap-4">
                        <div className="h-12 w-12 bg-cg-slate-subtle rounded-lg flex items-center justify-center">
                          <Icon className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-foreground">
                              {form.form_type}
                            </p>
                            {getStatusBadge(form.status)}
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {formInfo?.name || form.form_type}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {form.submitted_at
                              ? `Submitted ${formatDate(form.submitted_at)}`
                              : `Created ${formatDate(form.created_at)}`}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Back Link */}
        <div className="pt-4">
          <Link href={`/cases/${caseId}`} className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'min-h-11' })}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
            Back to case
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CourtFormsPage() {
  return (
    <ProtectedRoute>
      <CourtFormsPageContent />
    </ProtectedRoute>
  );
}
