"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, CalendarCheck, DollarSign, MessageSquare, XCircle, Folder, Package, Bot, Search, ChevronLeft, Plus, Download, Shield, CheckCircle, X } from "lucide-react";
import { useCourtAuth } from "../../../layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Report {
  id: string;
  case_id: string;
  generated_by: string;
  report_number: string;
  report_type: string;
  title: string;
  date_range_start: string;
  date_range_end: string;
  sections_included: string[];
  page_count: number;
  content_hash: string;
  storage_key?: string;
  download_url?: string;
  download_count: number;
  purpose?: string;
  generated_at: string;
  expires_at?: string;
  is_expired: boolean;
}

interface PredefinedReportType {
  id: string;
  name: string;
  description: string;
  sections_included: string[];
  default_date_range_days: number;
  icon: string;
  color: string;
  requires_date_range: boolean;
}

const REPORT_ICONS: Record<string, React.ReactNode> = {
  "calendar-check": <CalendarCheck className="h-5 w-5" aria-hidden="true" />,
  "dollar-sign": <DollarSign className="h-5 w-5" aria-hidden="true" />,
  "message-square": <MessageSquare className="h-5 w-5" aria-hidden="true" />,
  "x-circle": <XCircle className="h-5 w-5" aria-hidden="true" />,
  "folder": <Folder className="h-5 w-5" aria-hidden="true" />,
  "package": <Package className="h-5 w-5" aria-hidden="true" />,
  "bot": <Bot className="h-5 w-5" aria-hidden="true" />,
  "search": <Search className="h-5 w-5" aria-hidden="true" />,
  "file-text": <FileText className="h-5 w-5" aria-hidden="true" />,
};

const REPORT_COLORS: Record<string, string> = {
  "green": "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle hover:bg-cg-sage-subtle",
  "blue": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle hover:bg-cg-slate-subtle",
  "purple": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle hover:bg-cg-slate-subtle",
  "red": "bg-cg-error-subtle text-cg-error-dark border-cg-error-subtle hover:bg-cg-error-subtle",
  "indigo": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle hover:bg-cg-slate-subtle",
  "amber": "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle hover:bg-cg-amber-subtle",
  "teal": "bg-cg-sage-subtle text-cg-sage-dark border-border hover:bg-teal-200",
  "gray": "bg-muted text-foreground border-border hover:bg-muted",
};

// Fallback types if API unavailable
const FALLBACK_REPORT_TYPES = [
  {
    id: "communication_summary",
    label: "Communication Summary",
    icon: "💬",
    description: "Message volume, ARIA interventions, tone trends",
  },
  {
    id: "compliance_report",
    label: "Compliance Report",
    icon: "✅",
    description: "Exchange attendance, on-time rates, missed events",
  },
  {
    id: "financial_summary",
    label: "Financial Summary",
    icon: "💰",
    description: "Payments, expenses, outstanding balances",
  },
  {
    id: "timeline_export",
    label: "Timeline Export",
    icon: "📅",
    description: "Chronological event log for investigation",
  },
  {
    id: "full_court_package",
    label: "Full Court Package",
    icon: "📦",
    description: "Complete evidence package for hearings",
  },
];

