"use client";

import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  FileText,
  Download,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProfessionalAuth } from "../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const REPORT_TYPE_OPTIONS = [
  { value: "full_compliance", label: "Full compliance report" },
  { value: "aria_analysis", label: "Communication analysis" },
  { value: "exchange_compliance", label: "Handoff compliance report" },
  { value: "financial_compliance", label: "Financial compliance report" },
  { value: "aria_assessment", label: "ARIA assessment" },
  { value: "monthly_summary", label: "Monthly summary" },
];

interface CaseOption {
  family_file_id: string;
  case_name: string;
}

interface CaseListItem {
  family_file_id: string;
  case_name?: string;
  family_name?: string;
}

export default function GenerateReportPage() {
  const { token } = useProfessionalAuth();
  const searchParams = useSearchParams();

  const reportTypeParam = searchParams.get("type") || "full_compliance";

  const [reportType, setReportType] = useState(reportTypeParam);
  const [familyFileId, setFamilyFileId] = useState("");
  const [dateRangeStart, setDateRangeStart] = useState("");
  const [dateRangeEnd, setDateRangeEnd] = useState("");
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [isLoadingCases, setIsLoadingCases] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedReportId, setGeneratedReportId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const fetchCases = async () => {
      setIsLoadingCases(true);
      try {
        const res = await fetch(`${API_BASE}/api/v1/professional/cases?limit=100`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const items = Array.isArray(data) ? data : data.items || data.cases || [];
          const mapped: CaseOption[] = (items as CaseListItem[]).map((c) => ({
            family_file_id: c.family_file_id,
            case_name: c.case_name || c.family_name || `Case ${c.family_file_id?.slice(0, 8)}`,
          }));
          setCases(mapped);
          if (mapped.length === 1) setFamilyFileId(mapped[0].family_file_id);
        }
      } catch (e) {
        console.error("Failed to fetch cases:", e);
      } finally {
        setIsLoadingCases(false);
      }
    };
    fetchCases();
  }, [token]);

  const handleGenerate = async () => {
    if (!token || !familyFileId) return;
    setIsGenerating(true);
    setError(null);
    setGeneratedReportId(null);

    try {
      const body: Record<string, string> = { report_type: reportType };
      if (dateRangeStart) body.date_range_start = dateRangeStart;
      if (dateRangeEnd) body.date_range_end = dateRangeEnd;

      const res = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/reports`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const detail = typeof errData?.detail === "string" ? ` ${errData.detail}` : "";
        throw new Error(`We couldn't generate this report.${detail} Check the case and date range, then try again.`);
      }

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/pdf") || contentType.includes("octet-stream")) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${reportType}-report.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        setGeneratedReportId("downloaded");
      } else {
        const data = await res.json();
        setGeneratedReportId(data.id || data.report_id);
        if (data.download_url) window.open(data.download_url, "_blank", "noopener,noreferrer");
      }
    } catch (e: unknown) {
      setError(
        e instanceof Error && e.message.startsWith("We couldn't")
          ? e.message
          : "We couldn't generate this report. Check your connection and try again."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async () => {
    if (!token || !generatedReportId || generatedReportId === "downloaded") return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/reports/${generatedReportId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${reportType}-report.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError("We couldn't download this report. Check your connection and try again.");
    }
  };

  const selectedReportLabel = REPORT_TYPE_OPTIONS.find((r) => r.value === reportType)?.label || reportType;

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      {/* Back Link */}
      <Link
        href="/professional/reports"
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to reports
      </Link>

      {/* Header */}
      <div>
        <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">Generate a report</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Choose a case, a report type and an optional date range.
        </p>
      </div>

      {/* Form Card */}
      <Card className="border border-border bg-card rounded-2xl overflow-hidden">
        <CardContent className="p-6 space-y-6">
          {/* Case Selection */}
          <div className="space-y-2">
            <Label htmlFor="report-case" className="text-sm font-medium text-foreground">Case</Label>
            {isLoadingCases ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Loading your cases…
              </div>
            ) : cases.length === 0 ? (
              <div className="p-4 rounded-xl bg-background border border-border">
                <p className="text-sm text-muted-foreground">
                  No active cases. Cases you have access to appear here.{" "}
                  <Link href="/professional/access-requests" className="font-semibold text-cg-sage underline-offset-4 hover:underline">
                    Review case invitations
                  </Link>
                </p>
              </div>
            ) : (
              <Select value={familyFileId} onValueChange={setFamilyFileId}>
                <SelectTrigger id="report-case" className="h-11 border-border focus:border-cg-sage focus:ring-cg-sage">
                  <SelectValue placeholder="Choose a case" />
                </SelectTrigger>
                <SelectContent>
                  {cases.map((c) => (
                    <SelectItem key={c.family_file_id} value={c.family_file_id}>
                      {c.case_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Report Type */}
          <div className="space-y-2">
            <Label htmlFor="report-type" className="text-sm font-medium text-foreground">Report type</Label>
            <Select value={reportType} onValueChange={setReportType}>
              <SelectTrigger id="report-type" className="h-11 border-border focus:border-cg-sage focus:ring-cg-sage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPORT_TYPE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Date Range */}
          <fieldset className="space-y-2" aria-describedby="report-range-hint">
            <legend className="text-sm font-medium text-foreground">
              Date range <span className="text-muted-foreground font-normal">(optional)</span>
            </legend>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="report-start" className="text-sm text-muted-foreground">Start date</label>
                <Input
                  id="report-start"
                  type="date"
                  value={dateRangeStart}
                  onChange={(e) => setDateRangeStart(e.target.value)}
                  className="border-border focus:border-cg-sage"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="report-end" className="text-sm text-muted-foreground">End date</label>
                <Input
                  id="report-end"
                  type="date"
                  value={dateRangeEnd}
                  onChange={(e) => setDateRangeEnd(e.target.value)}
                  className="border-border focus:border-cg-sage"
                />
              </div>
            </div>
            <p id="report-range-hint" className="text-sm text-muted-foreground">
              Leave both dates empty to include all records for this case.
            </p>
          </fieldset>

          {/* Error */}
          {error && (
            <div role="alert" className="flex items-center gap-2 p-3 bg-cg-error-subtle border border-cg-error/20 rounded-xl text-sm text-cg-error">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </div>
          )}

          {/* Success */}
          {generatedReportId && (
            <div role="status" className="flex items-center gap-3 p-4 bg-background border border-cg-sage/20 rounded-xl">
              <CheckCircle2 className="h-5 w-5 text-cg-sage shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-foreground">Report generated.</p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {generatedReportId === "downloaded"
                    ? `The ${selectedReportLabel.charAt(0).toLowerCase() + selectedReportLabel.slice(1)} was downloaded.`
                    : `The ${selectedReportLabel.charAt(0).toLowerCase() + selectedReportLabel.slice(1)} is ready to download.`}
                </p>
              </div>
              {generatedReportId !== "downloaded" && (
                <Button
                  variant="outline"
                  className="rounded-lg"
                  onClick={handleDownload}
                >
                  <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  Download report
                </Button>
              )}
            </div>
          )}

          {/* Generate Button */}
          <Button
            className="w-full rounded-xl font-semibold"
            onClick={handleGenerate}
            disabled={isGenerating || !familyFileId}
          >
            {isGenerating ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> Generating report…</>
            ) : (
              <><FileText className="h-4 w-4 mr-2" aria-hidden="true" /> Generate report</>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* Info tip */}
      <div className="p-4 rounded-xl bg-background border border-border">
        <div className="flex gap-3">
          <FileText className="h-4 w-4 text-cg-sage shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-foreground">SHA-256 hash</p>
            <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">
              Each report records a SHA-256 hash of its contents. A copy that has been changed will not match it.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
