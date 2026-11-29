"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  FileText,
  MessageCircle,
  RefreshCw,
  DollarSign,
  Download,
  CheckCircle2,
  Calendar,
  Hash,
  ArrowRight,
  Shield,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { useProfessionalAuth } from "../layout";
import { cn } from "@/lib/utils";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Report type configurations
const REPORT_TYPES = [
  {
    id: "full_compliance",
    title: "Full compliance report",
    description: "Adherence to the parenting plan across handoffs, payments and messages",
    icon: FileText,
    iconColor: "text-cg-sage",
    roles: ["Attorney", "GAL", "Mediator"],
    includes: [
      "Handoff compliance (on-time rates, GPS check-ins)",
      "Financial compliance (support payments, arrears)",
      "Communication compliance (ARIA interventions)",
      "Overall compliance score and trends",
    ],
  },
  {
    id: "aria_analysis",
    title: "Communication analysis",
    description: "Message patterns, with ARIA rewrites shown before and after",
    icon: MessageCircle,
    iconColor: "text-cg-amber",
    roles: ["Attorney", "GAL", "Parenting coordinator"],
    includes: [
      "ARIA intervention history with before/after examples",
      "Sentiment analysis and tone trends",
      "Communication pattern analysis (time of day, triggers)",
      "Escalations and flagged messages",
    ],
  },
  {
    id: "exchange_compliance",
    title: "Handoff compliance report",
    description: "Handoff patterns, GPS check-ins and schedule adherence",
    icon: RefreshCw,
    iconColor: "text-cg-sage",
    roles: ["Attorney", "GAL"],
    includes: [
      "On-time, late and missed handoffs",
      "GPS check-in records",
      "Per-parent compliance breakdown",
      "Pattern analysis (days of week, locations)",
    ],
  },
  {
    id: "financial_compliance",
    title: "Financial compliance report",
    description: "Support payment history, arrears and transaction records",
    icon: DollarSign,
    iconColor: "text-cg-slate",
    roles: ["Attorney", "Mediator"],
    includes: [
      "Payment history (on-time, late, missed)",
      "Arrears calculation",
      "ClearFund transaction log",
      "Per-parent payment breakdown",
    ],
  },
  {
    id: "aria_assessment",
    title: "ARIA assessment",
    description: "Good-faith scores and cooperation measures for each parent, from ARIA",
    icon: Shield,
    iconColor: "text-cg-sage",
    roles: ["GAL", "Parenting coordinator", "Mediator"],
    includes: [
      "Good-faith scores per parent",
      "Communication tone analysis over time",
      "ARIA intervention summary and outcomes",
      "Ratio of cooperative to conflict messages",
    ],
  },
  {
    id: "monthly_summary",
    title: "Monthly summary",
    description: "The last 30 days of case activity, for ongoing monitoring",
    icon: Calendar,
    iconColor: "text-cg-slate",
    roles: ["Attorney", "GAL", "Parenting coordinator", "Mediator"],
    includes: [
      "Handoff compliance for the period",
      "Message volume and ARIA flags",
      "Financial activity summary",
      "Key events and timeline highlights",
    ],
  },
];

interface RecentReport {
  id: string;
  title: string;
  report_type: string;
  family_file_id: string;
  sha256_hash: string;
  export_format: string;
  created_at: string;
  status: string;
}