export default function ReportsPage() {
  const params = useParams();
  const router = useRouter();
  const { professional, token, isLoading } = useCourtAuth();
  const [reports, setReports] = useState<Report[]>([]);
  const [reportTypes, setReportTypes] = useState<PredefinedReportType[]>([]);
  const [isLoadingReports, setIsLoadingReports] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [showQuickSelect, setShowQuickSelect] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<PredefinedReportType | null>(null);
  const [selectedType, setSelectedType] = useState("");
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [purpose, setPurpose] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifyNumber, setVerifyNumber] = useState("");
  const [verifyResult, setVerifyResult] = useState<{ is_valid: boolean; message: string } | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const caseId = params.id as string;

  useEffect(() => {
    if (!isLoading && !professional) {
      router.push("/court-portal/login");
    }
  }, [professional, isLoading, router]);

  const loadReportTypes = async () => {
    try {
      const response = await fetch(`${API_BASE}/court/templates/reports`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) {
        const data = await response.json();
        setReportTypes(data.report_types || []);
      }
    } catch (err) {
      console.error("Failed to load report types:", err);
    }
  };

  const applyReportTemplate = (template: PredefinedReportType) => {
    setSelectedTemplate(template);
    setSelectedType(template.id);

    // Calculate default date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - template.default_date_range_days);

    setDateEnd(endDate.toISOString().split('T')[0]);
    setDateStart(startDate.toISOString().split('T')[0]);

    setShowQuickSelect(false);
    setShowGenerator(true);
  };

  const loadReports = async () => {
    try {
      const response = await fetch(`${API_BASE}/court/reports/case/${caseId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) {
        const data = await response.json();
        setReports(data);
      } else {
        const errorData = await response.json();
        setError(errorData.detail || "We couldn't load reports. Try again.");
      }
    } catch (err) {
      setError("We couldn't load reports. Try again.");
    } finally {
      setIsLoadingReports(false);
    }
  };

  useEffect(() => {
    if (professional && caseId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader only sets state after its first await
      loadReports();
      loadReportTypes();
    }
  }, [professional, caseId]);

  if (isLoading || !professional) {
    return (
      <div className="flex items-center justify-center h-64">
        <div role="status" className="text-muted-foreground">Loading reports…</div>
      </div>
    );
  }

  const handleGenerate = async () => {
    if (!selectedType || !dateStart || !dateEnd) return;

    setIsGenerating(true);
    setError(null);

    // Get title and sections from template or fallback
    let title = "Report";
    let sections = ["agreement", "compliance", "schedule", "messages"];

    if (selectedTemplate) {
      title = selectedTemplate.name;
      sections = selectedTemplate.sections_included;
    } else {
      const apiType = reportTypes.find((t) => t.id === selectedType);
      const fallbackType = FALLBACK_REPORT_TYPES.find((t) => t.id === selectedType);
      if (apiType) {
        title = apiType.name;
        sections = apiType.sections_included;
      } else if (fallbackType) {
        title = fallbackType.label;
      }
    }

    try {
      const response = await fetch(`${API_BASE}/court/reports/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          case_id: caseId,
          report_type: selectedType,
          title: title,
          date_range_start: dateStart,
          date_range_end: dateEnd,
          sections_included: sections,
          purpose: purpose || undefined,
        }),
      });

      if (response.ok) {
        const newReport = await response.json();
        setReports([newReport, ...reports]);
        setShowGenerator(false);
        setSelectedType("");
        setDateStart("");
        setDateEnd("");
        setPurpose("");
        setSelectedTemplate(null);
      } else {
        const errorData = await response.json();
        setError(errorData.detail || "We couldn't generate report. Try again.");
      }
    } catch (err) {
      setError("We couldn't generate report. Try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async (reportId: string) => {
    try {
      // Record the download
      await fetch(`${API_BASE}/court/reports/${reportId}/download`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      // Refresh reports to update download count
      setIsLoadingReports(true); setError(null);
      loadReports();

      // In a real implementation, this would trigger the actual file download
      alert("Download initiated. In production, this would download the PDF file.");
    } catch (err) {
      console.error("Download error:", err);
    }
  };

  const handleVerify = async () => {
    if (!verifyNumber) return;

    setIsVerifying(true);
    setVerifyResult(null);

    try {
      const response = await fetch(`${API_BASE}/court/reports/verify/${verifyNumber}`);
      if (response.ok) {
        const data = await response.json();
        setVerifyResult({
          is_valid: data.is_valid,
          message: data.is_valid
            ? `Report verified! Generated on ${new Date(data.generated_at).toLocaleDateString()} by ${data.generated_by}`
            : "Report could not be verified",
        });
      } else {
        setVerifyResult({ is_valid: false, message: "Report not found in system" });
      }
    } catch (err) {
      setVerifyResult({ is_valid: false, message: "Verification failed" });
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center space-x-3">
            <Link
              href={`/court-portal/cases/${params.id}`}
              className="text-muted-foreground hover:text-slate-700"
            >
              ← Back to Case
            </Link>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-2">Investigation Reports</h1>
          <p className="text-slate-600">
            Generate court-ready evidence packages
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setShowQuickSelect(true);
              setShowGenerator(false);
            }}
          >
            <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
            Quick Select
          </Button>
          <Button onClick={() => {
            setSelectedTemplate(null);
            setSelectedType("");
            setDateStart("");
            setDateEnd("");
            setShowQuickSelect(false);
            setShowGenerator(true);
          }}>
            <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
            Custom Report
          </Button>
        </div>
      </div>

      {/* Quick Select Template Selector */}
      {showQuickSelect && (
        <Card className="border-2 border-cg-slate-subtle bg-cg-slate-subtle/50">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                  Quick Select Report
                </CardTitle>
                <CardDescription>
                  Choose a predefined report type with optimized settings
                </CardDescription>
              </div>
              <Button aria-label="Close"
                variant="ghost"
                size="sm"
                onClick={() => setShowQuickSelect(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {reportTypes.length > 0 ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
                {reportTypes.map((template) => (
                  <div
                    key={template.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    onClick={() => applyReportTemplate(template)}
                    className={`p-4 border-2 rounded-lg cursor-pointer transition-all hover:border-cg-slate ${REPORT_COLORS[template.color] || REPORT_COLORS.indigo} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      {REPORT_ICONS[template.icon] || <FileText className="h-5 w-5" aria-hidden="true" />}
                      <span className="font-semibold text-sm">{template.name}</span>
                    </div>
                    <p className="text-xs opacity-80 mb-2">{template.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      <Badge variant="secondary" className="text-xs">
                        {template.default_date_range_days} days
                      </Badge>
                      <Badge variant="secondary" className="text-xs">
                        {template.sections_included.length} sections
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                {FALLBACK_REPORT_TYPES.map((type) => (
                  <div
                    key={type.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    onClick={() => {
                      setSelectedType(type.id);
                      setShowQuickSelect(false);
                      setShowGenerator(true);
                    }}
                    className="p-4 border-2 rounded-lg cursor-pointer transition-all hover:border-cg-slate bg-white border-slate-200 hover:border-cg-slate-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xl">{type.icon}</span>
                      <span className="font-semibold text-sm">{type.label}</span>
                    </div>
                    <p className="text-xs text-slate-600">{type.description}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Report Generator */}
      {showGenerator && (
        <Card className="border-2 border-cg-slate-subtle bg-cg-slate-subtle">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {selectedTemplate ? (
                    <>
                      {REPORT_ICONS[selectedTemplate.icon] || <FileText className="h-5 w-5" aria-hidden="true" />}
                      {selectedTemplate.name}
                    </>
                  ) : (
                    "Generate Custom Report"
                  )}
                </CardTitle>
                <CardDescription>
                  {selectedTemplate
                    ? selectedTemplate.description
                    : "Select report type and date range"}
                </CardDescription>
              </div>
              <Button aria-label="Close"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowGenerator(false);
                  setSelectedTemplate(null);
                }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {selectedTemplate && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge className={REPORT_COLORS[selectedTemplate.color] || ""}>
                  Template Applied
                </Badge>
                <Badge variant="outline">
                  {selectedTemplate.default_date_range_days} day range
                </Badge>
                <Badge variant="outline">
                  {selectedTemplate.sections_included.length} sections included
                </Badge>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Report Type - only show if no template selected */}
            {!selectedTemplate && (
              <div className="space-y-3">
                <Label>Report Type</Label>
                <div className="grid md:grid-cols-2 gap-3">
                  {(reportTypes.length > 0 ? reportTypes : FALLBACK_REPORT_TYPES.map(t => ({
                    id: t.id,
                    name: t.label,
                    description: t.description,
                    icon: "file-text",
                    color: "gray",
                    sections_included: [],
                    default_date_range_days: 30,
                    requires_date_range: true
                  }))).map((type) => (
                    <div
                      key={type.id}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                      onClick={() => setSelectedType(type.id)}
                      className={`p-3 border rounded-lg cursor-pointer transition ${
                        selectedType === type.id
                          ? "border-cg-slate bg-cg-slate-subtle"
                          : "border-slate-200 bg-white hover:border-cg-slate-light"
                      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage`}
                    >
                      <div className="flex items-center space-x-2">
                        {REPORT_ICONS[type.icon] || <FileText className="h-5 w-5" aria-hidden="true" />}
                        <span className="font-medium text-slate-900">{type.name}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{type.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Date Range */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="cp-cases-reports-start-date">Start Date</Label>
                <Input id="cp-cases-reports-start-date"
                  type="date"
                  value={dateStart}
                  onChange={(e) => setDateStart(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cp-cases-reports-end-date">End Date</Label>
                <Input id="cp-cases-reports-end-date"
                  type="date"
                  value={dateEnd}
                  onChange={(e) => setDateEnd(e.target.value)}
                />
              </div>
            </div>

            {/* Purpose */}
            <div className="space-y-2">
              <Label htmlFor="cp-cases-reports-purpose">Purpose (optional)</Label>
              <Input id="cp-cases-reports-purpose"
                placeholder="e.g., Prepared for hearing on January 15, 2026"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              />
            </div>

            {/* Actions */}
            <div className="flex space-x-3">
              <Button
                variant="outline"
                onClick={() => setShowGenerator(false)}
                disabled={isGenerating}
              >
                Cancel
              </Button>
              <Button
                onClick={handleGenerate}
                disabled={!selectedType || !dateStart || !dateEnd || isGenerating}
              >
                {isGenerating ? "Generating..." : "Generate Report"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Error Display */}
      {error && (
        <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle text-cg-error-dark px-4 py-3 rounded">
          {error}
        </div>
      )}

      {/* Reports List */}
      <Card>
        <CardHeader>
          <CardTitle>Generated Reports</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoadingReports ? (
            <div className="text-center py-8 text-muted-foreground">
              Loading reports...
            </div>
          ) : reports.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <span className="text-4xl">📄</span>
              <p className="mt-4">No reports generated yet</p>
              <p className="text-sm mt-2">Generate your first report to create court-ready evidence packages</p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const apiType = reportTypes.find((t) => t.id === report.report_type);
                const fallbackType = FALLBACK_REPORT_TYPES.find((t) => t.id === report.report_type);
                const reportIcon = apiType?.icon || "file-text";
                const reportColor = apiType?.color || "gray";

                return (
                <div
                  key={report.id}
                  className={`border rounded-lg p-4 hover:bg-slate-50 transition ${report.is_expired ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className={`p-1.5 rounded ${REPORT_COLORS[reportColor]?.split(' ')[0] || 'bg-muted'}`}>
                          {REPORT_ICONS[reportIcon] || <FileText className="h-4 w-4" aria-hidden="true" />}
                        </span>
                        <h3 className="font-semibold text-slate-900">{report.title}</h3>
                        {report.is_expired && (
                          <Badge variant="error" className="text-xs">Expired</Badge>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">
                        {report.report_number} | {report.date_range_start} to {report.date_range_end}
                      </div>
                      <div className="flex items-center space-x-4 mt-2 text-xs text-muted-foreground">
                        <span>{report.page_count} pages</span>
                        <span>Downloaded {report.download_count} times</span>
                        <span>Generated {new Date(report.generated_at).toLocaleDateString()}</span>
                      </div>
                      {report.content_hash && (
                        <div className="mt-2 text-xs text-slate-400 font-mono">
                          SHA-256: {report.content_hash.slice(0, 16)}...
                        </div>
                      )}
                    </div>
                    <div className="flex space-x-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setVerifyNumber(report.report_number);
                          handleVerify();
                        }}
                      >
                        Verify
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleDownload(report.id)}
                        disabled={report.is_expired}
                      >
                        Download
                      </Button>
                    </div>
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Verify Report Section */}
      <Card>
        <CardHeader>
          <CardTitle>Verify Report</CardTitle>
          <CardDescription>Check authenticity of a report by its number</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3">
            <Input
              aria-label="Report number"
              placeholder="Enter report number (e.g., RPT-20251230-A7B2)"
              value={verifyNumber}
              onChange={(e) => setVerifyNumber(e.target.value)}
              className="flex-1"
            />
            <Button onClick={handleVerify} disabled={!verifyNumber || isVerifying}>
              {isVerifying ? "Verifying..." : "Verify"}
            </Button>
          </div>
          {verifyResult && (
            <div className={`mt-3 p-3 rounded ${verifyResult.is_valid ? 'bg-cg-sage-subtle text-cg-sage-dark' : 'bg-cg-error-subtle text-cg-error-dark'}`}>
              <div className="flex items-center gap-2">
                <span>{verifyResult.is_valid ? '✅' : '❌'}</span>
                <span>{verifyResult.message}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Report Info */}
      <Card className="bg-slate-50">
        <CardContent className="p-4">
          <div className="grid md:grid-cols-3 gap-4 text-sm">
            <div className="flex items-start space-x-2">
              <span>🔒</span>
              <div>
                <p className="font-medium text-slate-700">SHA-256 Verified</p>
                <p className="text-muted-foreground text-xs">Each report includes integrity hash</p>
              </div>
            </div>
            <div className="flex items-start space-x-2">
              <span>🏷️</span>
              <div>
                <p className="font-medium text-slate-700">Watermarked</p>
                <p className="text-muted-foreground text-xs">Your identity on every page</p>
              </div>
            </div>
            <div className="flex items-start space-x-2">
              <span>✅</span>
              <div>
                <p className="font-medium text-slate-700">Court-Ready</p>
                <p className="text-muted-foreground text-xs">Formatted for legal proceedings</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
