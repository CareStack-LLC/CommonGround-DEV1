'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { ExportWizard } from '@/components/case-export';
import { casesAPI, Case } from '@/lib/api';

function NewExportPageContent() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;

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
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <p className="text-cg-error-dark mb-4" role="alert">{error || "We couldn't find this case. Go back to your cases and pick it again."}</p>
          <Link href="/cases" className="inline-flex min-h-11 items-center text-cg-slate hover:underline">
            Back to cases
          </Link>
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
            <Link href={`/cases/${caseId}/exports`} className="hover:text-cg-slate">Court-ready exports</Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">New</span>
          </nav>
          <h1 className="text-2xl font-bold text-foreground">Create an export</h1>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-8">
        <ExportWizard
          caseId={caseId}
          caseName={caseData.case_name}
          onSuccess={() => router.push(`/cases/${caseId}/exports`)}
          onCancel={() => router.push(`/cases/${caseId}/exports`)}
        />
      </div>
    </div>
  );
}

export default function NewExportPage() {
  return (
    <ProtectedRoute>
      <NewExportPageContent />
    </ProtectedRoute>
  );
}
