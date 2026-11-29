"use client";

import { useState, useEffect, type ComponentProps } from "react";
import Link from "next/link";
import {
    FileText,
    DollarSign,
    Bot,
    AlertTriangle,
    Calendar,
    Clock,
    CheckCircle2,
    MessageSquare,
    Plus,
    ArrowRight,
    Shield,
    Circle,
    Scale,
    PenLine,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
    DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { EventForm } from "@/components/professional/event-form";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CaseOverviewTabProps {
    familyFileId: string;
    token: string;
}

interface AgreementSummary {
    summary?: string;
    key_points?: string[];
}

interface AgreementListItem {
    id?: string;
    status?: string;
}

interface FinancialStats {
    total_obligations?: number;
    total_amount?: number;
    amount_funded?: number;
    pending_count?: number;
    parent_a_compliance?: number;
    parent_b_compliance?: number;
    top_category?: string;
}

interface AriaMetrics {
    total_messages?: number;
    flagged_messages?: number;
    good_faith_score?: number | null;
    v2_category_breakdown?: Record<string, number> | null;
}

interface AriaAnalysis {
    professional_recommendation?: string;
}

interface CaseExchange {
    id: string;
    scheduled_date?: string;
    scheduled_time?: string;
    location_name?: string;
    exchange_type?: string;
    status?: string;
}

interface CaseTask {
    id: string;
    title: string;
    due_date?: string | null;
}

interface OverviewData {
    agreementSummary: AgreementSummary | null;
    financialStats: FinancialStats | null;
    ariaMetrics: AriaMetrics | null;
    ariaAnalysis: AriaAnalysis | null;
    exchanges: CaseExchange[];
    tasks: CaseTask[];
}

type EventFormSubmitData = Parameters<ComponentProps<typeof EventForm>["onSubmit"]>[0];

const EMPTY_DATA: OverviewData = {
    agreementSummary: null,
    financialStats: null,
    ariaMetrics: null,
    ariaAnalysis: null,
    exchanges: [],
    tasks: [],
};

/** Parse "2026-03-04" as a local day (not UTC midnight), anything else as a timestamp. */
function parseDay(value?: string | null): Date | null {
    if (!value) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

function formatFullDate(value?: string | null): string {
    const d = parseDay(value);
    return d ? d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "Date not recorded";
}

function humanize(value: string): string {
    const text = value.replace(/_/g, " ").trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDollars(amount: number): string {
    const rounded = Math.round(amount * 100) / 100;
    return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function toPercent(ratio?: number | null): number | null {
    if (ratio === undefined || ratio === null || Number.isNaN(ratio)) return null;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

async function loadOverview(familyFileId: string, token: string): Promise<OverviewData> {
    const headers = { Authorization: `Bearer ${token}` };
    const data: OverviewData = { ...EMPTY_DATA };
    try {
        // 1. Active agreement and summary
        const agreementRes = await fetch(`${API_BASE}/api/v1/agreements/family-file/${familyFileId}`, { headers });
        if (agreementRes.ok) {
            const agreements: AgreementListItem[] | AgreementListItem = await agreementRes.json();
            const activeItem = Array.isArray(agreements)
                ? agreements.find((a) => a.status === "active") || agreements[0]
                : agreements;

            if (activeItem?.id) {
                const summaryRes = await fetch(`${API_BASE}/api/v1/agreements/${activeItem.id}/quick-summary`, { headers });
                if (summaryRes.ok) data.agreementSummary = await summaryRes.json();
            }
        }

        // 2. ClearFund stats
        const financialRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance/financials`, { headers });
        if (financialRes.ok) data.financialStats = await financialRes.json();

        // 3. ARIA metrics and analysis
        const ariaMetricsRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/metrics`, { headers });
        if (ariaMetricsRes.ok) data.ariaMetrics = await ariaMetricsRes.json();

        const ariaAnalysisRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/analysis`, { headers });
        if (ariaAnalysisRes.ok) data.ariaAnalysis = await ariaAnalysisRes.json();

        // 4. Handoffs (past 14 days + upcoming 14 days)
        const exchangesRes = await fetch(`${API_BASE}/api/v1/exchanges/case/${familyFileId}/history?days=14&upcoming_days=14`, { headers });
        if (exchangesRes.ok) {
            const body = await exchangesRes.json();
            const list = Array.isArray(body) ? body : body?.exchanges;
            data.exchanges = Array.isArray(list) ? list : [];
        }

        // 5. Tasks
        const tasksRes = await fetch(`${API_BASE}/api/v1/professional/tasks?case_id=${familyFileId}&completed=false`, { headers });
        if (tasksRes.ok) {
            const body = await tasksRes.json();
            data.tasks = Array.isArray(body) ? body : [];
        }
    } catch (error) {
        console.error("Error fetching overview data:", error);
    }
    return data;
}

export function CaseOverviewTab({ familyFileId, token }: CaseOverviewTabProps) {
    const [data, setData] = useState<OverviewData>(EMPTY_DATA);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [reloadCount, setReloadCount] = useState(0);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const loading = loadedKey !== requestKey;

    // Quick action states
    const [showAddTask, setShowAddTask] = useState(false);
    const [showAddEvent, setShowAddEvent] = useState(false);
    const [taskForm, setTaskForm] = useState({ title: "", priority: "medium", due_date: "" });
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [taskError, setTaskError] = useState<string | null>(null);

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadOverview(familyFileId, token).then((result) => {
            if (cancelled) return;
            setData(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

    const refresh = () => setReloadCount((n) => n + 1);

    const handleCreateTask = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!taskForm.title.trim()) return;
        setIsSubmitting(true);
        setTaskError(null);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/tasks`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    ...taskForm,
                    case_id: familyFileId,
                }),
            });
            if (res.ok) {
                setShowAddTask(false);
                setTaskForm({ title: "", priority: "medium", due_date: "" });
                refresh();
            } else {
                setTaskError("We couldn't create this task. Check the details and try again.");
            }
        } catch (error) {
            console.error("Error creating task:", error);
            setTaskError("We couldn't create this task. Check your connection and try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCreateEvent = async (eventData: EventFormSubmitData) => {
        setIsSubmitting(true);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/events`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    ...eventData,
                    family_file_id: familyFileId,
                }),
            });
            if (res.ok) {
                setShowAddEvent(false);
                refresh();
            }
        } catch (error) {
            console.error("Error creating event:", error);
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="space-y-6" role="status" aria-label="Loading the case overview">
                <span className="sr-only">Loading the case overview…</span>
                <Skeleton className="h-96 w-full rounded-sm" />
                <div className="grid lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 space-y-6">
                        <Skeleton className="h-64 w-full rounded-sm" />
                        <Skeleton className="h-64 w-full rounded-sm" />
                    </div>
                    <Skeleton className="h-96 w-full rounded-sm" />
                </div>
            </div>
        );
    }

    const { agreementSummary, financialStats, ariaMetrics, ariaAnalysis, exchanges, tasks } = data;

    const totalAmount = financialStats?.total_amount ?? 0;
    const fundedPct =
        financialStats && totalAmount > 0 ? toPercent((financialStats.amount_funded ?? 0) / totalAmount) : null;
    const parentAPct = totalAmount > 0 ? toPercent(financialStats?.parent_a_compliance) : null;
    const parentBPct = totalAmount > 0 ? toPercent(financialStats?.parent_b_compliance) : null;
    const pendingCount = financialStats?.pending_count ?? 0;
    const topCategory =
        financialStats?.top_category && financialStats.top_category !== "None"
            ? humanize(financialStats.top_category)
            : "Not recorded";
    const categories = ariaMetrics?.v2_category_breakdown ? Object.keys(ariaMetrics.v2_category_breakdown).slice(0, 3) : [];
    const goodFaith = ariaMetrics?.good_faith_score;

    const actionLinkClass = cn(
        buttonVariants({ variant: "outline" }),
        "w-full justify-start text-sm font-medium text-foreground"
    );

    return (
        <div className="space-y-8">
            {/* Agreement summary */}
            <Card className="border border-border bg-card overflow-hidden">
                <CardHeader className="pb-4 border-b border-border">
                    <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-4">
                            <FileText className="h-6 w-6 text-cg-amber shrink-0" strokeWidth={1.5} aria-hidden="true" />
                            <div>
                                <CardTitle className="text-2xl font-serif font-bold text-foreground leading-tight">
                                    Agreement summary
                                </CardTitle>
                                <CardDescription className="mt-1 font-sans text-muted-foreground">
                                    Summary of the parenting plan provisions
                                </CardDescription>
                            </div>
                        </div>
                        <Link
                            href={`/professional/cases/${familyFileId}/agreement`}
                            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "font-sans text-cg-amber font-semibold border border-border")}
                        >
                            Read the full agreement <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                    </div>
                </CardHeader>

                <CardContent className="pt-8 pb-8">
                    <div className="grid lg:grid-cols-5 gap-10">
                        <div className="lg:col-span-3 space-y-6">
                            <div className="prose prose-lg max-w-none">
                                <div className="font-serif text-foreground leading-relaxed text-base">
                                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                        {agreementSummary?.summary ||
                                            "No agreement summary has been generated for this case. It will appear here after the parenting plan is finalized."}
                                    </ReactMarkdown>
                                </div>
                            </div>

                            {agreementSummary?.key_points && agreementSummary.key_points.length > 0 && (
                                <div className="pt-6 border-t border-border">
                                    <h4 className="font-sans text-sm font-bold text-foreground mb-4">
                                        Key provisions
                                    </h4>
                                    <ul className="grid sm:grid-cols-2 gap-4">
                                        {agreementSummary.key_points.slice(0, 4).map((point, idx) => (
                                            <li key={idx} className="flex items-start gap-3">
                                                <CheckCircle2 className="mt-0.5 h-4 w-4 text-cg-amber shrink-0" strokeWidth={2} aria-hidden="true" />
                                                <span className="font-sans text-sm text-foreground leading-relaxed">{point}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>

                        {/* Contribution sidebar */}
                        <div className="lg:col-span-2 space-y-6">
                            <div className="p-6 bg-cg-amber-subtle border border-border rounded-sm">
                                <h4 className="font-sans text-sm font-bold text-foreground mb-5">
                                    Shared expense contributions
                                </h4>
                                <div className="space-y-5">
                                    <div>
                                        <div className="flex justify-between items-baseline mb-2">
                                            <span className="font-sans text-sm text-muted-foreground font-medium">Funded overall</span>
                                            <span className="font-serif text-2xl font-bold text-foreground">
                                                {fundedPct !== null ? `${fundedPct}%` : "Not recorded"}
                                            </span>
                                        </div>
                                        {fundedPct !== null && (
                                            <div
                                                className="h-2 bg-card border border-border rounded-full overflow-hidden"
                                                role="progressbar"
                                                aria-label="Funded overall"
                                                aria-valuenow={fundedPct}
                                                aria-valuemin={0}
                                                aria-valuemax={100}
                                            >
                                                <div className="h-full bg-cg-amber" style={{ width: `${fundedPct}%` }} />
                                            </div>
                                        )}
                                    </div>

                                    <div className="pt-4 border-t border-border">
                                        <div className="grid grid-cols-2 gap-4">
                                            {[
                                                { label: "Parent A", pct: parentAPct, bar: "bg-cg-slate" },
                                                { label: "Parent B", pct: parentBPct, bar: "bg-cg-sage" },
                                            ].map((p) => (
                                                <div key={p.label}>
                                                    <span className="font-sans text-xs text-muted-foreground block mb-2">
                                                        {p.label} share funded
                                                    </span>
                                                    {p.pct !== null ? (
                                                        <>
                                                            <div
                                                                className="h-2 bg-card border border-border rounded-full overflow-hidden"
                                                                role="progressbar"
                                                                aria-label={`${p.label} share funded`}
                                                                aria-valuenow={p.pct}
                                                                aria-valuemin={0}
                                                                aria-valuemax={100}
                                                            >
                                                                <div className={cn("h-full", p.bar)} style={{ width: `${p.pct}%` }} />
                                                            </div>
                                                            <span className="font-sans text-sm font-bold text-foreground mt-1 block">{p.pct}%</span>
                                                        </>
                                                    ) : (
                                                        <span className="font-sans text-sm text-muted-foreground">Not recorded</span>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {pendingCount > 0 && (
                                <div className="p-5 bg-card border border-border rounded-sm">
                                    <div className="flex items-start gap-4">
                                        <AlertTriangle className="h-5 w-5 text-cg-amber shrink-0 mt-0.5" strokeWidth={2} aria-hidden="true" />
                                        <div>
                                            <h5 className="font-sans text-sm font-bold text-foreground mb-1">Waiting for review</h5>
                                            <p className="font-sans text-sm text-muted-foreground leading-relaxed">
                                                {pendingCount} shared {pendingCount === 1 ? "expense is" : "expenses are"} not yet fully funded.
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </CardContent>
            </Card>

            <div className="grid lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-8">
                    {/* Handoffs */}
                    <Card className="border border-border bg-card">
                        <CardHeader className="pb-4 border-b border-border">
                            <div className="flex items-center justify-between gap-4">
                                <div>
                                    <CardTitle className="font-serif text-xl font-bold text-foreground">
                                        Handoffs
                                    </CardTitle>
                                    <CardDescription className="font-sans text-muted-foreground mt-1">
                                        Past 14 days and next 14 days · {exchanges.length} {exchanges.length === 1 ? "handoff" : "handoffs"}
                                    </CardDescription>
                                </div>
                                <Link
                                    href={`/professional/cases/${familyFileId}/schedule`}
                                    className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "font-sans font-medium text-cg-amber")}
                                >
                                    View full schedule
                                </Link>
                            </div>
                        </CardHeader>
                        <CardContent className="p-0">
                            {exchanges.length > 0 ? (
                                <ul className="divide-y divide-border">
                                    {exchanges.map((ex) => {
                                        const day = parseDay(ex.scheduled_date);
                                        const status = ex.status || "scheduled";
                                        return (
                                            <li key={ex.id} className="p-5 flex items-center justify-between gap-4">
                                                <div className="flex items-center gap-5">
                                                    <div className="flex flex-col items-center justify-center w-16 h-16 rounded-sm bg-cg-amber-subtle border border-border" aria-hidden="true">
                                                        <span className="font-sans text-xs uppercase font-bold text-cg-amber">
                                                            {day ? day.toLocaleDateString("en-US", { month: "short" }) : "—"}
                                                        </span>
                                                        <span className="font-serif text-2xl font-bold text-foreground leading-none">
                                                            {day ? day.getDate() : ""}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <p className="font-sans text-sm font-semibold text-foreground mb-1">
                                                            {ex.exchange_type ? humanize(ex.exchange_type) : "Handoff"}
                                                        </p>
                                                        <p className="font-sans text-sm text-muted-foreground mb-1">
                                                            {formatFullDate(ex.scheduled_date)}
                                                        </p>
                                                        <div className="flex items-center gap-3 text-sm text-muted-foreground">
                                                            {ex.scheduled_time && (
                                                                <span className="flex items-center gap-1.5">
                                                                    <Clock className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                                                                    {ex.scheduled_time}
                                                                </span>
                                                            )}
                                                            {ex.scheduled_time && ex.location_name && <span aria-hidden="true">•</span>}
                                                            {ex.location_name && <span className="line-clamp-1">{ex.location_name}</span>}
                                                        </div>
                                                    </div>
                                                </div>
                                                <Badge
                                                    className={
                                                        status === "completed"
                                                            ? "bg-cg-sage-subtle text-cg-sage-deep border border-border font-sans font-semibold"
                                                            : "bg-cg-slate-subtle text-foreground border border-border font-sans font-semibold"
                                                    }
                                                >
                                                    {humanize(status)}
                                                </Badge>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : (
                                <div className="p-12 text-center">
                                    <Calendar className="h-12 w-12 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                                    <p className="font-sans text-muted-foreground">
                                        No handoffs in the past 14 days or the next 14 days. Scheduled handoffs will appear here.
                                    </p>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <div className="grid sm:grid-cols-2 gap-6">
                        {/* ClearFund summary */}
                        <Card className="border border-border bg-card">
                            <CardHeader className="pb-3">
                                <CardTitle className="font-sans text-base font-bold text-foreground flex items-center gap-2">
                                    <DollarSign className="h-4 w-4 text-cg-sage" strokeWidth={2.5} aria-hidden="true" />
                                    ClearFund
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div>
                                    <p className="font-serif text-3xl font-bold text-foreground mb-1">
                                        {financialStats ? formatDollars(totalAmount) : "Not recorded"}
                                    </p>
                                    <p className="font-sans text-sm text-muted-foreground">
                                        Total shared expenses
                                        {financialStats?.total_obligations !== undefined &&
                                            ` · ${financialStats.total_obligations} ${financialStats.total_obligations === 1 ? "expense" : "expenses"}`}
                                    </p>
                                </div>
                                <dl className="pt-3 border-t border-border space-y-2 text-sm">
                                    <div className="flex justify-between items-center">
                                        <dt className="font-sans text-muted-foreground">Funded</dt>
                                        <dd>
                                            <Badge variant="outline" className="bg-card border-border text-cg-sage-deep font-sans font-bold text-xs">
                                                {fundedPct !== null ? `${fundedPct}%` : "Not recorded"}
                                            </Badge>
                                        </dd>
                                    </div>
                                    <div className="flex justify-between">
                                        <dt className="font-sans text-muted-foreground">Most common category</dt>
                                        <dd className="font-sans font-semibold text-foreground">{topCategory}</dd>
                                    </div>
                                    <div className="flex justify-between">
                                        <dt className="font-sans text-muted-foreground">Not yet fully funded</dt>
                                        <dd className="font-sans font-semibold text-foreground">
                                            {financialStats ? `${pendingCount} ${pendingCount === 1 ? "expense" : "expenses"}` : "Not recorded"}
                                        </dd>
                                    </div>
                                </dl>
                            </CardContent>
                        </Card>

                        {/* ARIA */}
                        <Card className="border border-border bg-card">
                            <CardHeader className="pb-3">
                                <CardTitle className="font-sans text-base font-bold text-foreground flex items-center gap-2">
                                    <Bot className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                                    ARIA analysis
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="flex items-end justify-between gap-4">
                                    <div>
                                        <p className="font-serif text-3xl font-bold text-foreground mb-1">
                                            {ariaMetrics?.total_messages ?? "—"}
                                        </p>
                                        <p className="font-sans text-sm text-muted-foreground">Messages reviewed (last 30 days)</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="font-serif text-2xl font-bold text-foreground">
                                            {goodFaith !== undefined && goodFaith !== null ? `${goodFaith}` : "—"}
                                        </p>
                                        <p className="font-sans text-sm text-muted-foreground">Good-faith score (0–100)</p>
                                    </div>
                                </div>
                                <div className="pt-3 border-t border-border">
                                    {categories.length > 0 && (
                                        <div className="flex flex-wrap gap-2 mb-3">
                                            {categories.map((cat) => (
                                                <Badge key={cat} variant="outline" className="bg-card border-border font-sans text-xs font-medium">
                                                    {humanize(cat)}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                    <p className="font-sans text-sm text-muted-foreground leading-relaxed">
                                        {ariaAnalysis?.professional_recommendation ||
                                            "No ARIA analysis has been generated for this case."}
                                    </p>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                </div>

                {/* Right sidebar */}
                <div className="space-y-6">
                    <Card className="border border-border bg-card">
                        <CardHeader className="pb-4 border-b border-border">
                            <CardTitle className="font-serif text-lg font-bold text-foreground">Case actions</CardTitle>
                        </CardHeader>
                        <CardContent className="pt-5 space-y-3">
                            <Link href={`/professional/cases/${familyFileId}/messages`} className={actionLinkClass}>
                                <MessageSquare className="h-4 w-4 mr-1" strokeWidth={2} aria-hidden="true" />
                                Message client
                            </Link>
                            <Button
                                type="button"
                                className="w-full justify-start text-sm font-medium text-foreground"
                                variant="outline"
                                onClick={() => setShowAddEvent(true)}
                            >
                                <Scale className="h-4 w-4 mr-1 text-cg-amber" strokeWidth={2} aria-hidden="true" />
                                Schedule court event
                            </Button>
                            <Button
                                type="button"
                                className="w-full justify-start text-sm font-medium text-foreground"
                                variant="outline"
                                onClick={() => setShowAddTask(true)}
                            >
                                <PenLine className="h-4 w-4 mr-1 text-cg-sage" strokeWidth={2} aria-hidden="true" />
                                Create case task
                            </Button>
                            <Link href={`/professional/cases/${familyFileId}/exports`} className={actionLinkClass}>
                                <Shield className="h-4 w-4 mr-1" strokeWidth={2} aria-hidden="true" />
                                Create court export
                            </Link>
                        </CardContent>
                    </Card>

                    <Card className="border border-border bg-card">
                        <CardHeader className="pb-4 border-b border-border">
                            <div className="flex items-center justify-between">
                                <div>
                                    <CardTitle className="font-serif text-lg font-bold text-foreground">Open tasks</CardTitle>
                                    <CardDescription className="font-sans text-sm text-muted-foreground mt-1">
                                        {tasks.length} {tasks.length === 1 ? "task" : "tasks"} for this case
                                    </CardDescription>
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setShowAddTask(true)}
                                    aria-label="Create case task"
                                >
                                    <Plus className="h-4 w-4 text-cg-amber" strokeWidth={2.5} aria-hidden="true" />
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent className="pt-5">
                            {tasks.length > 0 ? (
                                <ul className="space-y-4">
                                    {tasks.slice(0, 5).map((task) => (
                                        <li key={task.id} className="flex items-start gap-3">
                                            <Circle className="mt-1 h-4 w-4 text-cg-amber shrink-0" strokeWidth={2.5} aria-hidden="true" />
                                            <div className="flex-1 min-w-0">
                                                <p className="font-sans text-sm text-foreground leading-snug mb-1">
                                                    {task.title}
                                                </p>
                                                {task.due_date && (
                                                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                        <Clock className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                                                        <span>Due {formatFullDate(task.due_date)}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <div className="py-8 text-center">
                                    <CheckCircle2 className="h-10 w-10 mx-auto text-muted-foreground mb-3" strokeWidth={1.5} aria-hidden="true" />
                                    <p className="font-sans text-sm text-muted-foreground mb-4">
                                        No open tasks. Tasks you create for this case will appear here.
                                    </p>
                                    <Button type="button" variant="outline" size="sm" onClick={() => setShowAddTask(true)}>
                                        Create case task
                                    </Button>
                                </div>
                            )}
                            {tasks.length > 5 && (
                                <p className="font-sans text-sm text-muted-foreground mt-5">
                                    Showing 5 of {tasks.length} open tasks.
                                </p>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Task creation dialog */}
            <Dialog open={showAddTask} onOpenChange={setShowAddTask}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="font-sans text-xl font-semibold text-foreground">Create case task</DialogTitle>
                        <DialogDescription className="font-sans text-muted-foreground">
                            Add a task to this case file.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleCreateTask} className="space-y-5 py-2">
                        <div className="space-y-2">
                            <Label htmlFor="task-title" className="font-sans text-sm font-semibold text-foreground">Task</Label>
                            <Input
                                id="task-title"
                                value={taskForm.title}
                                onChange={e => setTaskForm({ ...taskForm, title: e.target.value })}
                                placeholder="For example, file motion for temporary orders"
                                className="font-sans"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label htmlFor="task-priority" className="font-sans text-sm font-semibold text-foreground">Priority</Label>
                                <Select value={taskForm.priority} onValueChange={v => setTaskForm({ ...taskForm, priority: v })}>
                                    <SelectTrigger id="task-priority" className="font-sans">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="low">Low</SelectItem>
                                        <SelectItem value="medium">Medium</SelectItem>
                                        <SelectItem value="high">High</SelectItem>
                                        <SelectItem value="urgent">Urgent</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="task-due-date" className="font-sans text-sm font-semibold text-foreground">Due date</Label>
                                <Input
                                    id="task-due-date"
                                    type="date"
                                    value={taskForm.due_date}
                                    onChange={e => setTaskForm({ ...taskForm, due_date: e.target.value })}
                                    className="font-sans"
                                />
                            </div>
                        </div>
                        {taskError && (
                            <p role="alert" className="flex items-center gap-2 text-sm text-cg-error">
                                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                                {taskError}
                            </p>
                        )}
                        <DialogFooter className="pt-4">
                            <Button type="button" variant="outline" onClick={() => setShowAddTask(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isSubmitting}>
                                {isSubmitting ? "Creating task…" : "Create task"}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Court event dialog */}
            <Dialog open={showAddEvent} onOpenChange={setShowAddEvent}>
                <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="font-sans text-xl font-semibold text-foreground">Schedule court event</DialogTitle>
                        <DialogDescription className="font-sans text-muted-foreground">
                            Add a hearing, mediation or deadline to the case calendar.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="py-2">
                        <EventForm
                            onSubmit={handleCreateEvent}
                            onCancel={() => setShowAddEvent(false)}
                            initialData={{
                                family_file_id: familyFileId,
                                event_type: "court_hearing"
                            }}
                        />
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
