'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { familyFilesAPI, exportsAPI, FamilyFile, getAccessToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  FileText,
  Download,
  Calendar,
  MessageSquare,
  DollarSign,
  Clock,
  Shield,
  Loader2,
  CheckCircle,
  ExternalLink,
  AlertTriangle,
  Scale,
  FileCheck,
  Gavel,
  ClipboardList,
  Lock,
  Users,
} from 'lucide-react';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { LockedFeatureCard } from '@/components/locked-feature-card';
import { TierBadge } from '@/components/tier-badge';

/**
 * Parent Reports Settings Page
 *
 * Design: Two sections - Self-service reports and Professional investigation reports
 * Philosophy: "Give parents the documentation they need for their family's journey."
 */

// Self-service report types
// reportType maps to the new parent-reports API endpoint
const selfServiceReports = [
  {
    id: 'custody_time_report',
    title: 'Custody time report',
    description: 'Parenting time split, handoff on-time record, and custody statistics in a branded PDF.',
    icon: Clock,
    reportType: 'custody_time', // New branded report
    sections: ['parenting_time', 'compliance_summary'],
  },
  {
    id: 'communication_summary',
    title: 'Communication summary',
    description: 'Export of all messages exchanged, including ARIA intervention suggestions and response times.',
    icon: MessageSquare,
    reportType: 'communication', // not generated yet (see the error below)
    sections: ['communication_compliance', 'intervention_log'],
  },
  {
    id: 'expense_summary',
    title: 'Expense summary',
    description: 'Complete record of shared expenses, payment history, and financial compliance.',
    icon: DollarSign,
    reportType: 'expense', // not generated yet (see the error below)
    sections: ['financial_compliance'],
  },
  {
    id: 'schedule_history',
    title: 'Schedule and events history',
    description: 'Calendar events, handoffs, and schedule changes.',
    icon: Calendar,
    reportType: 'schedule',
    sections: ['parenting_time', 'agreement_overview'],
  },
  {
    id: 'kidspace_communication',
    title: 'KidSpace communication report',
    description: 'Summary of KidSpace sessions, circle contact activity, schedule compliance, and ARIA flags.',
    icon: Users,
    reportType: 'kidspace_communication',
    sections: ['kidspace_sessions', 'circle_activity'],
  },
];

// Professional investigation reports
const professionalReports = [
  {
    id: 'court_investigation_package',
    title: 'Court investigation package',
    description: 'Comprehensive documentation package with all records, compliance metrics, and chain of custody verification, in a clear, printable format with SHA-256 integrity hashes.',
    price: 149,
    icon: Gavel,
    features: [
      'Complete message history with context',
      'Full handoff records with GPS check-ins',
      'Financial compliance documentation',
      'ARIA intervention analysis',
      'Notarized chain of custody certificate',
      'Expert summary and findings',
    ],
  },
  {
    id: 'communication_analysis',
    title: 'Communication analysis report',
    description: 'In-depth analysis of communication patterns, tone assessment, and ARIA intervention outcomes.',
    price: 79,
    icon: MessageSquare,
    features: [
      'Message sentiment analysis',
      'Response time patterns',
      'ARIA intervention breakdown',
      'Communication compliance score',
      'Recommendations summary',
    ],
  },
  {
    id: 'financial_compliance_report',
    title: 'Financial compliance report',
    description: 'Detailed expense tracking, payment history, and shared-expense compliance analysis.',
    price: 79,
    icon: DollarSign,
    features: [
      'Complete expense history',
      'Payment tracking with timestamps',
      'Outstanding balance analysis',
      'Compliance percentage calculations',
      'Supporting documentation',
    ],
  },
  {
    id: 'custody_compliance_report',
    title: 'Custody compliance report',
    description: 'Handoff-by-handoff analysis with GPS check-in data and timeliness metrics.',
    price: 99,
    icon: ClipboardList,
    features: [
      'Handoff history with GPS coordinates',
      'Check-in/check-out timestamps',
      'Compliance scoring by parent',
      'Pattern analysis',
      'Visual timeline',
    ],
  },
  {
    id: 'kidspace_court_communication',
    title: 'KidSpace court communication report',
    description: 'Detailed KidSpace communication analysis with full session logs, ARIA flags, and SHA-256 verification.',
    price: 79,
    icon: Users,
    features: [
      'Complete session-by-session detail with timestamps',
      'Full message log with ARIA analysis',
      'Circle contact permission audit trail',
      'Communication schedule compliance',
      'SHA-256 integrity verification',
    ],
  },
];

