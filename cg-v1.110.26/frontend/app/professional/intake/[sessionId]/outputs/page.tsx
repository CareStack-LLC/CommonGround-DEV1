"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Sparkles,
  FileCheck,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Users,
  Calendar,
  MapPin,
  Clock,
  FileText,
  Clipboard,
  Copy,
  Printer,
  Mail,
  Phone,
  Loader2,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useProfessionalAuth } from "../../../layout";
import { useToast } from "@/hooks/use-toast";
import { ConvertToCaseModal } from "@/components/professional/intake/convert-to-case-modal";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface IntakeSession {
  id: string;
  client_name: string;
  client_email: string;
  status: string;
  intake_type: string;
  created_at: string;
  completed_at?: string;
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
    date_of_birth?: string;
    special_needs?: string;
    school?: string;
    current_custody?: string;
  }>;
  current_situation: string;
  goals: string[];
  concerns: string[];
  other_party_info?: {
    name?: string;
    relationship?: string;
    contact_info?: string;
    concerns?: string[];
  };
  timeline: string;
  urgency_level: "low" | "medium" | "high" | "urgent";
  recommended_actions: string[];
  confidence_score: number;
  key_dates?: Array<{ date: string; description: string }>;
  legal_issues?: string[];
}

interface ExtractedData {
  parties: {
    // Free-form party details from ARIA's extraction; shown as raw JSON.
    petitioner?: unknown;
    respondent?: unknown;
  };
  children: Array<{
    name: string;
    age: number;
    date_of_birth?: string;
    school?: string;
    medical_needs?: string[];
    activities?: string[];
  }>;
  custody_preferences: {
    legal_custody?: string;
    physical_custody?: string;
    schedule_preference?: string;
    exchange_location?: string;
  };
  financial_info: {
    petitioner_income?: number;
    respondent_income?: number;
    child_support_current?: number;
    major_expenses?: string[];
  };
  schedule_preferences: {
    weekday?: string;
    weekend?: string;
    holidays?: string;
    summer?: string;
  };
  special_considerations: string[];
  communication_preferences: string[];
}

interface OutputsBundle {
  session: IntakeSession | null;
  summary: IntakeSummary | null;
  extractedData: ExtractedData | null;
  outputsLoaded: boolean;
}

