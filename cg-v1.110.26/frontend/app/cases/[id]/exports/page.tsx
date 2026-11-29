'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ExportList } from '@/components/case-export';
import { casesAPI, Case } from '@/lib/api';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { LockedFeatureCard } from '@/components/locked-feature-card';
import { FileText } from 'lucide-react';

function ExportsPageContent() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;

  // Feature gate for court reporting
  const { hasAccess: hasCourtAccess, isLoading: featureLoading } = useFeatureGate('court_reporting');

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadCase = async () => {
      try {
        setIsLoading(true);
        const data = await casesAPI.get(caseId);
        setCaseData(data);
      } catch (err: unknown) {
        console.error('Failed to load case:', err);
        setError("We couldn't load this case. Check your connection and try again.");
      } finally {
        setIsLoading(false);
      }
    };

    loadCase();
  }, [caseId]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3" role="status">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cg-slate" aria-hidden="true" />
        <p className="text-muted-foreground">Loading your case…</p>
      </div>
    );
  }

  if (error || !caseData) {
    return (
      <div className="min-h-screen bg-background p-8">
        <Card className="max-w-lg mx-auto bg-cg-error-subtle border-cg-error-subtle">
          <CardContent className="pt-6">
            <p className="text-cg-error-dark" role="alert">{error || "We couldn't find this case. Go back to your cases and pick it again."}</p>
            <Button variant="outline" onClick={() => router.push('/cases')} className="mt-4">
              Back to cases
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Feature gate - Court exports require Complete tier
  if (!featureLoading && !hasCourtAccess) {
    return (
      <div className="min-h-screen bg-background p-8">
        <div className="max-w-2xl mx-auto">
          <div className="mb-6">
            <Link href={`/cases/${caseId}`} className="text-sm text-muted-foreground hover:text-cg-slate">
              <span aria-hidden="true">← </span>Back to {caseData.case_name}
            </Link>
          </div>
          <LockedFeatureCard
            feature="court_reporting"
            title="Court-ready exports"
            description="Generate comprehensive court documentation packages with SHA-256 integrity verification, chain of custody certificates, and professionally formatted evidence bundles. Ready to share with your attorney or the court."
            icon={FileText}
            requiredTier="complete"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link href="/cases" className="hover:text-cg-slate">Cases</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/cases/${caseId}`} className="hover:text-cg-slate">{caseData.case_name}</Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">Court-ready exports</span>
          </nav>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-foreground">Court-ready exports</h1>
              <p className="text-muted-foreground">Court-ready documentation for {caseData.case_name}</p>
            </div>
            <Button onClick={() => router.push(`/cases/${caseId}/exports/new`)}>
              Create export
            </Button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Info Card */}
        <Card className="mb-8 bg-cg-slate-subtle border-cg-slate-subtle">
          <CardContent className="pt-6">
            <h3 className="font-medium text-foreground mb-2">About court-ready exports</h3>
            <p className="text-sm text-cg-slate-dark mb-3">
              Court-ready exports are PDF packages that compile your case records into
              documents anyone can verify. Each export includes:
            </p>
            <ul className="text-sm text-cg-slate-dark space-y-1">
              <li><span aria-hidden="true">&#x2022; </span><strong>Case records:</strong> Agreement terms, compliance metrics, communications</li>
              <li><span aria-hidden="true">&#x2022; </span><strong>SHA-256 verification:</strong> proof the document hasn&apos;t been changed</li>
              <li><span aria-hidden="true">&#x2022; </span><strong>Redaction:</strong> choose how much personal information to hide</li>
              <li><span aria-hidden="true">&#x2022; </span><strong>Neutral presentation:</strong> Facts without interpretation or blame</li>
            </ul>
          </CardContent>
        </Card>

        {/* Export List */}
        <ExportList
          caseId={caseId}
          onCreateNew={() => router.push(`/cases/${caseId}/exports/new`)}
        />
      </div>
    </div>
  );
}

export default function ExportsPage() {
  return (
    <ProtectedRoute>
      <ExportsPageContent />
    </ProtectedRoute>
  );
}
