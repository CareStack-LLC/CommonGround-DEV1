"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Bot,
  User,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileText,
  MessageSquare,
  Copy,
  ExternalLink,
  RefreshCw,
  Download,
  Mail,
  Phone,
  Users,
  FileCheck,
  Sparkles,
  Scale,
  Loader2,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useProfessionalAuth } from "../../layout";
import { ConvertToCaseModal } from "@/components/professional/intake/convert-to-case-modal";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface IntakeSession {
  id: string;
  client_name: string;
  client_email: string;
  client_phone?: string;
  status: string;
  intake_type: string;
  created_at: string;
  updated_at: string;
  completed_at?: string;
  message_count: number;
  intake_link: string;
  notes?: string;
}

interface IntakeMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
  created_at: string;
}

interface IntakeSummary {
  client_info: {
    name: string;
    email: string;
    phone?: string;
    address?: string;
  };
  case_overview: string;
  children: Array<{
    name: string;
    age: number;
    special_needs?: string;
  }>;
  current_situation: string;
  goals: string[];
  concerns: string[];
  other_party_info?: string;
  timeline: string;
  recommended_actions: string[];
  confidence_score: number;
}

// These blocks come from ARIA's extraction and are shown as raw JSON, so
// their inner shape is not modelled here.
interface ExtractedData {
  parties: unknown;
  children: unknown[];
  custody_preferences: unknown;
  financial_info: unknown;
  schedule_preferences: unknown;
  special_considerations: string[];
}