/** Fetches the session and ARIA outputs. Never sets state. */
async function requestOutputs(token: string, sessionId: string): Promise<OutputsBundle> {
  const bundle: OutputsBundle = { session: null, summary: null, extractedData: null, outputsLoaded: false };
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const sessionResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}`,
      { headers }
    );
    if (sessionResponse.ok) {
      bundle.session = await sessionResponse.json();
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
    console.error("Error fetching outputs:", error);
  }
  return bundle;
}

const URGENCY_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export default function IntakeOutputsPage() {
  const params = useParams();
  const { token, activeFirm } = useProfessionalAuth();
  const { toast } = useToast();
  const sessionId = params.sessionId as string;

  const [session, setSession] = useState<IntakeSession | null>(null);
  const [summary, setSummary] = useState<IntakeSummary | null>(null);
  const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("summary");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showConvertModal, setShowConvertModal] = useState(false);

  // State is only set in the promise callback, so this can run from an effect.
  const fetchData = useCallback(() => {
    if (!token || !sessionId) return Promise.resolve();
    return requestOutputs(token, sessionId).then((bundle) => {
      if (bundle.session) setSession(bundle.session);
      if (bundle.outputsLoaded) {
        setSummary(bundle.summary);
        setExtractedData(bundle.extractedData);
      }
      setIsLoading(false);
    });
  }, [token, sessionId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const refreshOutputs = () => {
    setIsRefreshing(true);
    fetchData().then(() => setIsRefreshing(false));
  };

  const exportAsJson = () => {
    const data = { summary, extracted_data: extractedData };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `intake-outputs-${sessionId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Case overview copied",
      description: "The case overview is on your clipboard.",
    });
  };

  const getUrgencyColor = (level: string) => {
    switch (level) {
      case "urgent":
        return "bg-cg-error-subtle text-cg-error-deep";
      case "high":
        return "bg-cg-amber-subtle text-cg-amber-deep";
      case "medium":
        return "bg-cg-amber-subtle text-cg-amber-deep";
      default:
        return "bg-cg-sage-subtle text-cg-sage-dark";
    }
  };

  const refreshLabel = isRefreshing ? "Refreshing outputs…" : "Refresh outputs";

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-[50vh]" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage-dark" />
        <p className="text-sm text-muted-foreground">Loading ARIA outputs…</p>
      </div>
    );
  }

  if (!summary && !extractedData) {
    return (
      <div className="space-y-6">
        <Link
          href={`/professional/intake/${sessionId}`}
          className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to session
        </Link>

        <Card>
          <CardContent className="py-12 text-center">
            <Sparkles className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h1 className="text-lg font-medium text-foreground mb-2">No ARIA outputs yet</h1>
            <p className="text-muted-foreground mb-4">
              {session?.status === "completed"
                ? "ARIA is still processing this intake. Refresh the outputs in a few minutes."
                : "The summary and extracted data appear here once the client completes the intake."}
            </p>
            <Button variant="outline" onClick={refreshOutputs} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              {refreshLabel}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href={`/professional/intake/${sessionId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground print:hidden"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to session
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Sparkles className="h-8 w-8 text-cg-slate shrink-0" />
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground">ARIA outputs</h1>
            <p className="text-muted-foreground mt-1">
              Summary and extracted data from the intake for {session?.client_name}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={refreshOutputs} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
            {refreshLabel}
          </Button>
          <Button variant="outline" size="sm" onClick={exportAsJson}>
            <Download className="h-4 w-4 mr-2" />
            Export as JSON
          </Button>
        </div>
      </div>

      {/* Confidence Score */}
      {summary && (
        <Card className="bg-cg-slate-tint border-cg-slate-tint">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-cg-slate" />
                <div>
                  <p id="outputs-confidence-label" className="font-medium">ARIA confidence score</p>
                  <p className="text-sm text-muted-foreground">
                    Based on how complete and clear the responses are.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Progress
                  value={summary.confidence_score * 100}
                  aria-labelledby="outputs-confidence-label"
                  className="w-32 h-2"
                />
                <span className="text-lg font-bold text-cg-slate">
                  {Math.round(summary.confidence_score * 100)}%
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="summary">
            <Sparkles className="h-4 w-4 mr-2" />
            ARIA summary
          </TabsTrigger>
          <TabsTrigger value="extracted">
            <FileCheck className="h-4 w-4 mr-2" />
            Extracted data
          </TabsTrigger>
          <TabsTrigger value="actions">
            <Clipboard className="h-4 w-4 mr-2" />
            Next steps
          </TabsTrigger>
        </TabsList>

        {/* Summary Tab */}
        <TabsContent value="summary" className="mt-4 space-y-4">
          {summary && (
            <>
              {/* Client Info Card */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    Client information
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span className="sr-only">Email:</span>
                      <span>{summary.client_info.email}</span>
                    </div>
                    {summary.client_info.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="h-4 w-4 text-muted-foreground" />
                        <span className="sr-only">Phone:</span>
                        <span>{summary.client_info.phone}</span>
                      </div>
                    )}
                    {summary.client_info.address && (
                      <div className="flex items-center gap-2 md:col-span-2">
                        <MapPin className="h-4 w-4 text-muted-foreground" />
                        <span className="sr-only">Address:</span>
                        <span>{summary.client_info.address}</span>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Urgency and Timeline */}
              <div className="grid md:grid-cols-2 gap-4">
                <Card>
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">Urgency level</p>
                        <Badge className={`mt-1 ${getUrgencyColor(summary.urgency_level)}`}>
                          {URGENCY_LABELS[summary.urgency_level] ?? summary.urgency_level}
                        </Badge>
                      </div>
                      <AlertCircle
                        className={`h-8 w-8 ${
                          summary.urgency_level === "urgent" || summary.urgency_level === "high"
                            ? "text-cg-amber-dark"
                            : "text-muted-foreground"
                        }`}
                      />
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">Timeline</p>
                        <p className="font-medium mt-1">{summary.timeline}</p>
                      </div>
                      <Clock className="h-8 w-8 text-muted-foreground" />
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Case Overview */}
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">Case overview</CardTitle>
                    <Button aria-label="Copy case overview"
                      variant="ghost"
                      size="icon"
                      className="print:hidden"
                      onClick={() => copyToClipboard(summary.case_overview)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm">{summary.case_overview}</p>
                </CardContent>
              </Card>

              {/* Current Situation */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Current situation</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm">{summary.current_situation}</p>
                </CardContent>
              </Card>

              {/* Children */}
              {summary.children && summary.children.length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      Children ({summary.children.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-3">
                      {summary.children.map((child, index) => (
                        <li
                          key={index}
                          className="p-3 bg-muted/50 rounded-lg flex items-center justify-between"
                        >
                          <div>
                            <p className="font-medium">{child.name}</p>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground mt-1">
                              <span>Age {child.age}</span>
                              {child.school && (
                                <>
                                  <span aria-hidden="true">|</span>
                                  <span>{child.school}</span>
                                </>
                              )}
                            </div>
                          </div>
                          {child.special_needs && (
                            <Badge variant="outline" className="bg-cg-amber-subtle text-cg-amber-deep">
                              Special needs noted
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}

              {/* Goals and Concerns */}
              <div className="grid md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base text-cg-sage-dark">Client goals</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {summary.goals.map((goal, index) => (
                        <li key={index} className="flex items-start gap-2 text-sm">
                          <CheckCircle2 className="h-4 w-4 text-cg-sage mt-0.5 shrink-0" />
                          {goal}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base text-cg-amber-dark">Concerns raised</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {summary.concerns.map((concern, index) => (
                        <li key={index} className="flex items-start gap-2 text-sm">
                          <AlertCircle className="h-4 w-4 text-cg-amber-dark mt-0.5 shrink-0" />
                          {concern}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              </div>

              {/* Other Party Info */}
              {summary.other_party_info && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Other party information</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2 text-sm">
                      {summary.other_party_info.name && (
                        <p>
                          <span className="text-muted-foreground">Name:</span>{" "}
                          {summary.other_party_info.name}
                        </p>
                      )}
                      {summary.other_party_info.relationship && (
                        <p>
                          <span className="text-muted-foreground">Relationship:</span>{" "}
                          {summary.other_party_info.relationship}
                        </p>
                      )}
                      {summary.other_party_info.concerns && (
                        <div>
                          <span className="text-muted-foreground">Concerns:</span>
                          <ul className="mt-1 space-y-1 pl-4">
                            {summary.other_party_info.concerns.map((concern, i) => (
                              <li key={i} className="list-disc">{concern}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Legal Issues */}
              {summary.legal_issues && summary.legal_issues.length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base text-cg-slate-dark">Legal issues identified</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-wrap gap-2">
                      {summary.legal_issues.map((issue, index) => (
                        <Badge key={index} variant="outline" className="bg-cg-slate-subtle">
                          {issue}
                        </Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>

        {/* Extracted Data Tab */}
        <TabsContent value="extracted" className="mt-4 space-y-4">
          {extractedData && (
            <Accordion type="multiple" defaultValue={["children", "custody"]}>
              {/* Parties */}
              {extractedData.parties && (
                <AccordionItem value="parties">
                  <AccordionTrigger>Party information</AccordionTrigger>
                  <AccordionContent>
                    <pre className="text-sm font-mono bg-muted p-3 rounded-lg overflow-auto">
                      {JSON.stringify(extractedData.parties, null, 2)}
                    </pre>
                  </AccordionContent>
                </AccordionItem>
              )}

              {/* Children */}
              {extractedData.children && extractedData.children.length > 0 && (
                <AccordionItem value="children">
                  <AccordionTrigger>
                    Children ({extractedData.children.length})
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-3">
                      {extractedData.children.map((child, index) => (
                        <Card key={index}>
                          <CardContent className="pt-4">
                            <div className="grid md:grid-cols-2 gap-2 text-sm">
                              <div>
                                <span className="text-muted-foreground">Name:</span>{" "}
                                <span className="font-medium">{child.name}</span>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Age:</span>{" "}
                                <span className="font-medium">{child.age}</span>
                              </div>
                              {child.date_of_birth && (
                                <div>
                                  <span className="text-muted-foreground">DOB:</span>{" "}
                                  <span className="font-medium">{child.date_of_birth}</span>
                                </div>
                              )}
                              {child.school && (
                                <div>
                                  <span className="text-muted-foreground">School:</span>{" "}
                                  <span className="font-medium">{child.school}</span>
                                </div>
                              )}
                              {child.medical_needs && child.medical_needs.length > 0 && (
                                <div className="md:col-span-2">
                                  <span className="text-muted-foreground">Medical:</span>{" "}
                                  {child.medical_needs.join(", ")}
                                </div>
                              )}
                              {child.activities && child.activities.length > 0 && (
                                <div className="md:col-span-2">
                                  <span className="text-muted-foreground">Activities:</span>{" "}
                                  {child.activities.join(", ")}
                                </div>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}

              {/* Custody Preferences */}
              {extractedData.custody_preferences && (
                <AccordionItem value="custody">
                  <AccordionTrigger>Custody preferences</AccordionTrigger>
                  <AccordionContent>
                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                      {extractedData.custody_preferences.legal_custody && (
                        <div className="p-3 bg-muted/50 rounded-lg">
                          <p className="text-muted-foreground text-xs">Legal custody</p>
                          <p className="font-medium">
                            {extractedData.custody_preferences.legal_custody}
                          </p>
                        </div>
                      )}
                      {extractedData.custody_preferences.physical_custody && (
                        <div className="p-3 bg-muted/50 rounded-lg">
                          <p className="text-muted-foreground text-xs">Physical custody</p>
                          <p className="font-medium">
                            {extractedData.custody_preferences.physical_custody}
                          </p>
                        </div>
                      )}
                      {extractedData.custody_preferences.schedule_preference && (
                        <div className="p-3 bg-muted/50 rounded-lg md:col-span-2">
                          <p className="text-muted-foreground text-xs">Schedule preference</p>
                          <p className="font-medium">
                            {extractedData.custody_preferences.schedule_preference}
                          </p>
                        </div>
                      )}
                      {extractedData.custody_preferences.exchange_location && (
                        <div className="p-3 bg-muted/50 rounded-lg md:col-span-2">
                          <p className="text-muted-foreground text-xs">Handoff location</p>
                          <p className="font-medium">
                            {extractedData.custody_preferences.exchange_location}
                          </p>
                        </div>
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}

              {/* Schedule Preferences */}
              {extractedData.schedule_preferences && (
                <AccordionItem value="schedule">
                  <AccordionTrigger>Schedule preferences</AccordionTrigger>
                  <AccordionContent>
                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                      {Object.entries(extractedData.schedule_preferences).map(([key, value]) => (
                        value && (
                          <div key={key} className="p-3 bg-muted/50 rounded-lg">
                            <p className="text-muted-foreground text-xs capitalize">{key}</p>
                            <p className="font-medium">{value}</p>
                          </div>
                        )
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}

              {/* Financial Info */}
              {extractedData.financial_info && (
                <AccordionItem value="financial">
                  <AccordionTrigger>Financial information</AccordionTrigger>
                  <AccordionContent>
                    <pre className="text-sm font-mono bg-muted p-3 rounded-lg overflow-auto">
                      {JSON.stringify(extractedData.financial_info, null, 2)}
                    </pre>
                  </AccordionContent>
                </AccordionItem>
              )}

              {/* Special Considerations */}
              {extractedData.special_considerations &&
                extractedData.special_considerations.length > 0 && (
                  <AccordionItem value="special">
                    <AccordionTrigger>Special considerations</AccordionTrigger>
                    <AccordionContent>
                      <ul className="space-y-2">
                        {extractedData.special_considerations.map((item, index) => (
                          <li
                            key={index}
                            className="flex items-start gap-2 p-2 bg-cg-amber-subtle rounded-lg text-sm"
                          >
                            <AlertCircle className="h-4 w-4 text-cg-amber-dark mt-0.5 shrink-0" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </AccordionContent>
                  </AccordionItem>
                )}
            </Accordion>
          )}
        </TabsContent>

        {/* Actions Tab */}
        <TabsContent value="actions" className="mt-4 space-y-4">
          {summary && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base text-cg-slate-dark">
                    Recommended next steps
                  </CardTitle>
                  <CardDescription>
                    Action items ARIA suggests based on the intake.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ol className="space-y-3">
                    {summary.recommended_actions.map((action, index) => (
                      <li
                        key={index}
                        className="flex items-start gap-3 p-3 bg-cg-slate-tint rounded-lg"
                      >
                        <span aria-hidden="true" className="flex items-center justify-center w-6 h-6 rounded-full bg-white text-cg-slate-dark text-sm font-medium shrink-0">
                          {index + 1}
                        </span>
                        <p className="text-sm">{action}</p>
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>

              {/* Key Dates */}
              {summary.key_dates && summary.key_dates.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                      <Calendar className="h-4 w-4" />
                      Key dates
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {summary.key_dates.map((item, index) => (
                        <div
                          key={index}
                          className="flex items-center gap-3 p-2 border rounded-lg"
                        >
                          <Badge variant="outline">{item.date}</Badge>
                          <span className="text-sm">{item.description}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Quick Actions */}
              <Card className="print:hidden">
                <CardHeader>
                  <CardTitle className="text-base">Quick actions</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid md:grid-cols-2 gap-3">
                    <Button variant="outline" className="justify-start" onClick={() => setShowConvertModal(true)}>
                      <FileText className="h-4 w-4 mr-2" />
                      Create case from intake
                    </Button>
                    <Button variant="outline" className="justify-start">
                      <Calendar className="h-4 w-4 mr-2" />
                      Schedule consultation
                    </Button>
                    <Button variant="outline" className="justify-start">
                      <Mail className="h-4 w-4 mr-2" />
                      Send follow-up email
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => window.print()}>
                      <Printer className="h-4 w-4 mr-2" />
                      Print summary
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <ConvertToCaseModal
                open={showConvertModal}
                onClose={() => setShowConvertModal(false)}
                sessionId={sessionId}
                clientName={session?.client_name || "Client"}
                token={token}
                firmId={activeFirm?.id}
                onSuccess={() => {
                  fetchData();
                }}
              />

            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
