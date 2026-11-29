"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
    Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
    AlertTriangle, ShieldAlert, BarChart3, Users, TrendingUp, Activity,
    CheckCircle2, FolderOpen, Clock, Bot, FileText, ArrowRight, Zap, Shield,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface FirmAnalytics {
    firm_id: string;
    total_active_cases: number;
    total_professionals: number;
    high_conflict_cases: number;
    aria_intervention_rate_30d: number;
    total_aria_flags_30d: number;
    total_intakes_30d?: number;
    intakes_converted_30d?: number;
    avg_compliance_score?: number;
    reports_generated_30d?: number;
    generated_at: string;
}

interface RecentActivity {
    id: string;
    activity_type: string;
    description: string;
    created_at: string;
    professional_name?: string;
}

interface FirmAnalyticsDashboardProps {
    firmId: string;
    token: string;
}

function plural(n: number, one: string, many: string) {
    return `${n} ${n === 1 ? one : many}`;
}

function ActivityTypeIcon({ type }: { type: string }) {
    if (type?.includes("case")) return <FolderOpen className="h-4 w-4 text-cg-sage" aria-hidden="true" />;
    if (type?.includes("intake")) return <Bot className="h-4 w-4 text-cg-slate" aria-hidden="true" />;
    if (type?.includes("report")) return <FileText className="h-4 w-4 text-cg-slate" aria-hidden="true" />;
    if (type?.includes("member")) return <Users className="h-4 w-4 text-cg-slate" aria-hidden="true" />;
    if (type?.includes("flag") || type?.includes("aria")) return <Zap className="h-4 w-4 text-cg-amber" aria-hidden="true" />;
    return <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
}