interface SessionBundle {
  session: IntakeSession | null;
  messages: IntakeMessage[] | null;
  summary: IntakeSummary | null;
  extractedData: ExtractedData | null;
  outputsLoaded: boolean;
}

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending", color: "bg-cg-amber-subtle text-cg-amber-deep" },
  in_progress: { label: "In progress", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  completed: { label: "Completed", color: "bg-cg-sage-subtle text-cg-sage-dark" },
  reviewed: { label: "Reviewed", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  cancelled: { label: "Cancelled", color: "bg-muted text-foreground" },
};

const CARD = "border border-border bg-white";

/** Fetches the session, its transcript and ARIA outputs. Never sets state. */
async function requestSessionBundle(token: string, sessionId: string): Promise<SessionBundle> {
  const bundle: SessionBundle = {
    session: null,
    messages: null,
    summary: null,
    extractedData: null,
    outputsLoaded: false,
  };
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const sessionResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}`,
      { headers }
    );
    if (sessionResponse.ok) {
      bundle.session = await sessionResponse.json();
    }

    const transcriptResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/transcript`,
      { headers }
    );
    if (transcriptResponse.ok) {
      const transcriptData = await transcriptResponse.json();
      bundle.messages = transcriptData.messages || [];
    }

    const outputsResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/outputs`,
      { headers }
    );
    if (outputsResponse.ok) {
      const outputsData = await outputsResponse.json();
      bundle.summary = outputsData.summary || null;
      bundle.extractedData = outputsData.extracted_data || null;
      bundle.outputsLoaded = true;
    }
  } catch (error) {
    console.error("Error fetching session data:", error);
  }
  return bundle;
}

function formatDate(dateStr: string) {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function IntakeDetailPage() {
  const params = useParams();
  const { token, activeFirm } = useProfessionalAuth();
  const sessionId = params.sessionId as string;

  const [session, setSession] = useState<IntakeSession | null>(null);
  const [messages, setMessages] = useState<IntakeMessage[]>([]);
  const [summary, setSummary] = useState<IntakeSummary | null>(null);
  const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  // Re-fetches keep the current page on screen (no full-page spinner), so a
  // refresh after converting to a case does not unmount the convert dialog.
  const fetchSessionData = useCallback(() => {
    if (!token || !sessionId) return Promise.resolve();
    return requestSessionBundle(token, sessionId).then((bundle) => {
      if (bundle.session) setSession(bundle.session);
      if (bundle.messages) setMessages(bundle.messages);
      if (bundle.outputsLoaded) {
        setSummary(bundle.summary);
        setExtractedData(bundle.extractedData);
      }
      setIsLoading(false);
    });
  }, [token, sessionId]);

  useEffect(() => {
    fetchSessionData();
  }, [fetchSessionData]);

  const copyIntakeLink = () => {
    if (session?.intake_link) {
      navigator.clipboard.writeText(session.intake_link);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshSummary = async () => {
    if (!token || !sessionId) return;

    setIsRefreshing(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/refresh-summary`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (res.ok) {
        const outputsData = await res.json();
        setSummary(outputsData.summary || null);
        setExtractedData(outputsData.extracted_data || null);
      }

      // Also refresh session details
      await fetchSessionData();
    } catch (error) {
      console.error("Error refreshing summary:", error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const markAsReviewed = async () => {
    if (!token || !sessionId) return;

    try {
      await fetch(
        `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/review`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      fetchSessionData();
    } catch (error) {
      console.error("Error marking as reviewed:", error);
    }
  };

  const exportExtractedData = () => {
    if (!extractedData) return;
    const blob = new Blob([JSON.stringify(extractedData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `intake-${sessionId}-extracted-data.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-[50vh]" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage-dark" />
        <p className="text-sm text-muted-foreground">Loading the intake session…</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="text-center py-12">
        <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
        <h1 className="text-lg font-medium text-foreground mb-2">Intake session not found</h1>
        <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
          We couldn&apos;t load this intake session. It may have been removed, or your account may not have access to it.
        </p>
        <Link href="/professional/intake" className={buttonVariants({ variant: "default" })}>
          Back to intake center
        </Link>
      </div>
    );
  }

  const statusConfig = STATUS_CONFIG[session.status] || STATUS_CONFIG.pending;
  const messageCount = session.message_count;

  return (
    <div className="space-y-6">

      {/* Back Link */}
      <Link
        href="/professional/intake"
        className="inline-flex items-center gap-2 min-h-11 text-sm text-foreground font-medium border-b-2 border-transparent hover:border-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={2} />
        <span className="font-sans tracking-wide">Back to intake center</span>
      </Link>

      {/* Header */}
      <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${CARD} rounded-sm p-6`}>
        <div>
          <h1 className="font-serif text-3xl font-bold text-foreground tracking-tight">
            {session.client_name || "Unnamed client"}
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <Badge className={`${statusConfig.color} border font-sans tracking-wide`}>{statusConfig.label}</Badge>
            <span aria-hidden="true" className="text-muted-foreground">|</span>
            <span className="font-sans text-sm text-muted-foreground flex items-center gap-1">
              <Mail className="h-3.5 w-3.5" />
              <span className="sr-only">Email:</span>
              {session.client_email}
            </span>
            {session.client_phone && (
              <>
                <span aria-hidden="true" className="text-muted-foreground">|</span>
                <span className="font-sans text-sm text-muted-foreground flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" />
                  <span className="sr-only">Phone:</span>
                  {session.client_phone}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Convert to Case - primary CTA for completed/reviewed intakes */}
          {(session.status === "completed" || session.status === "reviewed") && (
            <Button
              size="sm"
              className="gap-2 font-sans"
              onClick={() => setShowConvertModal(true)}
            >
              <Scale className="h-4 w-4" strokeWidth={1.5} />
              Convert to case
            </Button>
          )}
          {/* Status-contextual secondary action */}
          {session.status === "pending" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(session.intake_link, "_blank")}
              className="font-sans"
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              Open intake form
            </Button>
          )}
          {session.status === "completed" && (
            <Button
              variant="outline"
              size="sm"
              onClick={markAsReviewed}
              className="border-cg-sage-deep/20 hover:bg-cg-sage-subtle text-cg-sage-deep font-sans"
            >
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Mark as reviewed
            </Button>
          )}
          {session.status === "reviewed" && (
            <div className="flex items-center gap-1.5 text-sm text-cg-sage-deep font-medium bg-cg-sage-subtle border border-cg-sage-tint rounded-sm px-3 py-1.5 font-sans">
              <CheckCircle2 className="h-4 w-4" />
              Reviewed
            </div>
          )}

          <Button variant="outline" size="sm" onClick={copyIntakeLink} className="font-sans">
            {linkCopied ? <CheckCircle2 className="h-4 w-4 mr-2" /> : <Copy className="h-4 w-4 mr-2" />}
            {linkCopied ? "Link copied" : "Copy intake link"}
          </Button>
          <Button variant="outline" size="sm" onClick={refreshSummary} disabled={isRefreshing} className="font-sans">
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
            {isRefreshing ? "Refreshing summary…" : "Refresh summary"}
          </Button>
          <span className="sr-only" aria-live="polite">{linkCopied ? "Intake link copied." : ""}</span>
        </div>
      </div>

      {/* Convert to Case Modal */}
      <ConvertToCaseModal
        open={showConvertModal}
        onClose={() => setShowConvertModal(false)}
        sessionId={sessionId}
        clientName={session.client_name || "Client"}
        token={token}
        firmId={activeFirm?.id}
        onSuccess={() => {
          // The modal shows success + open case button — also refresh session status
          fetchSessionData();
        }}
      />

      {/* Session Info */}
      <div className="grid md:grid-cols-4 gap-4">
        <InfoCard
          label="Created"
          value={formatDate(session.created_at)}
          icon={<Calendar className="h-4 w-4" />}
        />
        <InfoCard
          label="Last updated"
          value={formatDate(session.updated_at)}
          icon={<Clock className="h-4 w-4" />}
        />
        <InfoCard
          label="Messages"
          value={`${messageCount} message${messageCount === 1 ? "" : "s"}`}
          icon={<MessageSquare className="h-4 w-4" />}
        />
        <InfoCard
          label="Type"
          value={session.intake_type.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
          icon={<FileText className="h-4 w-4" />}
        />
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-background/50 border border-border p-1">
          <TabsTrigger
            value="overview"
            className="font-sans data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-foreground/20 data-[state=active]:text-foreground"
          >
            <Sparkles className="h-4 w-4 mr-2" strokeWidth={1.5} />
            ARIA summary
          </TabsTrigger>
          <TabsTrigger
            value="transcript"
            className="font-sans data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-foreground/20 data-[state=active]:text-foreground"
          >
            <MessageSquare className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Transcript
          </TabsTrigger>
          <TabsTrigger
            value="extracted"
            className="font-sans data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-foreground/20 data-[state=active]:text-foreground"
          >
            <FileCheck className="h-4 w-4 mr-2" strokeWidth={1.5} />
            Extracted data
          </TabsTrigger>
        </TabsList>

        {/* AI Summary Tab */}
        <TabsContent value="overview" className="mt-4">
          {summary ? (
            <div className="grid lg:grid-cols-2 gap-4">
              {/* Case Overview */}
              <Card className={CARD}>
                <CardHeader>
                  <CardTitle className="font-serif text-lg font-bold text-foreground">Case overview</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="font-sans text-sm text-foreground leading-relaxed">{summary.case_overview}</p>
                </CardContent>
              </Card>

              {/* Current Situation */}
              <Card className={CARD}>
                <CardHeader>
                  <CardTitle className="font-serif text-lg font-bold text-foreground">Current situation</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="font-sans text-sm text-foreground leading-relaxed">{summary.current_situation}</p>
                </CardContent>
              </Card>

              {/* Children */}
              {summary.children && summary.children.length > 0 && (
                <Card className={CARD}>
                  <CardHeader>
                    <CardTitle className="font-serif text-lg font-bold text-foreground flex items-center gap-2">
                      <Users className="h-5 w-5" strokeWidth={1.5} />
                      Children
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {summary.children.map((child, index) => (
                        <li
                          key={index}
                          className="flex items-center justify-between p-3 bg-background/50 border border-border rounded-sm"
                        >
                          <span className="font-serif font-bold text-foreground">{child.name}</span>
                          <span className="font-sans text-sm text-muted-foreground">
                            Age {child.age}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}

              {/* Goals */}
              <Card className="border border-cg-sage-deep/30 bg-white">
                <CardHeader>
                  <CardTitle className="font-serif text-lg font-bold text-cg-sage-deep">Client goals</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {summary.goals.map((goal, index) => (
                      <li key={index} className="flex items-start gap-2 font-sans text-sm text-foreground">
                        <CheckCircle2 className="h-4 w-4 text-cg-sage-dark mt-0.5 shrink-0" strokeWidth={2} />
                        {goal}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              {/* Concerns */}
              <Card className={CARD}>
                <CardHeader>
                  <CardTitle className="font-serif text-lg font-bold text-foreground">Concerns raised</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {summary.concerns.map((concern, index) => (
                      <li key={index} className="flex items-start gap-2 font-sans text-sm text-foreground">
                        <AlertCircle className="h-4 w-4 text-cg-amber-dark mt-0.5 shrink-0" strokeWidth={2} />
                        {concern}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              {/* Recommended Actions */}
              <Card className={`lg:col-span-2 ${CARD}`}>
                <CardHeader>
                  <CardTitle className="font-serif text-lg font-bold text-foreground">
                    Recommended next steps
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ol className="grid md:grid-cols-2 gap-3">
                    {summary.recommended_actions.map((action, index) => (
                      <li
                        key={index}
                        className="flex items-start gap-3 p-3 bg-background border border-border rounded-sm font-sans text-sm text-foreground"
                      >
                        <span className="font-serif font-bold text-foreground min-w-[24px]">{index + 1}.</span>
                        {action}
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>

              {/* Confidence Score */}
              <Card className="lg:col-span-2 border border-border bg-background">
                <CardContent className="pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-5 w-5 text-foreground" strokeWidth={2} />
                      <span id="aria-confidence-label" className="font-sans text-sm font-bold text-foreground tracking-[0.1em] uppercase">ARIA confidence score</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div
                        role="meter"
                        aria-labelledby="aria-confidence-label"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(summary.confidence_score * 100)}
                        className="w-32 h-2 bg-foreground/20 rounded-full overflow-hidden"
                      >
                        <div
                          className="h-full bg-foreground rounded-full"
                          style={{ width: `${summary.confidence_score * 100}%` }}
                        />
                      </div>
                      <span className="font-mono text-sm font-bold text-foreground">
                        {Math.round(summary.confidence_score * 100)}%
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card className={CARD}>
              <CardContent className="py-12 text-center">
                <Sparkles className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h2 className="font-serif text-lg font-bold text-foreground mb-2">
                  No summary yet
                </h2>
                <p className="font-sans text-muted-foreground mb-4">
                  {session.status === "completed"
                    ? "ARIA is preparing the summary. Refresh the summary to check again."
                    : "ARIA writes a summary here once the client completes the intake."}
                </p>
                {session.status === "completed" && (
                  <Button variant="outline" onClick={refreshSummary} disabled={isRefreshing}>
                    <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
                    {isRefreshing ? "Refreshing summary…" : "Refresh summary"}
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Transcript Tab */}
        <TabsContent value="transcript" className="mt-4">
          <Card className={CARD}>
            <CardHeader>
              <CardTitle className="font-serif text-lg font-bold text-foreground">Conversation transcript</CardTitle>
              <CardDescription className="font-sans text-muted-foreground">
                Full conversation between ARIA and the client.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {messages.length > 0 ? (
                <ScrollArea className="h-[500px] pr-4">
                  <ol className="space-y-4">
                    {messages.map((message) => (
                      <li
                        key={message.id}
                        className={`flex gap-3 ${message.role === "assistant" ? "" : "flex-row-reverse"
                          }`}
                      >
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarFallback
                            className={
                              message.role === "assistant"
                                ? "bg-cg-slate-subtle text-cg-slate"
                                : "bg-cg-sage-subtle text-cg-sage-dark"
                            }
                          >
                            {message.role === "assistant" ? (
                              <Bot className="h-4 w-4" />
                            ) : (
                              <User className="h-4 w-4" />
                            )}
                          </AvatarFallback>
                        </Avatar>
                        <div
                          className={`flex-1 ${message.role === "assistant" ? "pr-12" : "pl-12"
                            }`}
                        >
                          <p className="sr-only">{message.role === "assistant" ? "ARIA" : "Client"}:</p>
                          <div
                            className={`p-3 rounded-lg ${message.role === "assistant"
                              ? "bg-muted"
                              : "bg-cg-sage-subtle"
                              }`}
                          >
                            <p className="text-sm whitespace-pre-wrap">
                              {message.content}
                            </p>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">
                            {formatDate(message.created_at)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </ScrollArea>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <MessageSquare className="h-12 w-12 mx-auto mb-3" />
                  <p>No messages yet. The conversation appears here once the client starts the intake.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Extracted Data Tab */}
        <TabsContent value="extracted" className="mt-4">
          {extractedData ? (
            <div className="space-y-4">
              {/* Parties */}
              {Boolean(extractedData.parties) && (
                <JsonCard title="Party information" data={extractedData.parties} />
              )}

              {/* Children */}
              {extractedData.children && extractedData.children.length > 0 && (
                <JsonCard title="Children" data={extractedData.children} />
              )}

              {/* Custody Preferences */}
              {Boolean(extractedData.custody_preferences) && (
                <JsonCard title="Custody preferences" data={extractedData.custody_preferences} />
              )}

              {/* Schedule Preferences */}
              {Boolean(extractedData.schedule_preferences) && (
                <JsonCard title="Schedule preferences" data={extractedData.schedule_preferences} />
              )}

              {/* Special Considerations */}
              {extractedData.special_considerations &&
                extractedData.special_considerations.length > 0 && (
                  <Card className={CARD}>
                    <CardHeader>
                      <CardTitle className="font-serif text-lg font-bold text-foreground">Special considerations</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ul className="space-y-2">
                        {extractedData.special_considerations.map((item, index) => (
                          <li
                            key={index}
                            className="flex items-start gap-2 font-sans text-sm p-3 bg-background border border-border rounded-sm"
                          >
                            <AlertCircle className="h-4 w-4 text-cg-amber-dark mt-0.5 shrink-0" strokeWidth={2} />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}

              {/* Download Button */}
              <Button variant="outline" onClick={exportExtractedData} className="w-full font-sans">
                <Download className="h-4 w-4 mr-2" />
                Export extracted data (JSON)
              </Button>
            </div>
          ) : (
            <Card className={CARD}>
              <CardContent className="py-12 text-center">
                <FileCheck className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h2 className="font-serif text-lg font-bold text-foreground mb-2">
                  No extracted data yet
                </h2>
                <p className="font-sans text-muted-foreground">
                  ARIA extracts structured data here once the client completes the intake.
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function JsonCard({ title, data }: { title: string; data: unknown }) {
  return (
    <Card className={CARD}>
      <CardHeader>
        <CardTitle className="font-serif text-lg font-bold text-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <pre className="text-sm bg-background/50 border border-border p-3 rounded-sm overflow-auto font-mono">
          {JSON.stringify(data, null, 2)}
        </pre>
      </CardContent>
    </Card>
  );
}

// Info Card Component
function InfoCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="border border-border bg-white">
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 text-muted-foreground mb-1">
          {icon}
          <span className="font-sans text-xs font-bold tracking-[0.1em] uppercase">{label}</span>
        </div>
        <p className="font-serif font-bold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}
