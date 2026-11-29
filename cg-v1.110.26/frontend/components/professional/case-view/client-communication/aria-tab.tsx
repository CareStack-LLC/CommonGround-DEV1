"use client";

import { useState, useEffect } from "react";
import {
    Bot,
    Settings,
    Shield,
    AlertTriangle,
    CheckCircle2,
    TrendingUp,
    TrendingDown,
    Minus,
    MessageSquare,
    RefreshCw,
    Info,
    Lock,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/components/ui/accordion";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ARIASettings {
    is_enabled: boolean;
    sensitivity_level: string;
    auto_rewrite: boolean;
    notify_on_flag: boolean;
    blocked_topics: string[];
    custom_rules: Record<string, unknown>;
}

/**
 * Shape returned by GET /api/v1/professional/cases/{id}/aria/metrics
 * — see backend aria_control_service.get_aria_metrics. All `*_rate` fields
 * are 0-100 per ADR-001, except v2_coaching_acceptance_rate which is 0-1.
 */
interface ARIAMetrics {
    period_days?: number;
    total_messages: number;
    flagged_messages: number;
    flag_rate: number; // 0-100
    sentiment_trend: string;
    good_faith_score: number | null; // 0-100, case-level
    v2_coaching_acceptance_rate?: number | null; // 0-1
}

interface ARIAIntervention {
    id: string;
    message_id: string;
    intervention_type: string;
    trigger_text: string;
    original_text: string;
    suggested_text: string;
    action_taken: string;
    sender_role: string;
    created_at: string;
}

const SENSITIVITY_LEVELS = [
    { value: "low", label: "Low", description: "Only flag severe issues" },
    { value: "medium", label: "Medium", description: "Balance between intervention and flow" },
    { value: "high", label: "High", description: "Catch subtle issues early" },
];

interface AriaTabData {
    settings: ARIASettings | null;
    metrics: ARIAMetrics | null;
    interventions: ARIAIntervention[];
}

async function loadAriaData(familyFileId: string, token: string): Promise<AriaTabData> {
    const headers = { Authorization: `Bearer ${token}` };
    const data: AriaTabData = { settings: null, metrics: null, interventions: [] };
    try {
        const settingsResponse = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/aria`, { headers });
        if (settingsResponse.ok) data.settings = await settingsResponse.json();

        const metricsResponse = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/metrics`, { headers });
        if (metricsResponse.ok) data.metrics = await metricsResponse.json();

        const interventionsResponse = await fetch(
            `${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/interventions?limit=10`,
            { headers }
        );
        if (interventionsResponse.ok) {
            const interventionsData = await interventionsResponse.json();
            data.interventions = interventionsData.items || [];
        }
    } catch (error) {
        console.error("Error fetching ARIA data:", error);
    }
    return data;
}

