'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { familyFilesAPI, FamilyFileDetail, getAccessToken } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import {
  ChevronLeft,
  Gavel,
  FileText,
  AlertCircle,
  CheckCircle,
  ExternalLink,
  Info,
  Scale,
} from 'lucide-react';

/* =============================================================================
   Court Filing Page - FL-300/FL-311 Process
   Guide parents through submitting their family file to court
   ============================================================================= */

interface CourtFilingStep {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed';
  forms?: string[];
}

const inputClass =
  'w-full h-11 px-4 py-2 border-2 border-border rounded-xl bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage/30 focus:border-cg-sage transition-colors';

function BackToFamilyFiles() {
  return (
    <Link
      href="/family-files"
      className="inline-flex items-center min-h-11 text-muted-foreground hover:text-cg-sage transition-colors font-medium"
    >
      <ChevronLeft className="h-4 w-4 mr-1" />
      Back to Family Files
    </Link>
  );
}

function CourtFilingContent() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [familyFile, setFamilyFile] = useState<FamilyFileDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [caseNumber, setCaseNumber] = useState('');
  const [courtName, setCourtName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const steps: CourtFilingStep[] = [
    {
      id: 'review',
      title: 'Review your Family File',
      description: 'Check that all information is accurate and complete before filing',
      status: 'in_progress',
    },
    {
      id: 'forms',
      title: 'Download court forms',
      description: 'Get the required FL-300 and FL-311 forms for your jurisdiction',
      status: 'pending',
      forms: ['FL-300 (Request for Order)', 'FL-311 (Child Custody and Visitation)'],
    },
    {
      id: 'fill',
      title: 'Complete the forms',
      description: 'Use your CommonGround data to fill out the court forms',
      status: 'pending',
    },
    {
      id: 'submit',
      title: 'File with the court',
      description: 'Submit your completed forms to the family court',
      status: 'pending',
    },
  ];

  useEffect(() => {
    let alive = true;
    familyFilesAPI
      .get(id)
      .then((fileData) => alive && setFamilyFile(fileData))
      .catch((err: unknown) => {
        if (!alive) return;
        console.error('Failed to load family file:', err);
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('401') || msg.includes('Unauthorized')) {
          router.push('/login');
          return;
        }
        setError("We couldn't load this Family File. Check your connection and refresh the page.");
      })
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
  }, [id, router]);

  const handleCreateCourtCase = async () => {
    if (!caseNumber.trim()) {
      setError('Enter your court case number.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      // Create the court custody case link
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/family-files/${id}/court-case`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify({
          case_number: caseNumber,
          case_type: 'custody',
          jurisdiction_state: familyFile?.state || 'CA',
          jurisdiction_county: familyFile?.county,
          court_name: courtName || undefined,
        }),
      });

      if (!response.ok) {
        const data: { detail?: unknown } = await response.json().catch(() => ({}));
        throw new Error(
          typeof data.detail === 'string' && data.detail
            ? data.detail
            : "We couldn't link this court case. Check the case number and try again."
        );
      }

      // Success - redirect back to family file
      router.push(`/family-files/${id}`);
    } catch (err: unknown) {
      console.error('Failed to create court case:', err);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't link this court case. Check the case number and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20" role="status">
        <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
        <p className="mt-4 text-muted-foreground font-medium">Loading court filing…</p>
      </div>
    );
  }

  if (error && !familyFile) {
    return (
      <div className="space-y-4">
        <BackToFamilyFiles />
        <div role="alert" className="bg-cg-error-subtle border-2 border-cg-error-subtle rounded-2xl p-6">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" />
            <p className="text-cg-error-dark font-medium">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  // Already linked to court
  if (familyFile?.has_court_case) {
    return (
      <div className="space-y-6">
        <BackToFamilyFiles />

        <div className="flex items-center gap-4">
          <Gavel className="h-6 w-6 text-cg-sage" />
          <div>
            <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Court filing</h1>
            <p className="text-muted-foreground font-medium">{familyFile.title}</p>
          </div>
        </div>

        <div className="bg-card rounded-2xl border-2 border-border p-8">
          <div className="text-center space-y-4">
            <CheckCircle className="h-7 w-7 text-cg-sage-dark mx-auto" />
            <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Already linked to a court case</h2>
            <p className="text-muted-foreground max-w-md mx-auto font-medium">
              This Family File is already linked to a court case. You can see the case details on the Family File page.
            </p>
            <Button asChild>
              <Link href={`/family-files/${id}`}>Go to Family File</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <BackToFamilyFiles />

      {/* Header */}
      <div className="flex items-center gap-4">
        <Gavel className="h-6 w-6 text-cg-sage" />
        <div>
          <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Court filing
          </h1>
          <p className="text-muted-foreground mt-1 font-medium">{familyFile?.title}</p>
        </div>
      </div>

      {/* Important Notice */}
      <div className="bg-cg-amber-subtle border-2 border-cg-amber-subtle rounded-2xl p-4">
        <div className="flex items-start gap-3">
          <Info className="h-5 w-5 text-cg-amber-dark flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-cg-amber-dark" style={{ fontFamily: 'var(--font-serif)' }}>California family court forms</p>
            <p className="text-sm text-cg-amber-dark mt-1 font-medium">
              The FL-300 (Request for Order) and FL-311 (Child Custody and Visitation Application Attachment) are California judicial council forms. Requirements may vary by county.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-cg-error-subtle border-2 border-cg-error-subtle rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" />
            <p className="text-cg-error-dark font-medium">{error}</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Process Steps */}
          <div className="bg-card rounded-2xl border-2 border-border overflow-hidden">
            <div className="p-6 border-b-2 border-border">
              <h2 className="text-lg font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Filing process</h2>
              <p className="text-sm text-muted-foreground mt-1 font-medium">
                Follow these steps to submit your Family File to the court
              </p>
            </div>
            <div className="p-6">
              <ol className="space-y-4">
                {steps.map((step, index) => (
                  <li
                    key={step.id}
                    className={`flex gap-4 p-4 rounded-xl border-2 ${
                      step.status === 'in_progress'
                        ? 'border-cg-sage/30 bg-cg-sage-subtle'
                        : 'border-border bg-card'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                      step.status === 'completed'
                        ? 'bg-cg-sage text-white'
                        : step.status === 'in_progress'
                        ? 'bg-card text-cg-sage border border-cg-sage/30'
                        : 'bg-muted text-muted-foreground'
                    }`}>
                      {step.status === 'completed' ? (
                        <CheckCircle className="h-5 w-5" aria-label="Done" />
                      ) : (
                        <span className="text-sm font-bold">{index + 1}</span>
                      )}
                    </div>
                    <div className="flex-1">
                      <h3 className="font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>{step.title}</h3>
                      <p className="text-sm text-muted-foreground mt-1 font-medium">{step.description}</p>
                      {step.forms && (
                        <div className="mt-3 space-y-2">
                          {step.forms.map((form) => (
                            <a
                              key={form}
                              href="https://www.courts.ca.gov/forms.htm?filter=FL"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 min-h-11 text-sm text-cg-sage hover:underline font-medium"
                            >
                              <FileText className="h-4 w-4" />
                              {form}
                              <ExternalLink className="h-3 w-3" />
                              <span className="sr-only">(opens in a new tab)</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* Link to Court */}
          <div className="bg-card rounded-2xl border-2 border-border overflow-hidden">
            <div className="p-6 border-b-2 border-border">
              <div className="flex items-center gap-3">
                <Scale className="h-5 w-5 text-cg-sage" />
                <h2 className="text-lg font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Link an existing court case</h2>
              </div>
              <p className="text-sm text-muted-foreground mt-1 font-medium">
                If you already have a court case number, enter it here to link your Family File
              </p>
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-2">
                <label htmlFor="caseNumber" className="block text-sm font-bold text-foreground">Case number</label>
                <input
                  id="caseNumber"
                  placeholder="e.g., 23FL12345"
                  value={caseNumber}
                  onChange={(e) => setCaseNumber(e.target.value)}
                  aria-describedby="caseNumber-hint"
                  className={inputClass}
                />
                <p id="caseNumber-hint" className="text-sm text-muted-foreground font-medium">
                  Enter your court case number exactly as it appears on your court documents
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="courtName" className="block text-sm font-bold text-foreground">Court name (optional)</label>
                <input
                  id="courtName"
                  placeholder="e.g., Superior Court of California, County of Los Angeles"
                  value={courtName}
                  onChange={(e) => setCourtName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <Button
                type="button"
                className="w-full"
                onClick={handleCreateCourtCase}
                disabled={isSubmitting || !caseNumber.trim()}
              >
                {isSubmitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" aria-hidden="true" />
                    Linking court case…
                  </>
                ) : (
                  <>
                    <Scale className="h-4 w-4" />
                    Link court case
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Quick Links */}
          <div className="bg-card rounded-2xl border-2 border-border overflow-hidden">
            <div className="p-4 border-b-2 border-border">
              <h2 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Resources</h2>
            </div>
            <div className="p-4 space-y-3">
              <a
                href="https://www.courts.ca.gov/forms.htm?filter=FL"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 p-3 rounded-xl border-2 border-border hover:border-cg-sage/40 transition-colors"
              >
                <FileText className="h-5 w-5 text-cg-sage flex-shrink-0" />
                <div className="flex-1">
                  <div className="font-bold text-foreground text-sm">CA court forms</div>
                  <div className="text-sm text-muted-foreground font-medium">courts.ca.gov</div>
                </div>
                <ExternalLink className="h-4 w-4 text-muted-foreground" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>

              <a
                href="https://www.courts.ca.gov/selfhelp-custody.htm"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 p-3 rounded-xl border-2 border-border hover:border-cg-sage/40 transition-colors"
              >
                <Info className="h-5 w-5 text-cg-sage flex-shrink-0" />
                <div className="flex-1">
                  <div className="font-bold text-foreground text-sm">Custody self-help</div>
                  <div className="text-sm text-muted-foreground font-medium">Step-by-step guides</div>
                </div>
                <ExternalLink className="h-4 w-4 text-muted-foreground" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </div>
          </div>

          {/* Your Data Summary */}
          <div className="bg-card rounded-2xl border-2 border-border overflow-hidden">
            <div className="p-4 border-b-2 border-border">
              <h2 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Your Family File</h2>
            </div>
            <div className="p-4 space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-medium">File number</span>
                <span className="text-foreground font-bold">{familyFile?.family_file_number}</span>
              </div>
              {familyFile?.state && (
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground font-medium">State</span>
                  <span className="text-foreground font-bold">{familyFile.state}</span>
                </div>
              )}
              {familyFile?.county && (
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground font-medium">County</span>
                  <span className="text-foreground font-bold">{familyFile.county}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-medium">Children</span>
                <span className="text-foreground font-bold">{familyFile?.children?.length || 0}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-medium">The other parent</span>
                <span className={`text-sm px-2.5 py-1 rounded-full font-bold border-2 ${
                  familyFile?.is_complete
                    ? 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle'
                    : 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle'
                }`}>
                  {familyFile?.is_complete ? 'Joined' : 'Invite pending'}
                </span>
              </div>
            </div>
          </div>

          {/* Help */}
          <div className="bg-cg-sage-subtle rounded-2xl border-2 border-cg-sage/20 p-4">
            <div className="flex items-start gap-3">
              <Info className="h-5 w-5 text-cg-sage flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Need help?</p>
                <p className="text-sm text-muted-foreground mt-1 font-medium">
                  A family law attorney can guide you through court filings.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CourtFilingPage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer>
          <CourtFilingContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
