"use client";

import { useState } from "react";
import {
  FileText,
  Download,
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  Shield,
  AlertCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

interface ComplianceReportGeneratorProps {
  open: boolean;
  onClose: () => void;
  familyFileId: string;
  caseName: string;
  token: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type ReportSection = "exchange" | "support" | "communication" | "messages" | "data";

interface GeneratedReport {
  report_url?: string;
  file_name?: string;
  date_range_start?: string;
  date_range_end?: string;
  sha256_hash?: string;
}

/** Format a YYYY-MM-DD (or ISO) string as a full local date, e.g. "March 4, 2026". */
function formatFullDate(value?: string) {
  if (!value) return "Not recorded";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/** Local calendar date as YYYY-MM-DD. */
function toLocalDateString(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ComplianceReportGenerator({
  open,
  onClose,
  familyFileId,
  caseName,
  token,
}: ComplianceReportGeneratorProps) {
  const [dateRange, setDateRange] = useState("30");
  const [format, setFormat] = useState("pdf");
  const [includeSections, setIncludeSections] = useState<Set<ReportSection>>(
    new Set(["exchange", "support", "communication"])
  );
  const [includeSHA256, setIncludeSHA256] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<GeneratedReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleSection = (section: ReportSection) => {
    setIncludeSections((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(section)) {
        newSet.delete(section);
      } else {
        newSet.add(section);
      }
      return newSet;
    });
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);

    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - parseInt(dateRange));

      const response = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/reports/compliance`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            date_range_start: toLocalDateString(startDate),
            date_range_end: toLocalDateString(new Date()),
            format: format,
            include_exchange: includeSections.has("exchange"),
            include_support: includeSections.has("support"),
            include_communication: includeSections.has("communication"),
            include_messages: includeSections.has("messages"),
            include_raw_data: includeSections.has("data"),
            include_sha256: includeSHA256,
          }),
        }
      );

      if (!response.ok) {
        setError("We couldn't generate this report. Try again in a moment.");
        return;
      }

      const data: GeneratedReport = await response.json();
      setGeneratedReport(data);
    } catch {
      setError("We couldn't generate this report. Check your connection and try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async () => {
    if (!generatedReport?.report_url) return;

    try {
      const response = await fetch(generatedReport.report_url, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        setError("We couldn't download this report. Try again in a moment.");
        return;
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = generatedReport.file_name || `compliance-report-${Date.now()}.${format}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      setError("We couldn't download this report. Check your connection and try again.");
    }
  };

  const handleReset = () => {
    setGeneratedReport(null);
    setError(null);
    setGenerating(false);
    onClose();
  };

  const reportSections = [
    {
      id: "exchange" as ReportSection,
      label: "Handoff compliance",
      description: "On-time, late and missed handoffs",
      icon: <Calendar className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "support" as ReportSection,
      label: "Financial compliance",
      description: "Child support payments, amounts outstanding and disputed amounts",
      icon: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "communication" as ReportSection,
      label: "Communication compliance",
      description: "ARIA interventions and escalations",
      icon: <AlertCircle className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "messages" as ReportSection,
      label: "Message history",
      description: "Flagged messages only, with the original and ARIA-rewritten text",
      icon: <FileText className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "data" as ReportSection,
      label: "Raw data appendix",
      description: "Event logs with timestamps",
      icon: <Shield className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={handleReset}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-semibold text-foreground">
            <FileText className="h-6 w-6 text-cg-amber" aria-hidden="true" />
            Generate compliance report
          </DialogTitle>
          <DialogDescription>
            Create a compliance report for <strong>{caseName}</strong> that can be filed with the court.
          </DialogDescription>
        </DialogHeader>

        {!generatedReport ? (
          <div className="space-y-6">
            {/* Date Range */}
            <div className="space-y-2">
              <Label id="report-date-range-label" htmlFor="report-date-range" className="text-sm font-semibold text-foreground">Date range</Label>
              <Select value={dateRange} onValueChange={setDateRange}>
                <SelectTrigger id="report-date-range" aria-labelledby="report-date-range-label" className="border border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Last 7 days</SelectItem>
                  <SelectItem value="14">Last 14 days</SelectItem>
                  <SelectItem value="30">Last 30 days</SelectItem>
                  <SelectItem value="60">Last 60 days</SelectItem>
                  <SelectItem value="90">Last 90 days</SelectItem>
                  <SelectItem value="180">Last 6 months</SelectItem>
                  <SelectItem value="365">Last year</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Report Sections */}
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-foreground mb-3">Sections to include</legend>
              <div className="space-y-2">
                {reportSections.map((section) => {
                  const checked = includeSections.has(section.id);
                  return (
                    <label
                      key={section.id}
                      htmlFor={`report-section-${section.id}`}
                      className={`flex cursor-pointer items-start gap-3 rounded-[var(--portal-radius-md)] border px-4 py-3 transition-colors ${
                        checked
                          ? "border-cg-amber/40 bg-cg-amber-subtle"
                          : "border-border bg-card hover:border-cg-slate/40"
                      }`}
                    >
                      <input
                        id={`report-section-${section.id}`}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSection(section.id)}
                        aria-describedby={`report-section-${section.id}-desc`}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--cg-sage)]"
                      />
                      <span className="flex-1">
                        <span className="flex items-center gap-2 mb-1">
                          {section.icon}
                          <span className="text-sm font-semibold text-foreground">
                            {section.label}
                          </span>
                        </span>
                        <span
                          id={`report-section-${section.id}-desc`}
                          className="block text-sm text-muted-foreground"
                        >
                          {section.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Format */}
            <div className="space-y-2">
              <Label id="report-format-label" htmlFor="report-format" className="text-sm font-semibold text-foreground">File format</Label>
              <Select value={format} onValueChange={setFormat}>
                <SelectTrigger id="report-format" aria-labelledby="report-format-label" className="border border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pdf">PDF (recommended for court filings)</SelectItem>
                  <SelectItem value="docx">Word document</SelectItem>
                  <SelectItem value="xlsx">Excel spreadsheet</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* SHA-256 Verification */}
            <label
              htmlFor="report-sha256"
              className="flex cursor-pointer items-start gap-3 rounded-[var(--portal-radius-md)] border border-cg-sage/30 bg-cg-sage-subtle px-4 py-3"
            >
              <input
                id="report-sha256"
                type="checkbox"
                checked={includeSHA256}
                onChange={(e) => setIncludeSHA256(e.target.checked)}
                aria-describedby="report-sha256-desc"
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--cg-sage)]"
              />
              <span className="flex-1">
                <span className="flex items-center gap-2 mb-1">
                  <Shield className="h-4 w-4 text-cg-sage-deep" aria-hidden="true" />
                  <span className="text-sm font-semibold text-foreground">
                    Include SHA-256 hash
                  </span>
                </span>
                <span id="report-sha256-desc" className="block text-sm text-muted-foreground">
                  Adds a SHA-256 hash so anyone can confirm the file has not changed since it
                  was generated. Recommended for court submissions.
                </span>
              </span>
            </label>

            {generating && (
              <div className="space-y-2" role="status">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">Generating compliance report…</span>
                  <Clock className="h-4 w-4 text-cg-amber animate-spin" aria-hidden="true" />
                </div>
                <Progress value={66} className="h-2" aria-label="Generating compliance report" />
                <p className="text-sm text-muted-foreground text-center">
                  Reports with more sections can take up to 30 seconds.
                </p>
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 bg-cg-error-subtle border border-cg-error-deep/30 rounded-lg flex items-start gap-2">
                <XCircle className="h-5 w-5 text-cg-error-deep shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-sm text-cg-error-deep">{error}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Success Message */}
            <Card className="border border-cg-sage/30 bg-cg-sage-subtle" role="status">
              <CardContent className="py-6 text-center space-y-3">
                <CheckCircle2 className="h-8 w-8 text-cg-sage-deep mx-auto" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-lg text-foreground mb-1">
                    Report generated
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    The compliance report is ready to download.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Report Details */}
            <Card>
              <CardContent className="py-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">File name</p>
                    <p className="text-sm font-medium text-foreground">
                      {generatedReport.file_name}
                    </p>
                  </div>
                  <Badge className="bg-cg-amber-subtle text-cg-amber-dark border-cg-amber/30">
                    {format.toUpperCase()}
                  </Badge>
                </div>

                <div>
                  <p className="text-sm text-muted-foreground">Date range</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatFullDate(generatedReport.date_range_start)} to{" "}
                    {formatFullDate(generatedReport.date_range_end)}
                  </p>
                </div>

                <div>
                  <p className="text-sm text-muted-foreground">
                    {includeSections.size === 1 ? "1 section included" : `${includeSections.size} sections included`}
                  </p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {Array.from(includeSections).map((section) => (
                      <Badge key={section} variant="outline" className="text-xs">
                        {reportSections.find((s) => s.id === section)?.label}
                      </Badge>
                    ))}
                  </div>
                </div>

                {includeSHA256 && generatedReport.sha256_hash && (
                  <div className="p-3 bg-muted border border-border rounded-lg">
                    <p className="text-sm text-muted-foreground mb-1">SHA-256 hash</p>
                    <p className="text-xs font-mono text-foreground break-all">
                      {generatedReport.sha256_hash}
                    </p>
                    <p className="text-xs text-muted-foreground mt-2">
                      Compare this hash with the file&apos;s hash to confirm the report has not
                      changed since it was generated.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {error && (
              <div role="alert" className="p-3 bg-cg-error-subtle border border-cg-error-deep/30 rounded-lg flex items-start gap-2">
                <XCircle className="h-5 w-5 text-cg-error-deep shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-sm text-cg-error-deep">{error}</p>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={handleReset}>
            {generatedReport ? "Close" : "Cancel"}
          </Button>

          {!generatedReport ? (
            <Button
              onClick={handleGenerate}
              disabled={generating || includeSections.size === 0}
            >
              {generating ? (
                <>Generating report…</>
              ) : (
                <>
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Generate report
                </>
              )}
            </Button>
          ) : (
            <Button onClick={handleDownload} disabled={!generatedReport.report_url}>
              <Download className="h-4 w-4 mr-2" aria-hidden="true" />
              Download report
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