async function loadRecentReports(token: string): Promise<RecentReport[] | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/professional/reports?limit=5`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : data.reports || [];
  } catch (e) {
    console.error("Failed to fetch recent reports:", e);
    return null;
  }
}

function formatFullDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default function ReportsPage() {
  const { token } = useProfessionalAuth();
  const [recentReports, setRecentReports] = useState<RecentReport[]>([]);
  const [reloadCount, setReloadCount] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const requestKey = `${token ?? ""}|${reloadCount}`;
  const isLoading = !!token && loadedKey !== requestKey;

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const key = `${token}|${reloadCount}`;
    loadRecentReports(token).then((reports) => {
      if (cancelled) return;
      if (reports) setRecentReports(reports);
      setLoadedKey(key);
    });
    return () => {
      cancelled = true;
    };
  }, [token, reloadCount]);

  const fetchRecentReports = () => setReloadCount((n) => n + 1);

  const getReportTypeInfo = (reportType: string) => {
    return REPORT_TYPES.find((t) => t.id === reportType) || REPORT_TYPES[0];
  };

  const downloadReport = async (reportId: string) => {
    if (!token) return;
    setDownloadError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/professional/reports/${reportId}/download`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `report-${reportId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Failed to download report:", e);
      setDownloadError("We couldn't download this report. Check your connection and try again.");
    }
  };

  return (
    <div className="space-y-8">

      {/* Header */}
      <div className="pb-2">
        <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">
          Reports
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Generate compliance reports and case summaries. Each report records a SHA-256 hash of its contents.
        </p>
      </div>

      {/* Report Type Cards */}
      <div className="grid md:grid-cols-2 gap-6">
        {REPORT_TYPES.map((reportType) => {
          const Icon = reportType.icon;
          return (
            <Card
              key={reportType.id}
              className="border border-border bg-card rounded-2xl overflow-hidden"
            >
              <CardHeader className="border-b border-border">
                <div className="flex items-start gap-4">
                  <Icon className={`h-6 w-6 mt-0.5 shrink-0 ${reportType.iconColor}`} aria-hidden="true" />
                  <div className="flex-1">
                    <CardTitle className="text-base text-foreground font-semibold">
                      {reportType.title}
                    </CardTitle>
                    <CardDescription className="text-sm mt-1">
                      {reportType.description}
                    </CardDescription>
                    {reportType.roles && (
                      <ul className="flex flex-wrap gap-1 mt-2" aria-label="Typically used by">
                        {reportType.roles.map((role) => (
                          <li key={role} className="text-xs font-semibold px-2 py-0.5 rounded-full bg-background text-foreground border border-cg-sage/20">
                            {role}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                {/* What's Included */}
                <div className="bg-muted/50 border border-border rounded-xl p-4">
                  <p className="text-sm font-semibold mb-2 text-muted-foreground">
                    What it includes
                  </p>
                  <ul className="space-y-1.5">
                    {reportType.includes.map((item, index) => (
                      <li key={index} className="flex items-start gap-2 text-sm text-foreground">
                        <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-cg-sage" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Generate Button */}
                <Link
                  href={`/professional/reports/generate?type=${reportType.id}`}
                  className={cn(buttonVariants(), "w-full rounded-xl font-semibold")}
                >
                  {`Generate ${/^[A-Z]{2}/.test(reportType.title) ? reportType.title : reportType.title.charAt(0).toLowerCase() + reportType.title.slice(1)}`}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Recent Reports Section */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-foreground">
            Recent reports
          </h2>
          <Button
            variant="outline"
            size="icon"
            onClick={fetchRecentReports}
            disabled={isLoading}
            aria-label="Refresh recent reports"
            className="rounded-xl"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} aria-hidden="true" />
          </Button>
        </div>

        {downloadError && (
          <p role="alert" className="mb-4 text-sm text-cg-error">{downloadError}</p>
        )}

        {isLoading && recentReports.length === 0 ? (
          <p role="status" className="py-8 text-sm text-muted-foreground">Loading recent reports…</p>
        ) : recentReports.length === 0 ? (
          <Card className="border border-dashed border-border bg-card rounded-2xl">
            <CardContent className="py-16 flex flex-col items-center justify-center text-center">
              <FileText className="h-10 w-10 text-cg-sage mb-5" aria-hidden="true" />
              <p className="text-lg font-semibold text-foreground mb-1.5">No reports generated yet</p>
              <p className="text-sm text-muted-foreground max-w-sm">
                Reports you generate appear here, with their date and SHA-256 hash.
              </p>
              <Link
                href="/professional/reports/generate"
                className={cn(buttonVariants({ variant: "outline" }), "mt-5 rounded-xl")}
              >
                Generate a report
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentReports.map((report) => {
              const reportTypeInfo = getReportTypeInfo(report.report_type);
              const Icon = reportTypeInfo.icon;

              return (
                <Card key={report.id} className="border border-border bg-card rounded-2xl overflow-hidden">
                  <CardContent className="pt-5">
                    <div className="flex items-start gap-3 mb-3">
                      <Icon className={`h-5 w-5 mt-0.5 shrink-0 ${reportTypeInfo.iconColor}`} aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm text-foreground truncate">
                          {report.title || reportTypeInfo.title}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <Calendar className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                          <time dateTime={report.created_at} className="text-sm text-muted-foreground">
                            {formatFullDate(report.created_at)}
                          </time>
                        </div>
                      </div>
                    </div>

                    {/* SHA-256 Hash */}
                    {report.sha256_hash && (
                      <div className="flex items-center gap-1.5 mb-3 px-2.5 py-1.5 bg-muted/50 rounded-lg border border-border">
                        <Hash className="h-3 w-3 text-muted-foreground shrink-0" aria-hidden="true" />
                        <span className="sr-only">SHA-256 hash:</span>
                        <span className="text-xs font-mono text-muted-foreground truncate" title={report.sha256_hash}>
                          {report.sha256_hash.slice(0, 24)}…
                        </span>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex items-center gap-2">
                      <Button
                        className="flex-1 text-sm rounded-lg"
                        onClick={() => downloadReport(report.id)}
                      >
                        <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                        Download report
                      </Button>
                      {report.sha256_hash && (
                        <Link
                          href={`/verify/${encodeURIComponent(report.sha256_hash)}`}
                          aria-label={`Verify ${report.title || reportTypeInfo.title}, ${formatFullDate(report.created_at)}`}
                          title="Verify report"
                          className={cn(buttonVariants({ variant: "outline", size: "icon" }), "rounded-lg")}
                        >
                          <Shield className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* SHA-256 Info Box */}
        <div className="mt-6 p-4 rounded-2xl bg-background border border-border">
          <div className="flex items-start gap-3">
            <Shield className="h-5 w-5 text-cg-sage mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">SHA-256 verification</p>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                Each report records a SHA-256 hash of its contents when it is generated. If the file is changed
                after export, its hash no longer matches. Anyone can check a copy on the public verification page.
              </p>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
