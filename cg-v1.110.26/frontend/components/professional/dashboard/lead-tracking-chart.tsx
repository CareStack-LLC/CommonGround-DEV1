"use client";

import { Card } from "@tremor/react";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Cell,
} from "recharts";
import { UserPlus, TrendingUp, TrendingDown } from "lucide-react";

interface WeeklyLeadData {
    week: string;
    leads: number;
}

interface LeadTrackingChartProps {
    data?: WeeklyLeadData[];
}

export function LeadTrackingChart({ data }: LeadTrackingChartProps) {
    // Only real data is charted. (This used to fill in random sample numbers
    // when no data was passed, which would show invented lead counts.)
    const chartData = data ?? [];

    const header = (
        <div className="flex items-center gap-3">
            <UserPlus className="h-5 w-5 text-cg-amber" aria-hidden="true" />
            <div>
                <h3 className="text-lg font-bold text-foreground">Leads by week</h3>
                <p className="text-sm text-muted-foreground">New leads in the last 12 weeks</p>
            </div>
        </div>
    );

    if (chartData.length === 0) {
        return (
            <Card className="border-border">
                <div className="p-6">
                    <div className="mb-6">{header}</div>
                    <p className="py-12 text-center text-sm text-muted-foreground">
                        No leads in the last 12 weeks. New intakes and case invitations are counted
                        here.
                    </p>
                </div>
            </Card>
        );
    }

    const totalLeads = chartData.reduce((sum, d) => sum + d.leads, 0);
    const lastWeek = chartData[chartData.length - 1]?.leads ?? 0;
    const prevWeek = chartData[chartData.length - 2]?.leads ?? 0;
    const weekDelta = lastWeek - prevWeek;
    const avgPerWeek = (totalLeads / chartData.length).toFixed(1);

    // Highlight the most recent bar
    const maxIndex = chartData.length - 1;

    return (
        <Card className="border-border">
            <div className="p-6">
                <div className="flex items-start justify-between mb-6">
                    {header}

                    {/* This week vs last */}
                    <div className="text-right shrink-0">
                        <div className="flex items-center justify-end gap-2">
                            {weekDelta >= 0 ? (
                                <TrendingUp className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                            ) : (
                                <TrendingDown className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                            )}
                            <span className="text-2xl font-bold text-foreground">
                                {weekDelta >= 0 ? "+" : ""}
                                {weekDelta}
                            </span>
                        </div>
                        <p className="text-sm text-muted-foreground mt-1">Compared with last week</p>
                    </div>
                </div>

                <div
                    className="h-[220px] -ml-4"
                    role="img"
                    aria-label={`Leads by week for the last ${chartData.length} weeks: ${chartData
                        .map((d) => `${d.week}, ${d.leads}`)
                        .join("; ")}.`}
                >
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                            data={chartData}
                            margin={{ top: 5, right: 20, bottom: 5, left: 0 }}
                        >
                            <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="var(--border)"
                                vertical={false}
                            />
                            <XAxis
                                dataKey="week"
                                stroke="var(--muted-foreground)"
                                fontSize={12}
                                tickLine={false}
                                axisLine={{ stroke: "var(--border)" }}
                                interval={2}
                            />
                            <YAxis
                                stroke="var(--muted-foreground)"
                                fontSize={12}
                                tickLine={false}
                                axisLine={{ stroke: "var(--border)" }}
                                allowDecimals={false}
                                width={24}
                            />
                            <Tooltip
                                contentStyle={{
                                    backgroundColor: "var(--card)",
                                    border: "1px solid var(--border)",
                                    borderRadius: "8px",
                                    boxShadow: "var(--portal-shadow-sm)",
                                }}
                                labelStyle={{
                                    color: "var(--foreground)",
                                    fontWeight: 600,
                                    marginBottom: "4px",
                                }}
                                formatter={(value) => [
                                    `${Number(value ?? 0)} lead${Number(value ?? 0) !== 1 ? "s" : ""}`,
                                    "",
                                ]}
                                cursor={{ fill: "var(--muted)" }}
                            />
                            <Bar dataKey="leads" radius={[4, 4, 0, 0]}>
                                {chartData.map((_, index) => (
                                    <Cell
                                        key={index}
                                        fill={
                                            index === maxIndex || index >= chartData.length - 4
                                                ? "var(--cg-amber)"
                                                : "var(--cg-amber-tint)"
                                        }
                                    />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>

                {/* Summary stats */}
                <dl className="mt-5 pt-4 border-t border-border grid grid-cols-3 gap-4">
                    <div className="text-center">
                        <dt className="text-sm font-semibold text-muted-foreground mb-1">This week</dt>
                        <dd className="text-xl font-bold text-foreground">{lastWeek}</dd>
                    </div>
                    <div className="text-center">
                        <dt className="text-sm font-semibold text-muted-foreground mb-1">
                            {chartData.length}-week total
                        </dt>
                        <dd className="text-xl font-bold text-foreground">{totalLeads}</dd>
                    </div>
                    <div className="text-center">
                        <dt className="text-sm font-semibold text-muted-foreground mb-1">Weekly average</dt>
                        <dd className="text-xl font-bold text-foreground">{avgPerWeek}</dd>
                    </div>
                </dl>
            </div>
        </Card>
    );
}