export default function ReportsSettingsPage() {
  const { user } = useAuth();
  const [familyFiles, setFamilyFiles] = useState<FamilyFile[]>([]);
  const [selectedFamilyFile, setSelectedFamilyFile] = useState<string>('');
  const { hasAccess: hasPdfAccess, isLoading: featureLoading } = useFeatureGate('exports_pdf', {
    familyFileId: selectedFamilyFile || null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [generatingReport, setGeneratingReport] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Professional report request state
  const [requestingReport, setRequestingReport] = useState<string | null>(null);
  const [requestFormData, setRequestFormData] = useState({
    description: '',
    urgency: 'standard',
    dateRangeStart: '',
    dateRangeEnd: '',
  });
  const [showRequestForm, setShowRequestForm] = useState<string | null>(null);

  // Load family files on mount
  useEffect(() => {
    const loadFamilyFiles = async () => {
      try {
        setIsLoading(true);
        const response = await familyFilesAPI.list();
        setFamilyFiles(response.items || []);
        if (response.items?.length > 0) {
          setSelectedFamilyFile(response.items[0].id);
        }
      } catch (err) {
        console.error('Failed to load family files:', err);
        setError("We couldn't load your family files. Refresh the page to try again.");
      } finally {
        setIsLoading(false);
      }
    };

    loadFamilyFiles();
  }, []);

  // Generate self-service report
  const handleGenerateReport = async (reportId: string, reportType: string) => {
    if (!selectedFamilyFile) {
      setError('Choose a family file first.');
      return;
    }

    setGeneratingReport(reportId);
    setError(null);

    try {
      // Calculate date range (last 30 days)
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const dateStart = thirtyDaysAgo.toISOString().split('T')[0];
      const dateEnd = new Date().toISOString().split('T')[0];

      // Use new parent-reports API for branded reports
      const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await fetch(
        `${apiBase}/api/v1/parent-reports/generate/${reportType}?family_file_id=${selectedFamilyFile}&date_start=${dateStart}&date_end=${dateEnd}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${getAccessToken()}`,
          },
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 501) {
          throw new Error("This report isn't available yet. Check back soon.");
        }
        throw new Error(errorData.detail || "We couldn't create this report. Try again.");
      }

      // Download the PDF directly
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CommonGround-${reportId}-${dateEnd}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setShowSuccess(reportId);
      setTimeout(() => setShowSuccess(null), 5000);
    } catch (err: unknown) {
      console.error('Failed to generate report:', err);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't create this report. Try again."
      );
    } finally {
      setGeneratingReport(null);
    }
  };

  // Request professional report
  const handleRequestProfessionalReport = async (reportId: string, price: number) => {
    if (!selectedFamilyFile) {
      setError('Choose a family file first.');
      return;
    }

    setRequestingReport(reportId);
    setError(null);

    try {
      // Send request to backend (will email CommonGround and create Stripe checkout)
      const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await fetch(
        `${apiBase}/api/v1/reports/request-professional`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify({
            family_file_id: selectedFamilyFile,
            report_type: reportId,
            description: requestFormData.description,
            urgency: requestFormData.urgency,
            date_range_start: requestFormData.dateRangeStart || undefined,
            date_range_end: requestFormData.dateRangeEnd || undefined,
            price_cents: price * 100,
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "We couldn't send your request. Try again.");
      }

      const data = await response.json();

      // If there's a Stripe checkout URL, redirect
      if (data.checkout_url) {
        window.location.assign(data.checkout_url);
      } else {
        setShowSuccess(reportId);
        setShowRequestForm(null);
        setRequestFormData({
          description: '',
          urgency: 'standard',
          dateRangeStart: '',
          dateRangeEnd: '',
        });
        setTimeout(() => setShowSuccess(null), 5000);
      }
    } catch (err: unknown) {
      console.error('Failed to request report:', err);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't send your request. Try again."
      );
    } finally {
      setRequestingReport(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" aria-hidden="true" />
          <p className="mt-4 text-muted-foreground font-medium" role="status">Loading your reports…</p>
        </div>
      </div>
    );
  }

  // Feature gate - PDF reports require Plus tier
  if (!featureLoading && !hasPdfAccess) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <FileText className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
          <div>
            <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              Reports and documentation
            </h2>
            <p className="text-sm text-muted-foreground">Download PDF reports and documentation</p>
          </div>
        </div>
        <LockedFeatureCard
          feature="exports_pdf"
          title="PDF reports"
          description="Download PDF reports of custody time, messages, expenses, and schedule history. PDF exports are part of Plus. Detailed case reports are part of Complete."
          icon={FileText}
          requiredTier="plus"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header - matches app design system */}
      <div className="flex items-center gap-3">
        <FileText className="w-6 h-6 text-[var(--portal-primary)]" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Reports and documentation
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            Generate reports and request professional documentation for legal proceedings
          </p>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <Alert variant="destructive" role="alert" className="rounded-2xl">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Family File Selector */}
      {familyFiles.length > 0 && (
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle id="report-family-file-label" className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              <FileCheck className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
              Choose a family file
            </CardTitle>
          </CardHeader>
          <CardContent>
            <select
              aria-labelledby="report-family-file-label"
              value={selectedFamilyFile}
              onChange={(e) => setSelectedFamilyFile(e.target.value)}
              className="flex h-11 w-full max-w-md rounded-lg border-2 border-border bg-card px-3 py-2 text-sm font-medium ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
            >
              {familyFiles.map((ff) => (
                <option key={ff.id} value={ff.id}>
                  {ff.title}
                </option>
              ))}
            </select>
          </CardContent>
        </Card>
      )}

      {familyFiles.length === 0 && (
        <Alert className="rounded-2xl">
          <AlertDescription className="font-medium">
            You don&apos;t have any family files yet. Once you create or join one, its reports show up here.
          </AlertDescription>
        </Alert>
      )}

      {/* Self-Service Reports Section */}
      <div>
        <div className="flex items-center gap-3 mb-4">
          <Download className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
          <h3 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Self-service reports
          </h3>
          <span className="text-xs bg-cg-sage/10 text-cg-sage-dark font-bold px-3 py-1 rounded-full">
            Free
          </span>
        </div>
        <p className="text-sm text-muted-foreground font-medium mb-4">
          Download PDF reports instantly. Data from the last 30 days.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          {selfServiceReports.map((report) => {
            const Icon = report.icon;
            const isGenerating = generatingReport === report.id;
            const isSuccess = showSuccess === report.id;

            return (
              <Card key={report.id} className="relative border-2 border-border rounded-2xl hover:border-[var(--portal-primary)]/30 transition-all duration-300">
                {isSuccess && (
                  <div className="absolute inset-0 bg-cg-sage/10 rounded-2xl flex items-center justify-center z-10">
                    <div className="bg-card border-2 border-border rounded-2xl p-4 flex items-center gap-2" role="status">
                      <CheckCircle className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                      <span className="font-bold text-cg-sage-dark">Report downloaded</span>
                    </div>
                  </div>
                )}
                <CardHeader className="pb-4">
                  <CardTitle className="text-lg flex items-center gap-3 font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
                    <Icon className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                    {report.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-2">
                  <p className="text-sm text-muted-foreground font-medium">
                    {report.description}
                  </p>
                </CardContent>
                <CardFooter>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleGenerateReport(report.id, report.reportType)}
                    disabled={isGenerating || !selectedFamilyFile}
                    className="w-full border-2"
                    aria-label={isGenerating ? undefined : `Download ${report.title} PDF`}
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                        Creating report…
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                        Download PDF
                      </>
                    )}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Divider */}
      <div className="border-t border-border my-8" />

      {/* Professional Reports Section */}
      <div>
        <div className="flex items-center gap-3 mb-4">
          <Scale className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
          <h3 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Professional investigation reports
          </h3>
        </div>
        <p className="text-sm text-muted-foreground font-medium mb-2">
          Organized documentation prepared by our team. Includes expert analysis, chain of custody verification, and branded formatting.
        </p>
        <p className="text-sm text-muted-foreground font-medium mb-4">
          Reports are usually delivered within 3–5 business days. Rush delivery is available.
        </p>

        <div className="grid gap-4">
          {professionalReports.map((report) => {
            const Icon = report.icon;
            const isRequesting = requestingReport === report.id;
            const isSuccess = showSuccess === report.id;
            const showForm = showRequestForm === report.id;

            return (
              <Card key={report.id} className="relative border-2 border-border rounded-2xl hover:border-cg-amber-dark/30 transition-all duration-300">
                {isSuccess && (
                  <div className="absolute inset-0 bg-cg-sage/10 rounded-2xl flex items-center justify-center z-10">
                    <div className="bg-card border-2 border-border rounded-2xl p-4 flex items-center gap-2" role="status">
                      <CheckCircle className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                      <span className="font-bold text-cg-sage-dark">Request sent</span>
                    </div>
                  </div>
                )}
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3">
                      <Icon className="h-6 w-6 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
                      <div>
                        <CardTitle className="text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
                          {report.title}
                        </CardTitle>
                        <CardDescription className="mt-1 font-medium">
                          {report.description}
                        </CardDescription>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-bold text-foreground">
                        ${report.price}
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    <p className="text-sm font-bold text-foreground">Includes:</p>
                    <ul className="grid gap-2 text-sm text-muted-foreground">
                      {report.features.map((feature, idx) => (
                        <li key={idx} className="flex items-center gap-2 font-medium">
                          <CheckCircle className="h-4 w-4 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Request Form */}
                  {showForm && (
                    <div className="mt-4 pt-4 border-t border-border space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor={`description-${report.id}`}>
                          What do you need this report for?
                        </Label>
                        <Textarea
                          id={`description-${report.id}`}
                          placeholder="Describe your situation and the documentation you need"
                          value={requestFormData.description}
                          onChange={(e) =>
                            setRequestFormData((prev) => ({
                              ...prev,
                              description: e.target.value,
                            }))
                          }
                          rows={3}
                        />
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor={`dateStart-${report.id}`}>
                            Start date (optional)
                          </Label>
                          <Input
                            id={`dateStart-${report.id}`}
                            type="date"
                            value={requestFormData.dateRangeStart}
                            onChange={(e) =>
                              setRequestFormData((prev) => ({
                                ...prev,
                                dateRangeStart: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor={`dateEnd-${report.id}`}>
                            End date (optional)
                          </Label>
                          <Input
                            id={`dateEnd-${report.id}`}
                            type="date"
                            value={requestFormData.dateRangeEnd}
                            onChange={(e) =>
                              setRequestFormData((prev) => ({
                                ...prev,
                                dateRangeEnd: e.target.value,
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`urgency-${report.id}`}>Delivery speed</Label>
                        <select
                          id={`urgency-${report.id}`}
                          value={requestFormData.urgency}
                          onChange={(e) =>
                            setRequestFormData((prev) => ({
                              ...prev,
                              urgency: e.target.value,
                            }))
                          }
                          className="flex h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                        >
                          <option value="standard">Standard (3-5 business days)</option>
                          <option value="rush">Rush (+$50, 1-2 business days)</option>
                          <option value="urgent">Urgent (+$100, 24 hours)</option>
                        </select>
                      </div>

                      <div className="flex gap-2 pt-2">
                        <Button
                          variant="outline"
                          onClick={() => setShowRequestForm(null)}
                          className="flex-1"
                        >
                          Cancel request
                        </Button>
                        <Button
                          onClick={() => {
                            const extraCharge =
                              requestFormData.urgency === 'rush'
                                ? 50
                                : requestFormData.urgency === 'urgent'
                                  ? 100
                                  : 0;
                            handleRequestProfessionalReport(
                              report.id,
                              report.price + extraCharge
                            );
                          }}
                          disabled={isRequesting || !selectedFamilyFile}
                          className="flex-1 bg-cg-amber hover:bg-cg-amber/90"
                        >
                          {isRequesting ? (
                            <>
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                              Starting checkout…
                            </>
                          ) : (
                            <>
                              Continue to payment
                              <ExternalLink className="h-4 w-4 ml-2" aria-hidden="true" />
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
                {!showForm && (
                  <CardFooter>
                    <Button
                      onClick={() => setShowRequestForm(report.id)}
                      disabled={!selectedFamilyFile}
                      className="w-full bg-cg-amber hover:bg-cg-amber/90"
                    >
                      Request this report
                    </Button>
                  </CardFooter>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      {/* Help Section */}
      <Card className="bg-muted border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg flex items-center gap-3 font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            <Shield className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
            About our reports
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground font-medium">
          <p>
            <strong className="text-foreground">Self-service reports</strong> are generated automatically from your CommonGround data.
            They work well for personal records, attorney meetings, or mediation sessions.
          </p>
          <p>
            <strong className="text-foreground">Professional investigation reports</strong> are prepared by our documentation team.
            They include expert analysis, are formatted for court submission, and come with a
            chain of custody certificate verifying data integrity.
          </p>
          <p>
            All reports use SHA-256 cryptographic hashing to ensure document integrity.
            Professional reports can be independently verified using the export number at{' '}
            <a
              href="/verify"
              className="text-[var(--portal-primary)] hover:underline font-bold"
              target="_blank"
              rel="noopener noreferrer"
            >
              find-commonground.com/verify
            </a>
          </p>
          <p>
            Questions? Contact us at{' '}
            <a
              href="mailto:reports@find-commonground.com"
              className="text-[var(--portal-primary)] hover:underline font-bold"
            >
              reports@find-commonground.com
            </a>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
