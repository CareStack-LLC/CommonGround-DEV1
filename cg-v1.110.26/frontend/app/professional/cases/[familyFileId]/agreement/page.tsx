"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  FileText,
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertCircle,
  History,
  Users,
  Scale,
  Handshake,
  Download,
  Sparkles,
  LayoutList,
  List,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Progress } from "@/components/ui/progress";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Agreement {
  id: string;
  agreement_number: string;
  title: string;
  status: "draft" | "pending_approval" | "active" | "superseded";
  version: number;
  effective_date?: string;
  expiration_date?: string;
  court_ordered: boolean;
  court_order_number?: string;
  petitioner_approved: boolean;
  petitioner_approved_at?: string;
  respondent_approved: boolean;
  respondent_approved_at?: string;
  pdf_url?: string;
  sections?: AgreementSection[];
}

interface AgreementSection {
  id: string;
  section_number: number;
  section_title: string;
  section_type: string;
  content: string;
  structured_data?: Record<string, unknown>;
  is_completed: boolean;
  compliance_score?: number;
}

interface QuickAccord {
  id: string;
  accord_number: string;
  title: string;
  purpose_category: string;
  status: "draft" | "pending_approval" | "active" | "completed" | "revoked" | "expired";
  event_date?: string;
  start_date?: string;
  end_date?: string;
  parent_a_approved: boolean;
  parent_b_approved: boolean;
  child_ids?: string[];
  children_names?: string[];
  created_at: string;
}

interface AgreementVersion {
  id: string;
  version_number: number;
  version_notes?: string;
  created_at: string;
  created_by_name?: string;
  petitioner_approved: boolean;
  respondent_approved: boolean;
}

/** Normalised compliance figures, all 0-100. */
interface ComplianceMetrics {
  overall: number;
  parent_a: number;
  parent_b: number;
}

/** Shape returned by GET /professional/cases/{id}/compliance (rates 0-100 per ADR-001). */
interface ComplianceDashboardResponse {
  overall_score?: number;
  exchange_compliance?: {
    by_parent?: {
      parent_a?: { on_time?: number };
      parent_b?: { on_time?: number };
    };
  };
}

interface AgreementPageData {
  agreement: Agreement | null;
  versions: AgreementVersion[];
  quickAccords: QuickAccord[];
  compliance: ComplianceMetrics | null;
}

const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Full date for professional surfaces, e.g. "March 4, 2026". */
function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "date not recorded";
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

