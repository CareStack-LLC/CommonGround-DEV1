"use client";

import Link from "next/link";
import {
    MessageSquare,
    AlertTriangle,
    Calendar,
    ChevronRight,
    TrendingUp,
    TrendingDown,
    ShieldAlert
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { LineChart, Line, ResponsiveContainer } from "recharts";

interface CaseCardProps {
    caseData: {
        id: string;
        family_file_id: string;
        parent1_name: string;
        parent2_name: string;
        status: string;
        urgency_score: number;
        message_count: number;
        flagged_count: number;
        next_event_title?: string;
        next_event_date?: string;
        compliance_score: number;
        compliance_trend?: number[]; // Optional historical compliance scores
    };
}

function formatFullDate(value?: string): string {
    if (!value) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export function CaseCard({ caseData }: CaseCardProps) {
    const getUrgencyColor = (score: number) => {
        if (score >= 50) return "text-cg-amber-dark bg-cg-amber-subtle border-border";
        return "text-cg-sage-dark bg-cg-sage-subtle border-border";
    };

    // Only real history is charted; no synthetic trend is drawn.
    const sparklineData = (caseData.compliance_trend ?? []).map((value, index) => ({ index, value }));

    const trendDirection = sparklineData.length >= 2
        ? sparklineData[sparklineData.length - 1].value - sparklineData[0].value
        : 0;

    const trendColor = caseData.compliance_score < 70 ? "var(--cg-amber)" : "var(--cg-sage)";
    const nextEventDate = formatFullDate(caseData.next_event_date);

    return (
        <Link
            href={`/professional/cases/${caseData.family_file_id}`}
            className="block rounded-[var(--portal-radius-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-2"
        >
            <Card className="group transition-colors hover:border-[var(--portal-border-hover)] border-border overflow-hidden bg-card">
                <div className="p-4 border-b border-border flex items-start justify-between gap-3 bg-muted">
                    <div className="flex items-center gap-3">
                        <div className="flex -space-x-2" aria-hidden="true">
                            <div className="h-8 w-8 rounded-full bg-[var(--portal-primary)] flex items-center justify-center text-white text-xs font-bold border-2 border-card">
                                {caseData.parent1_name[0]}
                            </div>
                            <div className="h-8 w-8 rounded-full bg-cg-slate flex items-center justify-center text-white text-xs font-bold border-2 border-card">
                                {caseData.parent2_name[0]}
                            </div>
                        </div>
                        <div>
                            <h3 className="font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors">
                                {caseData.parent1_name} and {caseData.parent2_name}
                            </h3>
                            <p className="text-xs text-muted-foreground font-medium">
                                Case ID {caseData.family_file_id.slice(0, 8)}
                            </p>
                        </div>
                    </div>
                    <Badge
                        variant="secondary"
                        size="sm"
                        className={`font-bold ${getUrgencyColor(caseData.urgency_score)}`}
                    >
                        Urgency {caseData.urgency_score} of 100
                    </Badge>
                </div>

                <CardContent className="p-4 space-y-4">
                    <div className="space-y-2">
                        <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                                Compliance
                                {trendDirection !== 0 && (
                                    <span className={`flex items-center gap-0.5 text-xs font-bold ${trendDirection > 0 ? "text-cg-sage-dark" : "text-cg-amber-dark"}`}>
                                        {trendDirection > 0 ? (
                                            <TrendingUp className="h-3 w-3" aria-hidden="true" />
                                        ) : (
                                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                                        )}
                                        {trendDirection > 0 ? "up" : "down"} {Math.abs(trendDirection).toFixed(0)} points
                                    </span>
                                )}
                            </span>
                            <span className="font-bold text-foreground">{caseData.compliance_score}%</span>
                        </div>
                        <Progress
                            value={caseData.compliance_score}
                            aria-label={`Compliance ${caseData.compliance_score}%`}
                            className={`h-1.5 ${caseData.compliance_score < 70 ? "[&>div]:bg-cg-amber" : "[&>div]:bg-[var(--portal-primary)]"}`}
                        />

                        {sparklineData.length >= 2 && (
                            <div className="h-8 -mx-1" aria-hidden="true">
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={sparklineData}>
                                        <Line
                                            type="monotone"
                                            dataKey="value"
                                            stroke={trendColor}
                                            strokeWidth={1.5}
                                            dot={false}
                                            animationDuration={300}
                                        />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </div>

                    <dl className="grid grid-cols-2 gap-3">
                        <div className="flex items-center gap-2 text-foreground bg-muted p-2 rounded-lg">
                            <MessageSquare className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                            <div className="flex flex-col">
                                <dt className="text-xs text-muted-foreground font-medium leading-none mb-1">Messages</dt>
                                <dd className="text-sm font-bold leading-none">{caseData.message_count}</dd>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 text-foreground bg-muted p-2 rounded-lg">
                            <AlertTriangle className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                            <div className="flex flex-col">
                                <dt className="text-xs text-muted-foreground font-medium leading-none mb-1">Flagged</dt>
                                <dd className="text-sm font-bold leading-none">{caseData.flagged_count}</dd>
                            </div>
                        </div>
                    </dl>

                    {caseData.next_event_title && (
                        <div className="flex items-center gap-2 pt-2 border-t border-border">
                            <Calendar className="h-4 w-4 text-cg-slate shrink-0" aria-hidden="true" />
                            <div className="min-w-0">
                                <p className="text-xs text-muted-foreground font-bold leading-none mb-0.5">Next event</p>
                                <p className="text-sm font-medium text-foreground truncate leading-tight">
                                    {caseData.next_event_title}{nextEventDate && ` (${nextEventDate})`}
                                </p>
                            </div>
                            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto" aria-hidden="true" />
                        </div>
                    )}
                </CardContent>
            </Card>
        </Link>
    );
}
