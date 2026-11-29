"use client";

import Link from "next/link";
import {
    ArrowRight,
    FolderOpen,
    Shield,
    Clock,
    CircleDot,
    Scale,
    UserCheck,
    Gavel,
    CheckCircle2,
    MessageSquare,
    Calendar,
    FileText,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PipelineStatus =
    | "new_lead"
    | "intake"
    | "active"
    | "court_prep"
    | "closed"
    | string;

interface CaseData {
    id: string;
    case_name?: string;
    client_name?: string;
    family_name?: string;
    parent_a_name?: string;
    parent_b_name?: string;
    status?: PipelineStatus;
    compliance_score?: number;
    created_at?: string;
    last_activity?: string;
    next_event?: string;
    next_event_date?: string;
    unread_messages?: number;
    agreement_status?: string;
    professional_type?: string;
    assigned_professional?: string;
    parent_names?: string[];
    [key: string]: unknown;
}

const STATUS_CONFIG: Record<
    string,
    { label: string; color: string; dotColor: string; barColor: string; icon: React.ReactNode }
> = {
    new_lead: {
        label: "New lead",
        color: "bg-background text-foreground border-cg-sage/30",
        dotColor: "bg-cg-sage",
        barColor: "bg-cg-sage",
        icon: <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    intake: {
        label: "Intake",
        color: "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
        dotColor: "bg-cg-slate-light",
        barColor: "bg-cg-slate-light",
        icon: <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    active: {
        label: "Active",
        color: "bg-cg-sage-subtle text-cg-sage-deep border-cg-sage-tint",
        dotColor: "bg-cg-sage",
        barColor: "bg-cg-sage",
        icon: <Scale className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    court_prep: {
        label: "Court preparation",
        color: "bg-cg-slate-tint text-cg-slate-dark border-cg-slate-tint",
        dotColor: "bg-cg-slate-light",
        barColor: "bg-cg-slate",
        icon: <Gavel className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    closed: {
        label: "Closed",
        color: "bg-muted text-muted-foreground border-border",
        dotColor: "bg-muted-foreground",
        barColor: "bg-muted-foreground/40",
        icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
    },
};

function getStatusConfig(status: string) {
    return STATUS_CONFIG[status] || STATUS_CONFIG.active;
}

function getDaysOpen(createdAt?: string): number {
    if (!createdAt) return 0;
    const diff = Date.now() - new Date(createdAt).getTime();
    return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function getComplianceColor(score: number) {
    if (score >= 80) return "text-cg-sage-dark bg-cg-sage-subtle border-cg-sage-tint";
    if (score >= 60) return "text-cg-amber-deep bg-cg-amber-subtle border-cg-amber-tint";
    return "text-cg-amber-dark bg-cg-amber-subtle border-cg-amber";
}

function getCaseName(c: CaseData): string {
    return c.case_name || c.family_name || c.client_name || "Unnamed case";
}

function formatLastActivity(ts?: string): string {
    if (!ts) return "";
    const diff = Date.now() - new Date(ts).getTime();
    const h = Math.floor(diff / 3600000);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d} ${d === 1 ? "day" : "days"} ago`;
    if (h > 0) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
    return "less than an hour ago";
}

function formatEventDate(dateStr?: string): string {
    if (!dateStr) return "";
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    const d = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

interface LeadPipelineProps {
    cases: CaseData[];
}

export function LeadPipeline({ cases }: LeadPipelineProps) {
    if (!cases || cases.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-14 text-center bg-muted rounded-2xl border border-dashed border-border">
                <FolderOpen className="h-10 w-10 text-muted-foreground/50 mb-3" aria-hidden="true" />
                <p className="text-foreground font-medium text-sm">No active cases yet</p>
                <p className="text-sm text-muted-foreground mt-1 mb-4">
                    Cases appear here once a family invites your firm.
                </p>
                <Link
                    href="/professional/intake?tab=invitations"
                    className={cn(
                        buttonVariants({ variant: "outline", size: "sm" }),
                        "h-11 border-[var(--portal-primary)] text-[var(--portal-primary)]"
                    )}
                >
                    View pending invitations
                </Link>
            </div>
        );
    }

    return (
        <ul className="space-y-2">
            {cases.map((c, i) => {
                const status = c.status || "active";
                const config = getStatusConfig(status);
                const compliance = typeof c.compliance_score === "number" ? c.compliance_score : null;
                const daysOpen = getDaysOpen(c.created_at);
                const lastActivity = formatLastActivity(c.last_activity);
                const nextEventLabel = c.next_event
                    ? `${c.next_event}${c.next_event_date ? ` · ${formatEventDate(c.next_event_date)}` : ""}`
                    : null;

                const parentA = c.parent_a_name || c.parent_names?.[0] || null;
                const parentB = c.parent_b_name || c.parent_names?.[1] || null;

                return (
                    <li key={c.id || i}>
                    <Link
                        href={`/professional/cases/${c.id}`}
                        className="group block"
                    >
                        <div className="relative rounded-xl bg-card border border-border hover:border-[var(--portal-primary)]/30 transition-colors overflow-hidden">
                            {/* Left color bar */}
                            <div className={`absolute left-0 top-0 bottom-0 w-1 ${config.barColor}`} aria-hidden="true" />

                            <div className="pl-5 pr-4 py-3.5">
                                {/* Top row: name + badges */}
                                <div className="flex items-start gap-3">
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <p className="text-sm font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors">
                                                {getCaseName(c)}
                                            </p>
                                            <Badge
                                                className={`text-xs font-semibold px-2 py-0.5 border ${config.color} flex items-center gap-1 shrink-0`}
                                            >
                                                {config.icon}
                                                {config.label}
                                            </Badge>
                                            {(c.unread_messages ?? 0) > 0 && (
                                                <span className="flex items-center gap-1 text-xs font-bold text-cg-slate-dark bg-cg-slate-tint border border-cg-slate-tint px-1.5 py-0.5 rounded-full">
                                                    <MessageSquare className="h-3 w-3" aria-hidden="true" />
                                                    {c.unread_messages}
                                                    <span className="sr-only"> unread {c.unread_messages === 1 ? "message" : "messages"}</span>
                                                </span>
                                            )}
                                        </div>

                                        {/* Parents row */}
                                        {(parentA || parentB) && (
                                            <p className="text-sm text-muted-foreground mt-0.5 truncate">
                                                {[parentA, parentB].filter(Boolean).join(" · ")}
                                            </p>
                                        )}
                                    </div>

                                    {/* Compliance chip */}
                                    {compliance !== null && (
                                        <span
                                            className={`text-xs font-bold px-2 py-0.5 rounded-lg border flex items-center gap-1 shrink-0 ${getComplianceColor(compliance)}`}
                                        >
                                            <Shield className="h-3 w-3" aria-hidden="true" />
                                            <span className="sr-only">Compliance </span>
                                            {compliance}%
                                        </span>
                                    )}

                                    <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors shrink-0 mt-0.5" aria-hidden="true" />
                                </div>

                                {/* Bottom row: metadata chips */}
                                <div className="flex items-center gap-3 mt-2 flex-wrap">
                                    {daysOpen > 0 && (
                                        <span className="flex items-center gap-1 text-xs text-muted-foreground font-medium">
                                            <Clock className="h-3 w-3" aria-hidden="true" />
                                            Open {daysOpen} {daysOpen === 1 ? "day" : "days"}
                                        </span>
                                    )}
                                    {lastActivity && (
                                        <span className="text-xs text-muted-foreground font-medium">
                                            · Updated {lastActivity}
                                        </span>
                                    )}
                                    {nextEventLabel && (
                                        <span className="flex items-center gap-1 text-xs font-semibold text-cg-slate-dark bg-cg-slate-tint px-1.5 py-0.5 rounded-full">
                                            <Calendar className="h-3 w-3" aria-hidden="true" />
                                            {nextEventLabel}
                                        </span>
                                    )}
                                    {c.agreement_status && (
                                        <span className="flex items-center gap-1 text-xs text-muted-foreground font-medium">
                                            <FileText className="h-3 w-3" aria-hidden="true" />
                                            {c.agreement_status}
                                        </span>
                                    )}
                                    {c.assigned_professional && (
                                        <span className="text-xs text-muted-foreground font-medium">
                                            · {c.assigned_professional}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </Link>
                    </li>
                );
            })}
        </ul>
    );
}