async function loadAgreementPageData(token: string, familyFileId: string): Promise<AgreementPageData> {
  const result: AgreementPageData = { agreement: null, versions: [], quickAccords: [], compliance: null };

  // Fetch active agreement for the case
  const agreementResponse = await fetch(`${API_BASE}/api/v1/agreements/family-file/${familyFileId}`, {
    headers: authHeaders(token),
  });
  if (agreementResponse.ok) {
    const data = await agreementResponse.json();
    // Get the active agreement or the most recent one
    const activeAgreement: Agreement | undefined = Array.isArray(data)
      ? data.find((a: Agreement) => a.status === "active") || data[0]
      : data;
    result.agreement = activeAgreement ?? null;

    if (activeAgreement?.id) {
      const versionsResponse = await fetch(`${API_BASE}/api/v1/agreements/${activeAgreement.id}/versions`, {
        headers: authHeaders(token),
      });
      if (versionsResponse.ok) {
        result.versions = await versionsResponse.json();
      }
    }
  }

  // Fetch QuickAccords
  const accordsResponse = await fetch(`${API_BASE}/api/v1/quick-accords/family-file/${familyFileId}`, {
    headers: authHeaders(token),
  });
  if (accordsResponse.ok) {
    result.quickAccords = await accordsResponse.json();
  }

  // Fetch compliance metrics. The endpoint returns the compliance dashboard
  // (overall_score, exchange_compliance.by_parent...), not top-level
  // overall/parent fields, so normalise it here.
  const complianceResponse = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance`, {
    headers: authHeaders(token),
  });
  if (complianceResponse.ok) {
    const c: ComplianceDashboardResponse = await complianceResponse.json();
    if (typeof c.overall_score === "number") {
      result.compliance = {
        overall: c.overall_score,
        parent_a: c.exchange_compliance?.by_parent?.parent_a?.on_time ?? 0,
        parent_b: c.exchange_compliance?.by_parent?.parent_b?.on_time ?? 0,
      };
    }
  }

  return result;
}

interface QuickSummary {
  summary: string;
  key_points: string[];
  shared_expenses_table?: {
    split: string;
    covered: string[];
    not_covered: string[];
  };
  completion_percentage: number;
  status: string;
}

export default function CaseAgreementPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [quickAccords, setQuickAccords] = useState<QuickAccord[]>([]);
  const [versions, setVersions] = useState<AgreementVersion[]>([]);
  const [compliance, setCompliance] = useState<ComplianceMetrics | null>(null);
  const [summary, setSummary] = useState<QuickSummary | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("agreement");
  const [viewMode, setViewMode] = useState<"sections" | "full">("sections");

  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!token || !familyFileId) return;
    let alive = true;
    loadAgreementPageData(token, familyFileId)
      .then((data) => {
        if (!alive) return;
        setAgreement(data.agreement);
        setVersions(data.versions);
        setQuickAccords(data.quickAccords);
        setCompliance(data.compliance);
        setLoadError(false);

        // ARIA summary loads separately so the page is not held up by it.
        if (data.agreement?.id) {
          setIsSummaryLoading(true);
          fetch(`${API_BASE}/api/v1/agreements/${data.agreement.id}/quick-summary`, {
            headers: authHeaders(token),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((summaryData: QuickSummary | null) => {
              if (alive && summaryData) setSummary(summaryData);
            })
            .catch((err) => console.error("Error fetching summary:", err))
            .finally(() => {
              if (alive) setIsSummaryLoading(false);
            });
        }
      })
      .catch((error) => {
        console.error("Error fetching agreement data:", error);
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [familyFileId, token]);

  const getStatusBadge = (status: string) => {
    const statusConfig: Record<string, { color: string; icon: typeof CheckCircle2 }> = {
      active: { color: "bg-cg-sage-subtle text-cg-sage-dark", icon: CheckCircle2 },
      pending_approval: { color: "bg-cg-amber-subtle text-cg-amber-dark", icon: Clock },
      draft: { color: "bg-muted text-foreground", icon: FileText },
      superseded: { color: "bg-muted text-muted-foreground", icon: History },
      completed: { color: "bg-cg-slate-subtle text-cg-slate-dark", icon: CheckCircle2 },
      revoked: { color: "bg-cg-error-subtle text-cg-error-dark", icon: AlertCircle },
      expired: { color: "bg-cg-amber-subtle text-cg-amber-dark", icon: AlertCircle },
    };
    const config = statusConfig[status] || statusConfig.draft;
    const Icon = config.icon;

    return (
      <Badge className={config.color}>
        <Icon className="h-3 w-3 mr-1" aria-hidden="true" />
        {status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}
      </Badge>
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 min-h-[50vh] text-muted-foreground" role="status">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
        Loading agreement…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <FileText className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">Custody agreement</h1>
            <p className="text-muted-foreground">
              Agreement sections, compliance and QuickAccords
            </p>
          </div>
        </div>
        {agreement?.pdf_url && (
          <a
            href={agreement.pdf_url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline" })}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download agreement PDF
          </a>
        )}
      </div>

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-cg-error/30 bg-cg-error-subtle p-4 text-sm text-cg-error-dark">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          We couldn&apos;t load this agreement. Check your connection and reload the page.
        </div>
      )}

      {/* Compliance Overview */}
      {compliance && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">Overall compliance</span>
                <span className="text-lg font-bold">
                  {Math.round(compliance.overall)}%
                </span>
              </div>
              <Progress value={compliance.overall} className="h-2" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground flex items-center gap-1">
                  <Users className="h-4 w-4" aria-hidden="true" /> Parent A on-time handoffs
                </span>
                <span className="text-lg font-bold text-cg-slate-dark">
                  {Math.round(compliance.parent_a)}%
                </span>
              </div>
              <Progress value={compliance.parent_a} className="h-2 bg-cg-slate-subtle" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground flex items-center gap-1">
                  <Users className="h-4 w-4" aria-hidden="true" /> Parent B on-time handoffs
                </span>
                <span className="text-lg font-bold text-cg-sage-dark">
                  {Math.round(compliance.parent_b)}%
                </span>
              </div>
              <Progress value={compliance.parent_b} className="h-2 bg-cg-sage-subtle" />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="agreement" className="flex items-center gap-2">
            <FileText className="h-4 w-4" aria-hidden="true" />
            SharedCare Agreement
          </TabsTrigger>
          <TabsTrigger value="quickaccords" className="flex items-center gap-2">
            <Handshake className="h-4 w-4" aria-hidden="true" />
            QuickAccords
            {quickAccords.length > 0 && (
              <Badge variant="secondary" className="ml-1">
                {quickAccords.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="versions" className="flex items-center gap-2">
            <History className="h-4 w-4" aria-hidden="true" />
            Version history
          </TabsTrigger>
        </TabsList>

        {/* SharedCare Agreement Tab */}
        <TabsContent value="agreement" className="mt-6">
          {agreement ? (
            <div className="space-y-6">
              {/* Agreement Header Card */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        {agreement.title}
                        {getStatusBadge(agreement.status)}
                      </CardTitle>
                      <CardDescription>
                        {agreement.agreement_number} | Version {agreement.version}
                      </CardDescription>
                    </div>
                    {agreement.court_ordered && (
                      <Badge variant="outline" className="bg-cg-slate-tint text-cg-slate-dark border-cg-slate-tint">
                        <Scale className="h-3 w-3 mr-1" aria-hidden="true" />
                        Court-ordered
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid md:grid-cols-2 gap-4">
                    {/* Approval Status */}
                    <div className="p-3 bg-cg-slate-subtle rounded-lg">
                      <p className="text-sm font-medium text-cg-slate-dark mb-1">Petitioner approval</p>
                      {agreement.petitioner_approved ? (
                        <p className="text-sm text-cg-slate-dark flex items-center gap-1">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Approved {agreement.petitioner_approved_at &&
                            `on ${formatDate(agreement.petitioner_approved_at)}`}
                        </p>
                      ) : (
                        <p className="text-sm text-cg-slate-dark flex items-center gap-1">
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          Not yet approved
                        </p>
                      )}
                    </div>
                    <div className="p-3 bg-cg-sage-subtle rounded-lg">
                      <p className="text-sm font-medium text-cg-sage-dark mb-1">Respondent approval</p>
                      {agreement.respondent_approved ? (
                        <p className="text-sm text-cg-sage-dark flex items-center gap-1">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Approved {agreement.respondent_approved_at &&
                            `on ${formatDate(agreement.respondent_approved_at)}`}
                        </p>
                      ) : (
                        <p className="text-sm text-cg-sage-dark flex items-center gap-1">
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          Not yet approved
                        </p>
                      )}
                    </div>
                  </div>
                  {agreement.effective_date && (
                    <p className="text-sm text-muted-foreground mt-4">
                      Effective {formatDate(agreement.effective_date)}
                      {agreement.expiration_date &&
                        ` · Expires ${formatDate(agreement.expiration_date)}`}
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* AI Quick Summary */}
              {(isSummaryLoading || summary) && (
                <Card className="border-cg-slate-subtle bg-cg-slate-tint/30 overflow-hidden mt-6">
                  <CardHeader className="pb-3 border-b border-cg-slate-subtle/50 bg-white">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                        <div>
                          <CardTitle className="text-base">Agreement summary</CardTitle>
                          <CardDescription className="text-sm">Plain-language summary written by ARIA. The agreement text below is the record.</CardDescription>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-6 space-y-6">
                    {isSummaryLoading ? (
                      <div className="space-y-4 animate-pulse" role="status" aria-label="Loading agreement summary">
                        <div className="h-4 bg-cg-slate-subtle rounded w-3/4"></div>
                        <div className="h-4 bg-cg-slate-subtle rounded w-5/6"></div>
                        <div className="h-4 bg-cg-slate-subtle rounded w-1/2"></div>
                      </div>
                    ) : (
                      <>
                        <div className="prose prose-sm max-w-none text-foreground leading-relaxed">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {summary?.summary || ""}
                          </ReactMarkdown>
                        </div>

                        {summary?.key_points && summary.key_points.length > 0 && (
                          <div className="grid sm:grid-cols-2 gap-3 pt-4 border-t border-cg-slate-subtle/50">
                            {summary.key_points.map((point, idx) => (
                              <div key={idx} className="flex items-start gap-2 text-sm text-muted-foreground">
                                <div className="mt-1 w-1.5 h-1.5 rounded-full bg-cg-slate-light shrink-0" aria-hidden="true" />
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>{point}</ReactMarkdown>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Agreement Sections Header with Toggle */}
              <div className="flex items-center justify-between pt-4">
                <h3 className="text-lg font-bold text-foreground">Agreement provisions</h3>
                <div className="flex bg-muted p-1 rounded-lg border border-border" role="group" aria-label="Agreement view">
                  <Button
                    variant={viewMode === "sections" ? "secondary" : "ghost"}
                    size="sm"
                    className="px-3 gap-2"
                    aria-pressed={viewMode === "sections"}
                    onClick={() => setViewMode("sections")}
                  >
                    <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                    Show by section
                  </Button>
                  <Button
                    variant={viewMode === "full" ? "secondary" : "ghost"}
                    size="sm"
                    className="px-3 gap-2"
                    aria-pressed={viewMode === "full"}
                    onClick={() => setViewMode("full")}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                    Show full text
                  </Button>
                </div>
              </div>

              {/* Agreement Sections Content */}
              {agreement.sections && agreement.sections.length > 0 ? (
                viewMode === "sections" ? (
                  <Accordion type="multiple" className="space-y-2">
                    {[...agreement.sections]
                      .sort((a, b) => (Number(a.section_number) || 0) - (Number(b.section_number) || 0))
                      .map((section) => (
                        <AccordionItem
                          key={section.id}
                          value={section.id}
                          className="border rounded-lg px-4 bg-white"
                        >
                          <AccordionTrigger className="hover:no-underline">
                            <div className="flex items-center gap-3 text-left">
                              <span className="w-8 h-8 flex items-center justify-center bg-muted rounded-full text-sm font-medium">
                                {section.section_number}
                              </span>
                              <div>
                                <p className="font-medium text-foreground">{section.section_title}</p>
                                <p className="text-sm text-muted-foreground capitalize">
                                  {section.section_type.replace(/_/g, " ")}
                                </p>
                              </div>
                              {section.is_completed ? (
                                <Badge className="ml-auto mr-4 bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle">
                                  Complete
                                </Badge>
                              ) : (
                                <Badge className="ml-auto mr-4 bg-cg-amber-subtle text-cg-amber-deep border-cg-amber-subtle">
                                  In progress
                                </Badge>
                              )}
                            </div>
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="pt-4 pb-2">
                              {section.compliance_score !== undefined && (
                                <div className="mb-4 p-3 bg-muted/50 rounded-lg border border-border">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-sm text-muted-foreground">
                                      Section compliance
                                    </span>
                                    <span className="text-sm font-bold text-foreground">
                                      {Math.round(section.compliance_score * 100)}%
                                    </span>
                                  </div>
                                  <Progress value={section.compliance_score * 100} className="h-1.5" />
                                </div>
                              )}
                              <div className="prose prose-sm max-w-none text-foreground bg-muted/50 p-4 rounded-lg border border-border whitespace-pre-wrap">
                                {section.content || "No content available for this section."}
                              </div>
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      )
                      )}
                  </Accordion>
                ) : (
                  <div className="space-y-4">
                    {[...agreement.sections]
                      .sort((a, b) => (Number(a.section_number) || 0) - (Number(b.section_number) || 0))
                      .map((section) => (
                        <Card key={section.id} className="border-border">
                          <CardHeader className="py-4 bg-muted/50 border-b border-border">
                            <div className="flex items-center gap-3">
                              <span className="w-8 h-8 flex items-center justify-center bg-white border border-border rounded-full text-sm font-bold text-foreground">
                                {section.section_number}
                              </span>
                              <CardTitle className="text-base font-semibold text-foreground">
                                {section.section_title}
                              </CardTitle>
                            </div>
                          </CardHeader>
                          <CardContent className="pt-6">
                            <div className="prose prose-slate prose-sm max-w-none whitespace-pre-wrap">
                              {section.content || "No content available for this section."}
                            </div>
                          </CardContent>
                        </Card>
                      )
                      )}
                  </div>
                )
              ) : (
                <Card>
                  <CardContent className="py-12 text-center text-muted-foreground">
                    <FileText className="h-12 w-12 mx-auto mb-4 opacity-20" aria-hidden="true" />
                    <p>This agreement has no sections yet. Sections appear here as the parents complete them.</p>
                  </CardContent>
                </Card>
              )}
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                <h3 className="font-medium text-foreground mb-2">No agreement on file</h3>
                <p className="text-muted-foreground text-sm">
                  When the parents create a SharedCare Agreement, its sections and approvals appear here.
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* QuickAccords Tab */}
        <TabsContent value="quickaccords" className="mt-6">
          {quickAccords.length > 0 ? (
            <div className="space-y-4">
              {quickAccords.map((accord) => (
                <Card key={accord.id}>
                  <CardContent className="pt-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <Handshake className="h-5 w-5 mt-1 text-cg-slate shrink-0" aria-hidden="true" />
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            {getStatusBadge(accord.status)}
                            <Badge variant="outline" className="text-xs capitalize">
                              {accord.purpose_category.replace(/_/g, " ")}
                            </Badge>
                          </div>
                          <p className="font-medium">{accord.title}</p>
                          <p className="text-sm text-muted-foreground">
                            {accord.accord_number}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <div className="flex items-center gap-4 text-sm">
                          <span
                            className={`flex items-center gap-1 ${accord.parent_a_approved ? "text-cg-sage-dark" : "text-cg-amber-dark"
                              }`}
                          >
                            {accord.parent_a_approved ? (
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Clock className="h-4 w-4" aria-hidden="true" />
                            )}
                            Parent A {accord.parent_a_approved ? "approved" : "not yet approved"}
                          </span>
                          <span
                            className={`flex items-center gap-1 ${accord.parent_b_approved ? "text-cg-sage-dark" : "text-cg-amber-dark"
                              }`}
                          >
                            {accord.parent_b_approved ? (
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Clock className="h-4 w-4" aria-hidden="true" />
                            )}
                            Parent B {accord.parent_b_approved ? "approved" : "not yet approved"}
                          </span>
                        </div>
                        {(accord.event_date || accord.start_date) && (
                          <p className="text-sm text-muted-foreground">
                            {accord.event_date
                              ? `Event date: ${formatDate(accord.event_date)}`
                              : accord.start_date && accord.end_date
                                ? `${formatDate(accord.start_date)} to ${formatDate(accord.end_date)}`
                                : `Starts ${formatDate(accord.start_date as string)}`}
                          </p>
                        )}
                      </div>
                    </div>

                    {accord.children_names && accord.children_names.length > 0 && (
                      <div className="mt-3 pt-3 border-t">
                        <p className="text-sm text-muted-foreground">
                          Children: {accord.children_names.join(", ")}
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <Handshake className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                <h3 className="font-medium text-foreground mb-2">No QuickAccords yet</h3>
                <p className="text-muted-foreground text-sm">
                  When the parents agree on a one-off arrangement, such as a trip or a schedule swap, it appears here.
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Version History Tab */}
        <TabsContent value="versions" className="mt-6">
          {versions.length > 0 ? (
            <div className="space-y-4">
              {versions.map((version, index) => (
                <Card
                  key={version.id}
                  className={index === 0 ? "border-cg-sage-tint bg-cg-sage-subtle/30" : ""}
                >
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center ${index === 0
                            ? "bg-cg-sage-subtle text-cg-sage-dark"
                            : "bg-muted text-muted-foreground"
                            }`}
                        >
                          v{version.version_number}
                        </div>
                        <div>
                          <p className="font-medium flex items-center gap-2">
                            Version {version.version_number}
                            {index === 0 && (
                              <Badge className="bg-cg-sage-subtle text-cg-sage-dark">Current</Badge>
                            )}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Created {formatDate(version.created_at)}
                            {version.created_by_name && ` by ${version.created_by_name}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-sm">
                        <span
                          className={`flex items-center gap-1 ${version.petitioner_approved ? "text-cg-sage-dark" : "text-muted-foreground"
                            }`}
                        >
                          {version.petitioner_approved ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Clock className="h-4 w-4" aria-hidden="true" />
                          )}
                          Petitioner {version.petitioner_approved ? "approved" : "not yet approved"}
                        </span>
                        <span
                          className={`flex items-center gap-1 ${version.respondent_approved ? "text-cg-sage-dark" : "text-muted-foreground"
                            }`}
                        >
                          {version.respondent_approved ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Clock className="h-4 w-4" aria-hidden="true" />
                          )}
                          Respondent {version.respondent_approved ? "approved" : "not yet approved"}
                        </span>
                      </div>
                    </div>
                    {version.version_notes && (
                      <p className="mt-3 text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg">
                        {version.version_notes}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <History className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                <h3 className="font-medium text-foreground mb-2">No versions yet</h3>
                <p className="text-muted-foreground text-sm">
                  Each saved version of the agreement, with its approvals, appears here.
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
