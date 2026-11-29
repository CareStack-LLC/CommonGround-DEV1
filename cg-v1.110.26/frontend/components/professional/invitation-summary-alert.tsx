"use client";

import { useState, useEffect } from "react";
import {
    Baby,
    FileText,
    Shield,
    MessageSquare,
    AlertCircle,
    RefreshCw,
    Users,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface InvitationSummaryAlertProps {
    invitationId: string;
    firmId: string;
    token: string | null;
    onAccept?: (professionalId?: string) => void;
    onDecline?: () => void;
}

interface InvitationPreview {
    family_file_title?: string;
    representing?: string;
    requested_role?: string;
    parent_a_name?: string;
    parent_b_name?: string;
    message?: string;
    children?: { id: string; first_name: string; age?: number }[];
    compliance: {
        overall_health?: string;
        exchange_completion_rate?: number;
    };
    messages: {
        total_messages_30d?: number;
        flag_rate?: number;
    };
    agreement: {
        has_active_agreement?: boolean;
        agreement_title?: string;
        completed_sections?: number;
        total_sections?: number;
    };
    clearfund: {
        total_amount?: number;
        paid_amount?: number;
        pending_obligations?: number;
        total_obligations?: number;
    };
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const formatDollars = (amount: number) =>
    `$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const toLabel = (value?: string) => {
    if (!value) return "";
    const words = value.replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
};

const percentOf = (part?: number, whole?: number) =>
    whole && whole > 0 ? Math.min(100, Math.max(0, ((part ?? 0) / whole) * 100)) : 0;

export function InvitationSummaryAlert({
    invitationId,
    firmId,
    token,
    onAccept,
    onDecline,
}: InvitationSummaryAlertProps) {
    const [preview, setPreview] = useState<InvitationPreview | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    // Bumped by "Try again" to refetch.
    const [reloadCount, setReloadCount] = useState(0);

    const requestKey = `${invitationId}|${firmId}|${token ?? ""}|${reloadCount}`;
    const loading = loadedKey !== requestKey;

    useEffect(() => {
        if (!(invitationId && firmId && token)) return;
        let cancelled = false;
        fetch(
            `${API_BASE}/api/v1/professional/firms/${firmId}/invitations/${invitationId}/preview`,
            { headers: { Authorization: `Bearer ${token}` } }
        )
            .then(async (response) => {
                if (cancelled) return;
                if (response.ok) {
                    const data: InvitationPreview = await response.json();
                    if (cancelled) return;
                    setPreview(data);
                    setError(null);
                } else {
                    setError("We couldn't load this case preview. Try again in a moment.");
                }
            })
            .catch((err) => {
                console.error("Error fetching preview:", err);
                if (!cancelled) {
                    setError("We couldn't load this case preview. Check your connection and try again.");
                }
            })
            .finally(() => {
                if (!cancelled) setLoadedKey(requestKey);
            });
        return () => {
            cancelled = true;
        };
    }, [invitationId, firmId, token, requestKey]);

    if (loading) {
        return (
            <Card className="border-border overflow-hidden" role="status">
                <div className="h-1 bg-muted animate-pulse" aria-hidden="true" />
                <CardContent className="p-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <RefreshCw className="h-6 w-6 animate-spin" aria-hidden="true" />
                    Loading case preview…
                </CardContent>
            </Card>
        );
    }

    if (error || !preview) {
        return (
            <Card className="border-cg-amber-subtle bg-cg-amber-subtle overflow-hidden">
                <CardContent className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2" role="alert">
                        <AlertCircle className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                        <span className="text-sm font-medium text-cg-amber-dark">
                            {error || "This case preview isn't available."}
                        </span>
                    </div>
                    <Button variant="ghost" size="sm" className="h-11" onClick={() => setReloadCount((c) => c + 1)}>
                        Try again
                    </Button>
                </CardContent>
            </Card>
        );
    }

    const totalAmount = preview.clearfund.total_amount ?? 0;
    const pendingCount = preview.clearfund.pending_obligations ?? 0;
    const messagesCount = preview.messages.total_messages_30d ?? 0;

    return (
        <Card className="border-cg-sage-tint overflow-hidden">
            <CardHeader className="pb-3 border-b border-border">
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <Shield className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                        <div>
                            <CardTitle className="text-lg">Case invitation preview</CardTitle>
                            <CardDescription>{preview.family_file_title}</CardDescription>
                        </div>
                    </div>
                    <div className="text-right">
                        <p className="text-sm font-semibold text-muted-foreground mb-1">Representing</p>
                        <Badge className="bg-muted text-foreground border-border">
                            {toLabel(preview.representing) || "Neutral / shared"}
                        </Badge>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="p-4">
                <div className="grid md:grid-cols-3 gap-6">
                    {/* People & Specs */}
                    <div className="space-y-4">
                        <div>
                            <h4 className="text-sm font-semibold text-muted-foreground mb-2">People in this case</h4>
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 text-sm">
                                    <Users className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                                    <span className="font-semibold">{preview.parent_a_name}</span>
                                    <span className="text-muted-foreground">and</span>
                                    <span className="font-semibold">{preview.parent_b_name}</span>
                                </div>
                                {preview.children && preview.children.length > 0 && (
                                    <ul className="flex flex-wrap gap-1.5 pt-1" aria-label="Children">
                                        {preview.children.map((c) => (
                                            <li key={c.id} className="flex items-center gap-1 px-2 py-1 bg-card border border-border rounded-md text-xs font-medium text-foreground">
                                                <Baby className="h-3 w-3 text-cg-sage" aria-hidden="true" />
                                                {c.first_name}
                                                {typeof c.age === "number" && ` (age ${c.age})`}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </div>
                        <div>
                            <h4 className="text-sm font-semibold text-muted-foreground mb-1">Requested role</h4>
                            <Badge variant="outline" className="text-xs bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle">
                                {toLabel(preview.requested_role)}
                            </Badge>
                        </div>
                    </div>

                    {/* Compliance Metrics */}
                    <div className="space-y-4">
                        <h4 className="text-sm font-semibold text-muted-foreground mb-2">Last 30 days</h4>
                        <dl className="grid grid-cols-2 gap-3">
                            {/* Rates are 0-100 on the wire per ADR-001. */}
                            <MetricBox
                                label="Handoffs completed"
                                value={`${Math.round(preview.compliance.exchange_completion_rate ?? 0)}%`}
                                subtext="Completion rate"
                            />
                            <MetricBox
                                label="Messages"
                                value={`${messagesCount}`}
                                subtext={`${Math.round(preview.messages.flag_rate ?? 0)}% flagged by ARIA`}
                            />
                        </dl>
                        <div className="flex items-center gap-2 text-sm text-muted-foreground bg-card border border-border p-2 rounded-lg">
                            <FileText className="h-3.5 w-3.5 text-cg-slate" aria-hidden="true" />
                            <span className="flex-1 truncate">
                                {preview.agreement.has_active_agreement
                                    ? `Active agreement: ${preview.agreement.agreement_title}`
                                    : "No active agreement"}
                            </span>
                            {preview.agreement.has_active_agreement && (
                                <span className="font-bold text-foreground">
                                    {preview.agreement.completed_sections} of {preview.agreement.total_sections} sections
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Financials & Actions */}
                    <div className="space-y-4">
                        <h4 className="text-sm font-semibold text-muted-foreground mb-2">Shared expenses</h4>
                        <div className="bg-card border border-border rounded-xl p-3">
                            <div className="flex justify-between items-end mb-1">
                                <p className="text-xl font-bold font-mono text-foreground">{formatDollars(totalAmount)}</p>
                                <p className="text-sm font-semibold text-muted-foreground">Total</p>
                            </div>
                            <div className="flex items-center gap-2 overflow-hidden">
                                <div className="h-1.5 flex-1 bg-muted rounded-full overflow-hidden flex" aria-hidden="true">
                                    <div className="bg-cg-sage h-full" style={{ width: `${percentOf(preview.clearfund.paid_amount, totalAmount)}%` }} />
                                    <div className="bg-cg-amber h-full" style={{ width: `${percentOf(pendingCount, preview.clearfund.total_obligations)}%` }} />
                                </div>
                                <span className="text-xs whitespace-nowrap text-muted-foreground font-bold">
                                    {pendingCount} pending
                                </span>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <Button onClick={() => onAccept && onAccept()} className="flex-1">
                                Accept case
                            </Button>
                            <Button onClick={() => onDecline && onDecline()} variant="outline">
                                Decline case
                            </Button>
                        </div>
                    </div>
                </div>

                {preview.message && (
                    <div className="mt-6 pt-4 border-t border-border">
                        <div className="flex items-start gap-3 bg-cg-slate-subtle p-3 rounded-xl border border-cg-slate-subtle">
                            <MessageSquare className="h-4 w-4 text-cg-slate mt-0.5" aria-hidden="true" />
                            <div>
                                <p className="text-sm font-semibold text-cg-slate-dark mb-1">Message from the parent</p>
                                <p className="text-sm text-foreground">&ldquo;{preview.message}&rdquo;</p>
                            </div>
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}

function MetricBox({ label, value, subtext }: { label: string; value: string; subtext: string }) {
    return (
        <div className="bg-card border border-border p-2.5 rounded-xl text-center">
            <dt className="text-xs font-semibold text-muted-foreground mb-1">{label}</dt>
            <dd className="text-xl font-bold text-foreground">{value}</dd>
            <dd className="text-xs text-muted-foreground font-medium truncate">{subtext}</dd>
        </div>
    );
}
