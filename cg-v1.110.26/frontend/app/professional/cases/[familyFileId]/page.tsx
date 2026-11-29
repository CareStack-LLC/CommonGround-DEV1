"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  FolderOpen,
  ArrowLeft,
  Users,
  Calendar,
  MessageSquare,
  FileText,
  BarChart3,
  ChevronRight,
  Download,
  DollarSign,
  Files,
  Briefcase,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProfessionalAuth } from "../../layout";
import { CaseTimelineTab } from "@/components/professional/case-view/case-timeline-tab";
import { ClientCommunicationTab } from "@/components/professional/case-view/client-communication-tab";
import { CaseOverviewTab } from "@/components/professional/case-view/case-overview-tab";
import { DocumentList } from "@/components/professional/document-list";
import { CaseDetailSkeleton } from "@/components/professional/case-detail-skeleton";
import { ComplianceReportGenerator } from "@/components/professional/compliance-report-generator";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CaseAssignment {
  id: string;
  professional_id: string;
  firm_id?: string;
  family_file_id: string;
  assignment_role: string;
  representing: string;
  access_scopes: string[];
  can_control_aria: boolean;
  can_message_client: boolean;
  status: string;
  assigned_at: string;
  family_file_number?: string;
  family_file_title?: string;
  firm_name?: string;
}

interface TimelineSummary {
  total_events: number;
  messages: number;
  exchanges: number;
  agreements: number;
  court_events: number;
}

const TAB_TRIGGER_CLASS =
  "data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-[3px] data-[state=active]:border-foreground rounded-none border-0 border-b-[3px] border-transparent -mb-[2px] pb-4 px-6 min-h-11 font-sans font-semibold text-muted-foreground data-[state=active]:text-foreground hover:text-foreground transition-colors text-sm";

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  withdrawn: "Withdrawn",
};