export function FirmAnalyticsDashboard({ firmId, token }: FirmAnalyticsDashboardProps) {
    const [analytics, setAnalytics] = useState<FirmAnalytics | null>(null);
    const [activity, setActivity] = useState<RecentActivity[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchAll = useCallback(async () => {
        try {
            const [analyticsRes, activityRes] = await Promise.all([
                fetch(`${API_BASE}/api/v1/professional/firms/${firmId}/analytics`, {
                    headers: { Authorization: `Bearer ${token}` },
                }),
                fetch(`${API_BASE}/api/v1/professional/activity-log?limit=8`, {
                    headers: { Authorization: `Bearer ${token}` },
                }),
            ]);
            if (analyticsRes.ok) setAnalytics(await analyticsRes.json());
            if (activityRes.ok) {
                const data = await activityRes.json();
                setActivity(Array.isArray(data) ? data : data.items || []);
            }
        } catch (error) {
            console.error("Analytics fetch error:", error);
        } finally {
            setLoading(false);
        }
    }, [firmId, token]);

    useEffect(() => {
        if (!firmId || !token) return;
        const run = async () => {
            await fetchAll();
        };
        run();
    }, [firmId, token, fetchAll]);

    if (loading) {
        return (
            <div className="space-y-4 animate-pulse" role="status" aria-live="polite">
                <span className="sr-only">Loading firm analytics…</span>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
                    {[1, 2, 3, 4].map((i) => <div key={i} className="h-28 bg-muted rounded-xl" />)}
                </div>
                <div className="grid gap-4 md:grid-cols-2" aria-hidden="true">
                    {[1, 2].map((i) => <div key={i} className="h-56 bg-muted rounded-xl" />)}
                </div>
            </div>
        );
    }

    if (!analytics) {
        return (
            <div className="text-center p-12 text-muted-foreground" role="alert">
                <BarChart3 className="h-12 w-12 mx-auto mb-4" aria-hidden="true" />
                <p>We couldn&apos;t load firm analytics. Refresh the page to try again.</p>
            </div>
        );
    }

    const conversionRate = analytics.total_intakes_30d && analytics.total_intakes_30d > 0
        ? Math.round(((analytics.intakes_converted_30d || 0) / analytics.total_intakes_30d) * 100)
        : 0;

    const complianceScore = analytics.avg_compliance_score ?? 0;
    const complianceColor = complianceScore >= 80 ? "text-cg-sage-dark" : complianceScore >= 60 ? "text-cg-amber-dark" : "text-cg-amber-deep";

    return (
        <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-semibold text-muted-foreground">Active cases</CardTitle>
                        <FolderOpen className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold text-foreground">{analytics.total_active_cases}</div>
                        <p className="text-sm text-muted-foreground mt-1">Across all professionals</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-semibold text-muted-foreground">Team</CardTitle>
                        <Users className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold text-foreground">{analytics.total_professionals}</div>
                        <p className="text-sm text-muted-foreground mt-1">Active members</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-semibold text-muted-foreground">High-conflict cases</CardTitle>
                        <AlertTriangle className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold text-cg-amber-dark">{analytics.high_conflict_cases}</div>
                        <p className="text-sm text-muted-foreground mt-1">Marked high conflict</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-semibold text-muted-foreground">ARIA intervention rate (30 days)</CardTitle>
                        <ShieldAlert className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-3xl font-bold text-cg-slate">{analytics.aria_intervention_rate_30d}%</div>
                        <p className="text-sm text-muted-foreground mt-1">
                            {plural(analytics.total_aria_flags_30d, "flag", "flags")} in the last 30 days
                        </p>
                    </CardContent>
                </Card>
            </div>

            {/* Secondary KPIs */}
            <div className="grid gap-4 md:grid-cols-3">
                {/* Avg Compliance */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2">
                            <Shield className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                            Average compliance score
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className={`text-4xl font-bold mb-2 ${complianceColor}`}>
                            {Math.round(complianceScore)}%
                        </div>
                        <Progress value={complianceScore} className="h-2" aria-label="Average compliance score" />
                        <p className="text-sm text-muted-foreground mt-2">Across all active cases</p>
                    </CardContent>
                </Card>

                {/* Intake Conversion */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2">
                            <Bot className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                            Intake conversion (30 days)
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="text-4xl font-bold text-cg-sage-dark mb-2">{conversionRate}%</div>
                        <Progress value={conversionRate} className="h-2" aria-label="Intake conversion rate" />
                        <p className="text-sm text-muted-foreground mt-2">
                            {analytics.intakes_converted_30d ?? 0} of {plural(analytics.total_intakes_30d ?? 0, "intake", "intakes")} converted to cases
                        </p>
                    </CardContent>
                </Card>

                {/* Reports */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2">
                            <FileText className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                            Reports generated (30 days)
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="text-4xl font-bold text-cg-slate mb-2">
                            {analytics.reports_generated_30d ?? 0}
                        </div>
                        <p className="text-sm text-muted-foreground">Exports with a SHA-256 integrity hash</p>
                        <Link
                            href="/professional/reports"
                            className="inline-flex items-center gap-1 min-h-11 text-sm font-medium text-cg-slate hover:underline underline-offset-4"
                        >
                            View all reports <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                    </CardContent>
                </Card>
            </div>

            {/* Activity Feed */}
            <div className="grid gap-4 md:grid-cols-2">
                {/* Recent Firm Activity */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            Recent firm activity
                        </CardTitle>
                        <CardDescription>The 8 most recent actions across the firm.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        {activity.length === 0 ? (
                            <div className="text-center py-8 text-muted-foreground">
                                <Activity className="h-8 w-8 mx-auto mb-2" aria-hidden="true" />
                                <p className="text-sm">No recent activity. Case, intake and report actions will be listed here.</p>
                            </div>
                        ) : (
                            <ul className="space-y-3">
                                {activity.map((item) => (
                                    <li key={item.id} className="flex items-start gap-3">
                                        <span className="shrink-0 mt-0.5">
                                            <ActivityTypeIcon type={item.activity_type} />
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm text-foreground leading-snug">{item.description}</p>
                                            <div className="flex items-center gap-2 mt-0.5">
                                                {item.professional_name && (
                                                    <span className="text-sm text-muted-foreground">{item.professional_name}</span>
                                                )}
                                                <span className="text-sm text-muted-foreground flex items-center gap-0.5">
                                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                                    {new Date(item.created_at).toLocaleDateString("en-US", {
                                                        month: "long", day: "numeric", year: "numeric",
                                                    })}
                                                </span>
                                            </div>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardContent>
                </Card>

                {/* Quick Links */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            Firm management
                        </CardTitle>
                        <CardDescription>Go to each firm section.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-2">
                            {[
                                { href: "/professional/firm/team", label: "Team members", icon: <Users className="h-4 w-4 text-cg-slate" aria-hidden="true" />, desc: "Manage roles and invitations" },
                                { href: "/professional/firm/queue", label: "Case queue", icon: <FolderOpen className="h-4 w-4 text-cg-sage" aria-hidden="true" />, desc: "Unassigned cases waiting" },
                                { href: "/professional/firm/templates", label: "Templates", icon: <FileText className="h-4 w-4 text-cg-slate" aria-hidden="true" />, desc: "Firm document templates" },
                                { href: "/professional/firm/audit", label: "Audit log", icon: <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />, desc: "Full activity trail" },
                                { href: "/professional/reports", label: "Compliance reports", icon: <CheckCircle2 className="h-4 w-4 text-cg-sage" aria-hidden="true" />, desc: "PDF exports with SHA-256 hashes" },
                            ].map((link) => (
                                <Link
                                    key={link.href}
                                    href={link.href}
                                    className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted border border-transparent hover:border-border transition-colors group"
                                >
                                    <span className="shrink-0">{link.icon}</span>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-foreground">{link.label}</p>
                                        <p className="text-sm text-muted-foreground">{link.desc}</p>
                                    </div>
                                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-colors" aria-hidden="true" />
                                </Link>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
