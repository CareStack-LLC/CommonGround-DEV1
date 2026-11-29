'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { casesAPI, courtFormsAPI, Case, CaseFormProgress } from '@/lib/api';
import {
  FileText,
  ArrowLeft,
  AlertCircle,
  FileCheck,
  Scale,
  Sparkles,
  ClipboardList,
  ChevronRight,
} from 'lucide-react';

interface FormOption {
  type: 'FL-300' | 'FL-311' | 'FL-320';
  name: string;
  description: string;
  role: 'petitioner' | 'respondent';
  icon: typeof FileText;
  requiresFL300?: boolean;
  subtitle?: string;
}

const FORM_OPTIONS: FormOption[] = [
  {
    type: 'FL-300',
    name: 'Request for Order (FL-300)',
    description: 'File a request to the court for custody, visitation, or other family law orders.',
    role: 'petitioner',
    icon: FileText,
    subtitle: 'For the parent initiating the court request',
  },
  {
    type: 'FL-311',
    name: 'Child Custody Application (FL-311)',
    description: 'Detailed application outlining your proposed custody and visitation schedule.',
    role: 'petitioner',
    icon: FileCheck,
    requiresFL300: true,
    subtitle: 'Attach to your FL-300 request',
  },
  {
    type: 'FL-320',
    name: 'Responsive Declaration (FL-320)',
    description: 'Respond to the other parent\'s FL-300 request. You can agree, disagree, or propose alternatives.',
    role: 'respondent',
    icon: FileText,
    requiresFL300: true,
    subtitle: 'For the parent responding to a court request',
  },
];