export default function CaseDetailPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [caseData, setCaseData] = useState<CaseAssignment | null>(null);
  // The summary is fetched for parity with the timeline view; it isn't shown on this page yet.
  const [, setTimelineSummary] = useState<TimelineSummary | null>(null);
  const [showComplianceReport, setShowComplianceReport] = useState(false);

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchCaseData = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}`;
    const headers = { Authorization: `Bearer ${token}` };

    return (async () => {
      // Fetch case assignment
      const caseResponse = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}`, { headers });
      if (caseResponse.ok) {
        setCaseData(await caseResponse.json());
      }

      // Fetch timeline summary
      const summaryResponse = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/timeline/summary`,
        { headers }
      );
      if (summaryResponse.ok) {
        setTimelineSummary(await summaryResponse.json());
      }
    })()
      .catch((error) => {
        console.error("Error fetching case data:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token]);

  useEffect(() => {
    fetchCaseData();
  }, [fetchCaseData]);

  const roleLabels: Record<string, string> = {
    lead_attorney: "Lead attorney",
    associate: "Associate",
    paralegal: "Paralegal",
    mediator: "Mediator",
    parenting_coordinator: "Parenting coordinator",
    intake_coordinator: "Intake coordinator",
  };

  const representingLabels: Record<string, string> = {
    parent_a: "Petitioner",
    parent_b: "Respondent",
    both: "Both parties",
    court: "Court",
  };

  if (isLoading) {
    return <CaseDetailSkeleton />;
  }

  if (!caseData) {
    return (
      <div className="text-center py-12" role="alert">
        <FolderOpen className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
        <h1 className="text-lg font-medium text-foreground mb-2">We couldn&apos;t open this case file</h1>
        <p className="text-muted-foreground mb-4">
          You may not have access to it, or it may no longer exist. Return to your case files to choose another.
        </p>
        <Link href="/professional/cases" className={buttonVariants()}>
          Back to case files
        </Link>
      </div>
    );
  }

  const statusLabel = STATUS_LABELS[caseData.status] || caseData.status;

  return (
    <div className="min-h-screen font-sans">
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {/* Back link */}
          <Link
            href="/professional/cases"
            className="inline-flex items-center gap-2 min-h-11 text-sm font-sans font-medium text-foreground hover:text-cg-sage transition-colors mb-8"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="underline underline-offset-4 decoration-foreground/30">Back to case files</span>
          </Link>

          {/* Case header */}
          <div className="mb-10 border-t-[3px] border-foreground pt-6">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="flex items-start gap-6">
                <Briefcase className="h-10 w-10 text-foreground shrink-0 mt-1" strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <div className="flex items-baseline gap-3 mb-2">
                    <span className="text-xs font-sans font-semibold text-muted-foreground tracking-widest uppercase">
                      {caseData.family_file_number
                        ? `Case no. ${caseData.family_file_number}`
                        : "Case no. not recorded"}
                    </span>
                    <div className="h-px w-8 bg-foreground/20" aria-hidden="true"></div>
                  </div>
                  <h1 className="text-4xl lg:text-5xl font-serif font-bold text-slate-900 mb-3 leading-tight tracking-tight">
                    {caseData.family_file_title || caseData.family_file_number || `${familyFileId.slice(0, 8).toUpperCase()}`}
                  </h1>
                  <div className="flex flex-wrap items-center gap-3">
                    <Badge className="bg-foreground text-background hover:bg-foreground font-sans font-medium px-3 py-1 text-xs rounded-sm">
                      {statusLabel}
                    </Badge>
                    <div className="h-4 w-px bg-slate-300" aria-hidden="true"></div>
                    <span className="text-sm font-sans text-slate-600 flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                      {representingLabels[caseData.representing] || caseData.representing}
                    </span>
                    <div className="h-4 w-px bg-slate-300" aria-hidden="true"></div>
                    <span className="text-sm font-sans text-slate-600 font-medium">
                      {roleLabels[caseData.assignment_role] || caseData.assignment_role}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick actions — evidence & reports only */}
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => setShowComplianceReport(true)}
                  className="font-sans font-semibold px-5 gap-2"
                >
                  <Download className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Generate compliance report
                </Button>
                <Link
                  href={`/professional/cases/${familyFileId}/exports`}
                  className={buttonVariants({
                    variant: "outline",
                    className: "font-sans font-semibold px-5 text-foreground gap-2",
                  })}
                >
                  <Files className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Export court package
                </Link>
              </div>
            </div>
          </div>

          {/* Navigation tabs */}
          <Tabs defaultValue="overview" className="space-y-8">
            <div className="border-b-2 border-slate-200">
              <TabsList className="bg-transparent border-none p-0 h-auto w-full justify-start gap-0 overflow-x-auto">
                <TabsTrigger value="overview" className={TAB_TRIGGER_CLASS}>
                  Overview
                </TabsTrigger>
                <TabsTrigger value="timeline" className={TAB_TRIGGER_CLASS}>
                  Timeline
                </TabsTrigger>
                <TabsTrigger value="communications" className={TAB_TRIGGER_CLASS}>
                  Client communication
                </TabsTrigger>
                <TabsTrigger value="documents" className={TAB_TRIGGER_CLASS}>
                  Documents
                </TabsTrigger>
                <TabsTrigger value="compliance" className={TAB_TRIGGER_CLASS}>
                  Case records
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="overview" className="m-0 outline-none">
              <CaseOverviewTab familyFileId={familyFileId} token={token || ""} />
            </TabsContent>

            <TabsContent value="timeline" className="m-0 outline-none">
              <CaseTimelineTab familyFileId={familyFileId} token={token || ""} />
            </TabsContent>

            <TabsContent value="communications" className="m-0 outline-none">
              <ClientCommunicationTab familyFileId={familyFileId} token={token || ""} />
            </TabsContent>

            <TabsContent value="documents" className="m-0 outline-none">
              <DocumentList familyFileId={familyFileId} token={token || ""} />
            </TabsContent>

            {/* Case records — read-only evidence views */}
            <TabsContent value="compliance" className="m-0 outline-none">
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                <NavigationCard
                  title="Compliance"
                  description="Parenting plan adherence: handoffs, expenses and communication"
                  icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/compliance`}
                />
                <NavigationCard
                  title="ClearFund record"
                  description="Read-only log of shared expenses, contributions and child-support history"
                  icon={<DollarSign className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/clearfund`}
                />
                <NavigationCard
                  title="Agreement (read-only)"
                  description="Current parenting agreement as filed. It can't be edited from this portal."
                  icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/agreement`}
                />
                <NavigationCard
                  title="Handoff history"
                  description="Past and scheduled handoffs, with GPS check-ins where recorded"
                  icon={<Calendar className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/schedule`}
                />
                <NavigationCard
                  title="Parent communications"
                  description="Messages between the parents, with ARIA intervention markers"
                  icon={<MessageSquare className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/communications`}
                />
                <NavigationCard
                  title="Court package export"
                  description="Compile the timeline, messages and documents into a SHA-256 verified package"
                  icon={<Download className="h-6 w-6" aria-hidden="true" />}
                  href={`/professional/cases/${familyFileId}/exports`}
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Compliance Report Dialog */}
      <ComplianceReportGenerator
        open={showComplianceReport}
        onClose={() => setShowComplianceReport(false)}
        familyFileId={familyFileId}
        caseName={caseData.family_file_number || familyFileId.slice(0, 8).toUpperCase()}
        token={token || ""}
      />
    </div>
  );
}

// Navigation card: links to a read-only case record view
function NavigationCard({
  title,
  description,
  icon,
  href,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  href: string;
}) {
  return (
    <Link href={href} className="group block h-full rounded-[var(--portal-radius-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2">
      <Card className="h-full bg-white border border-slate-200 transition-colors group-hover:border-cg-sage">
        <CardContent className="pt-6 pb-6">
          <div className="flex items-start justify-between mb-4">
            <span className="text-cg-sage">{icon}</span>
            <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-colors" strokeWidth={2} aria-hidden="true" />
          </div>
          <h3 className="font-serif font-bold text-slate-900 text-lg leading-tight mb-2">{title}</h3>
          <p className="font-sans text-sm text-slate-600 leading-relaxed">{description}</p>
        </CardContent>
      </Card>
    </Link>
  );
}