function humanize(value: string): string {
    const text = value.replace(/_/g, " ").trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatFullDateTime(value: string): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "Date not recorded";
    return d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function AriaTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [data, setData] = useState<AriaTabData>({ settings: null, metrics: null, interventions: [] });
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;
    const { settings, metrics, interventions } = data;

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadAriaData(familyFileId, token).then((result) => {
            if (cancelled) return;
            setData(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

    const getTrendIcon = (trend: string) => {
        if (trend === "improving") return <TrendingDown className="h-4 w-4 text-cg-sage" aria-hidden="true" />;
        if (trend === "declining") return <TrendingUp className="h-4 w-4 text-cg-amber" aria-hidden="true" />;
        return <Minus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    };

    const getGoodFaithColor = (score: number) => {
        if (score >= 80) return "text-cg-sage-dark";
        return "text-cg-amber-dark";
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center gap-3 py-12" role="status">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
                <span className="text-sm text-muted-foreground">Loading ARIA settings and metrics…</span>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h3 className="text-xl font-bold text-foreground flex items-center gap-2">
                        <Bot className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                        ARIA settings
                    </h3>
                    <p className="text-sm text-muted-foreground">
                        Message coaching settings and metrics for this case
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className="mr-2 gap-1">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Read-only
                    </Badge>
                    <Button type="button" variant="outline" onClick={() => setReloadCount((n) => n + 1)}>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Refresh ARIA data
                    </Button>
                </div>
            </div>

            {/* Metrics Overview — field names mapped to what the backend
                returns. flag_rate is 0-100 (ADR-001); coaching-acceptance
                is 0-1. */}
            {metrics && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <MetricCard
                        label="Messages reviewed"
                        value={metrics.total_messages ?? 0}
                        icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}
                    />
                    <MetricCard
                        label="Flagged messages"
                        value={metrics.flagged_messages ?? 0}
                        subtitle={`${(metrics.flag_rate ?? 0).toFixed(1)}% flag rate`}
                        icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
                    />
                    <MetricCard
                        label="Suggestions accepted"
                        value={
                            metrics.v2_coaching_acceptance_rate != null
                                ? `${Math.round(metrics.v2_coaching_acceptance_rate * 100)}%`
                                : '—'
                        }
                        icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                    />
                    <MetricCard
                        label="Sentiment trend"
                        value={metrics.sentiment_trend === "improving" ? "Improving" : metrics.sentiment_trend === "declining" ? "Declining" : "Stable"}
                        icon={getTrendIcon(metrics.sentiment_trend)}
                        valueColor={
                            metrics.sentiment_trend === "improving"
                                ? "text-cg-sage-dark"
                                : metrics.sentiment_trend === "declining"
                                    ? "text-cg-amber-dark"
                                    : "text-muted-foreground"
                        }
                    />
                </div>
            )}

            {/* Good Faith Score — case-level. Per-parent scores aren't
                computed by the backend today; refer to the full ARIA page
                at /professional/cases/{id}/aria for V2 Sentinel Shield
                per-parent heat scores. */}
            {metrics && metrics.good_faith_score != null && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <Shield className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                            Good-faith score
                        </CardTitle>
                        <CardDescription>
                            Case-level communication quality over the last {metrics.period_days ?? 30} days
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">Overall</span>
                                <span className={`text-3xl font-bold ${getGoodFaithColor(metrics.good_faith_score)}`}>
                                    {Math.round(metrics.good_faith_score)} of 100
                                </span>
                            </div>
                            <div
                                className="h-2 bg-muted rounded-full overflow-hidden"
                                role="meter"
                                aria-label="Good-faith score"
                                aria-valuenow={Math.round(metrics.good_faith_score)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div
                                    className={`h-full rounded-full ${
                                        metrics.good_faith_score >= 80 ? "bg-cg-sage" : "bg-cg-amber"
                                    }`}
                                    style={{ width: `${metrics.good_faith_score}%` }}
                                />
                            </div>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Settings */}
            {settings && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <Settings className="h-5 w-5" aria-hidden="true" />
                            Settings for this case
                        </CardTitle>
                        <CardDescription>
                            How ARIA reviews messages on this case
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        {/* Read-only notice: ARIA (incl. child-safety monitoring)
                            is controlled only by the parents and by court order. */}
                        <div className="flex items-start gap-2 rounded-md border border-cg-amber-tint bg-cg-amber-subtle p-3 text-sm text-cg-amber-deep">
                            <Lock className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                            <p>
                                These settings are <span className="font-semibold">read-only</span> for
                                professionals. ARIA — including child-safety monitoring — is controlled
                                by the parents and by court order. To request a change, contact the
                                family or the court.
                            </p>
                        </div>

                        {/* Enable/Disable */}
                        <div className="flex items-center justify-between">
                            <div className="space-y-0.5">
                                <Label htmlFor="aria-enabled" className="font-medium">
                                    ARIA message review
                                </Label>
                                <p className="text-sm text-muted-foreground">
                                    When on, ARIA reviews every message before it is sent
                                </p>
                            </div>
                            <Switch
                                id="aria-enabled"
                                checked={settings.is_enabled}
                                disabled
                            />
                        </div>

                        {settings.is_enabled && (
                            <>
                                {/* Sensitivity Level */}
                                <div className="space-y-3">
                                    <Label htmlFor="aria-tab-sensitivity" className="font-medium">Sensitivity level</Label>
                                    <Select value={settings.sensitivity_level} disabled>
                                        <SelectTrigger id="aria-tab-sensitivity">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {SENSITIVITY_LEVELS.map((level) => (
                                                <SelectItem key={level.value} value={level.value}>
                                                    <div>
                                                        <span className="font-medium">{level.label}</span>
                                                        <span className="text-muted-foreground ml-2">
                                                            - {level.description}
                                                        </span>
                                                    </div>
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                {/* Auto Rewrite */}
                                <div className="flex items-center justify-between">
                                    <div className="space-y-0.5">
                                        <Label htmlFor="auto-rewrite" className="font-medium">
                                            Suggest rewrites
                                        </Label>
                                        <p className="text-sm text-muted-foreground">
                                            Suggest calmer wording for flagged messages
                                        </p>
                                    </div>
                                    <Switch
                                        id="auto-rewrite"
                                        checked={settings.auto_rewrite}
                                        disabled
                                    />
                                </div>

                                {/* Notify on Flag */}
                                <div className="flex items-center justify-between">
                                    <div className="space-y-0.5">
                                        <Label htmlFor="notify-flag" className="font-medium">
                                            Notify on flag
                                        </Label>
                                        <p className="text-sm text-muted-foreground">
                                            Receive alerts when ARIA flags a message
                                        </p>
                                    </div>
                                    <Switch
                                        id="notify-flag"
                                        checked={settings.notify_on_flag}
                                        disabled
                                    />
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* Category Breakdown — intentionally removed. The simplified
                ARIAMetrics interface used on this case-view tab doesn't carry
                v2_category_breakdown; see /superadmin/aria for full breakdown. */}

            {/* Recent Interventions */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                        Recent interventions
                    </CardTitle>
                    <CardDescription>
                        The {interventions.length} most recent ARIA {interventions.length === 1 ? "flag" : "flags"} and suggestions
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {interventions.length > 0 ? (
                        <Accordion type="single" collapsible className="space-y-2">
                            {interventions.map((intervention) => (
                                <AccordionItem
                                    key={intervention.id}
                                    value={intervention.id}
                                    className="border rounded-lg px-4"
                                >
                                    <AccordionTrigger className="hover:no-underline py-3">
                                        <div className="flex items-center gap-3 text-left">
                                            <Badge
                                                variant={
                                                    intervention.action_taken === "accepted"
                                                        ? "success"
                                                        : "secondary"
                                                }
                                                className="shrink-0"
                                            >
                                                {humanize(intervention.action_taken)}
                                            </Badge>
                                            <div className="min-w-0">
                                                <p className="font-medium text-sm">
                                                    {humanize(intervention.intervention_type)}
                                                </p>
                                                <p className="text-sm text-muted-foreground">
                                                    {formatFullDateTime(intervention.created_at)} •{" "}
                                                    {intervention.sender_role === "parent_a" ? "Parent A" : "Parent B"}
                                                </p>
                                            </div>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="pb-4">
                                        <div className="space-y-3 pt-2">
                                            <div className="p-3 bg-muted border border-border rounded-lg">
                                                <p className="text-sm font-medium text-muted-foreground mb-1">Original wording</p>
                                                <p className="text-sm">{intervention.original_text}</p>
                                            </div>
                                            {intervention.suggested_text && (
                                                <div className="p-3 bg-cg-sage-subtle border border-cg-sage-tint rounded-lg">
                                                    <p className="text-sm font-medium text-cg-sage-dark mb-1">
                                                        Suggested rewrite
                                                    </p>
                                                    <p className="text-sm">{intervention.suggested_text}</p>
                                                </div>
                                            )}
                                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                                                <span>Trigger: {intervention.trigger_text}</span>
                                            </div>
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            ))}
                        </Accordion>
                    ) : (
                        <div className="text-center py-8 text-muted-foreground">
                            <CheckCircle2 className="h-12 w-12 mx-auto mb-3 text-cg-sage" aria-hidden="true" />
                            <p>No ARIA interventions yet. Flags and suggested rewrites on this case will appear here.</p>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

// Metric Card Component
function MetricCard({
    label,
    value,
    subtitle,
    icon,
    valueColor,
}: {
    label: string;
    value: string | number;
    subtitle?: string;
    icon: React.ReactNode;
    valueColor?: string;
}) {
    return (
        <Card>
            <CardContent className="pt-4">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="text-sm text-muted-foreground">{label}</p>
                        <p className={`text-2xl font-bold mt-1 ${valueColor || ""}`}>{value}</p>
                        {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
                    </div>
                    <div className="text-muted-foreground">{icon}</div>
                </div>
            </CardContent>
        </Card>
    );
}