function NewCourtFormPageContent() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [progress, setProgress] = useState<CaseFormProgress | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBuilderChoice, setShowBuilderChoice] = useState<'FL-300' | 'FL-311' | 'FL-320' | null>(null);

  const loadData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const [caseResult, progressResult] = await Promise.all([
        casesAPI.get(caseId),
        courtFormsAPI.getCaseProgress(caseId).catch(() => null),
      ]);

      setCaseData(caseResult);
      setProgress(progressResult);
    } catch (err: unknown) {
      console.error('Failed to load data:', err);
      setError("We couldn't load this case. Check your connection and try again.");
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

  const canStartForm = (formType: FormOption['type']): { allowed: boolean; reason?: string } => {
    // Check if FL-300 exists for forms that require it
    if (formType === 'FL-311' && !progress?.has_fl300) {
      return { allowed: false, reason: 'Start an FL-300 first. The FL-311 attaches to it.' };
    }
    if (formType === 'FL-320' && !progress?.has_fl300_approved) {
      return { allowed: false, reason: 'Available once the court approves an FL-300 you can respond to.' };
    }
    return { allowed: true };
  };

  const handleSelectForm = (formType: FormOption['type']) => {
    const check = canStartForm(formType);
    if (!check.allowed) {
      setError(check.reason || "This form isn't available yet for this case.");
      return;
    }
    setShowBuilderChoice(formType);
  };

  const createForm = async (formType: 'FL-300' | 'FL-311' | 'FL-320', useAria: boolean) => {
    try {
      setIsCreating(true);
      setError(null);
      setShowBuilderChoice(null);

      let submission;
      if (formType === 'FL-300') {
        submission = await courtFormsAPI.startFL300(caseId, {
          aria_assisted: useAria,
        });
      } else if (formType === 'FL-311') {
        submission = await courtFormsAPI.startFL311(caseId, {
          aria_assisted: useAria,
        });
      } else {
        // FL-320 needs to link to the FL-300 it's responding to
        if (!progress?.fl300_id) {
          throw new Error("We couldn't find the FL-300 to respond to. Go back to court forms and check it was approved.");
        }
        submission = await courtFormsAPI.startFL320(caseId, {
          responds_to_form_id: progress.fl300_id,
          aria_assisted: useAria,
        });
      }

      // Navigate to the form editor
      router.push(`/cases/${caseId}/court-forms/${submission.id}`);
    } catch (err: unknown) {
      console.error('Failed to create form:', err);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't create this form. Try again in a moment."
      );
      setIsCreating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3" role="status">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cg-slate" aria-hidden="true" />
        <p className="text-muted-foreground">Loading court forms…</p>
      </div>
    );
  }

  if (error && !caseData) {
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
              {caseData?.case_name}
            </Link>
            <span aria-hidden="true">/</span>
            <Link href={`/cases/${caseId}/court-forms`} className="hover:text-cg-slate">
              Court forms
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">New form</span>
          </nav>
          <h1 className="text-2xl font-bold text-foreground">Start a court form</h1>
          <p className="text-muted-foreground">
            Choose the form you need to file
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Form Options */}
        <div className="space-y-4">
          {FORM_OPTIONS.map((option) => {
            const check = canStartForm(option.type);
            const Icon = option.icon;
            const isDisabled = !check.allowed;

            return (
              <Card
                key={option.type}
                role="button"
                tabIndex={isDisabled ? -1 : 0}
                aria-disabled={isDisabled}
                aria-label={`Start ${option.name}`}
                className={`transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage ${
                  isDisabled
                    ? 'opacity-60 bg-background'
                    : 'hover:border-cg-slate-light cursor-pointer'
                }`}
                onClick={() => !isDisabled && handleSelectForm(option.type)}
                onKeyDown={(e) => {
                  if (isDisabled) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectForm(option.type);
                  }
                }}
              >
                <CardContent className="p-6">
                  <div className="flex items-start gap-4">
                    <div
                      className={`h-14 w-14 rounded-xl flex items-center justify-center ${
                        option.role === 'petitioner'
                          ? 'bg-cg-slate-subtle text-cg-slate'
                          : 'bg-cg-slate-subtle text-cg-slate'
                      }`}
                    >
                      <Icon className="h-7 w-7" aria-hidden="true" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-lg font-semibold text-foreground">
                            {option.name}
                          </h3>
                          <p className="text-sm text-muted-foreground">{option.subtitle}</p>
                        </div>
                        {!isDisabled && (
                          <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </div>
                      <p className="mt-2 text-muted-foreground">{option.description}</p>
                      {isDisabled && check.reason && (
                        <p className="mt-2 text-sm text-cg-amber-dark">
                          {check.reason}
                        </p>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Info about court orders (FL-340, FL-341, FL-342) */}
        <Card className="bg-background border-border">
          <CardContent className="pt-6">
            <div className="flex items-start gap-3">
              <Scale className="h-5 w-5 text-muted-foreground mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="font-medium text-foreground mb-1">
                  About court orders (FL-340, FL-341, FL-342)
                </h3>
                <p className="text-sm text-muted-foreground">
                  These forms are completed by the court after your hearing. They contain
                  the judge&apos;s official orders and will be added to your case automatically
                  when entered by court staff.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Back Link */}
        <div className="pt-4">
          <Link href={`/cases/${caseId}/court-forms`} className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'min-h-11' })}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
            Back to court forms
          </Link>
        </div>
      </div>

      {/* Builder choice dialog */}
      <Dialog
        open={showBuilderChoice !== null}
        onOpenChange={(open) => {
          if (!open && !isCreating) setShowBuilderChoice(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose how to fill out your {showBuilderChoice}</DialogTitle>
            <DialogDescription>
              Pick the way that works best for you.
            </DialogDescription>
          </DialogHeader>
          {showBuilderChoice && (
            <div className="space-y-4">
              {/* ARIA Option */}
              <button
                type="button"
                onClick={() => createForm(showBuilderChoice, true)}
                disabled={isCreating}
                className="w-full p-6 border-2 border-cg-slate-subtle rounded-lg hover:border-cg-slate-light hover:bg-cg-slate-subtle transition-colors text-left group disabled:opacity-50"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-cg-slate rounded-full flex items-center justify-center text-white flex-shrink-0">
                    <Sparkles className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
                      Talk to ARIA
                      <span className="px-2 py-0.5 bg-cg-slate-subtle text-cg-slate-dark text-sm rounded-full">
                        Recommended
                      </span>
                    </h3>
                    <p className="text-muted-foreground text-sm mb-3">
                      Have a natural conversation about your situation. ARIA will guide
                      you through the legal requirements in plain language.
                    </p>
                    <ul className="text-sm text-muted-foreground space-y-1">
                      <li><span aria-hidden="true">&#x2022; </span>Explains legal terms as you go</li>
                      <li><span aria-hidden="true">&#x2022; </span>Helps you understand your options</li>
                      <li><span aria-hidden="true">&#x2022; </span>Checks every required field is filled in</li>
                    </ul>
                  </div>
                </div>
              </button>

              {/* Manual Form Option */}
              <button
                type="button"
                onClick={() => createForm(showBuilderChoice, false)}
                disabled={isCreating}
                className="w-full p-6 border-2 border-border rounded-lg hover:border-muted-foreground hover:bg-muted transition-colors text-left group disabled:opacity-50"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-cg-slate rounded-full flex items-center justify-center text-white flex-shrink-0">
                    <ClipboardList className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-foreground mb-2">
                      Fill out the form yourself
                    </h3>
                    <p className="text-muted-foreground text-sm mb-3">
                      Complete the form fields directly if you&apos;re already familiar with
                      the California family court process.
                    </p>
                    <ul className="text-sm text-muted-foreground space-y-1">
                      <li><span aria-hidden="true">&#x2022; </span>Direct control over all fields</li>
                      <li><span aria-hidden="true">&#x2022; </span>Good if you have legal guidance</li>
                      <li><span aria-hidden="true">&#x2022; </span>Faster if you know what to enter</li>
                    </ul>
                  </div>
                </div>
              </button>

              {/* Cancel */}
              <div className="flex justify-end pt-4">
                <Button
                  variant="outline"
                  onClick={() => setShowBuilderChoice(null)}
                  disabled={isCreating}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Creating progress: not dismissible while the request runs */}
      <Dialog open={isCreating}>
        <DialogContent
          className="max-w-sm [&>button:last-child]:hidden"
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-4">
              <span className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-slate" aria-hidden="true" />
              Creating your form…
            </DialogTitle>
            <DialogDescription>This takes a few seconds. You&apos;ll go to the form when it&apos;s ready.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function NewCourtFormPage() {
  return (
    <ProtectedRoute>
      <NewCourtFormPageContent />
    </ProtectedRoute>
  );
}
