"use client";

import { Card } from "@tremor/react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { TrendingUp, Shield } from "lucide-react";

interface ComplianceData {
  date: string;
  firm_avg: number;
  parent_a_avg?: number;
  parent_b_avg?: number;
}

interface ComplianceLineChartProps {
  data?: ComplianceData[];
  period?: "7d" | "30d" | "90d";
}

const PERIOD_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const;

const SERIES_LABELS: Record<string, string> = {
  firm_avg: "Firm average",
  parent_a_avg: "Parent A average",
  parent_b_avg: "Parent B average",
};

export function ComplianceLineChart({ data, period = "30d" }: ComplianceLineChartProps) {
  // Only real data is charted. (This used to fill in random sample numbers
  // when no data was passed, which would show invented figures.)
  const chartData = data ?? [];
  const days = PERIOD_DAYS[period];

  const header = (
    <div className="flex items-center gap-3">
      <Shield className="h-5 w-5 text-cg-sage" aria-hidden="true" />
      <div>
        <h3 className="text-lg font-bold text-foreground">Firm-wide compliance trend</h3>
        <p className="text-sm text-muted-foreground">Last {days} days</p>
      </div>
    </div>
  );

  if (chartData.length === 0) {
    return (
      <Card className="border-border">
        <div className="p-6">
          <div className="mb-6">{header}</div>
          <p className="py-12 text-center text-sm text-muted-foreground">
            No compliance data for the last {days} days. Scores appear here once your cases have
            scheduled handoffs.
          </p>
        </div>
      </Card>
    );
  }

  // Calculate trend
  const firstValue = chartData[0]?.firm_avg || 0;
  const lastValue = chartData[chartData.length - 1]?.firm_avg || 0;
  const trend = lastValue - firstValue;
  const values = chartData.map((d) => d.firm_avg);
  const average = values.reduce((sum, v) => sum + v, 0) / values.length;
  const peak = Math.max(...values);
  const lowest = Math.min(...values);

  return (
    <Card className="border-border">
      <div className="p-6">
        <div className="flex items-start justify-between mb-6">
          {header}
          <div className="text-right">
            <div className="flex items-center gap-2">
              <TrendingUp
                className={`h-4 w-4 ${trend >= 0 ? "text-cg-sage-dark" : "text-cg-amber rotate-180"}`}
                aria-hidden="true"
              />
              <span className="text-2xl font-bold text-foreground">
                {trend >= 0 ? "+" : ""}{trend.toFixed(1)} points
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-1">Change over {days} days</p>
          </div>
        </div>

        <div
          className="h-[280px] -ml-4"
          role="img"
          aria-label={`Firm average compliance over the last ${days} days: average ${average.toFixed(1)}%, highest ${peak.toFixed(1)}%, lowest ${lowest.toFixed(1)}%.`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="date"
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  boxShadow: "var(--portal-shadow-sm)",
                }}
                labelStyle={{ color: "var(--foreground)", fontWeight: 600, marginBottom: "4px" }}
                formatter={(value, name) => [
                  `${(Number(value) || 0).toFixed(1)}%`,
                  SERIES_LABELS[String(name)] || String(name),
                ]}
              />
              <Legend
                wrapperStyle={{ paddingTop: "20px" }}
                iconType="line"
                formatter={(value) => (
                  <span className="text-sm font-medium text-muted-foreground">
                    {SERIES_LABELS[value] || value}
                  </span>
                )}
              />
              <Line
                type="monotone"
                dataKey="firm_avg"
                stroke="var(--cg-sage)"
                strokeWidth={3}
                dot={{ fill: "var(--cg-sage)", r: 4 }}
                activeDot={{ r: 6, fill: "var(--cg-sage)" }}
                animationDuration={300}
              />
              <Line
                type="monotone"
                dataKey="parent_a_avg"
                stroke="var(--cg-slate)"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={{ fill: "var(--cg-slate)", r: 3 }}
                activeDot={{ r: 5 }}
                animationDuration={300}
              />
              <Line
                type="monotone"
                dataKey="parent_b_avg"
                stroke="var(--cg-amber)"
                strokeWidth={2}
                strokeDasharray="2 4"
                dot={{ fill: "var(--cg-amber)", r: 3 }}
                activeDot={{ r: 5 }}
                animationDuration={300}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <dl className="mt-6 pt-4 border-t border-border grid grid-cols-3 gap-4">
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Average</dt>
            <dd className="text-xl font-bold text-foreground">{average.toFixed(1)}%</dd>
          </div>
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Highest</dt>
            <dd className="text-xl font-bold text-foreground">{peak.toFixed(1)}%</dd>
          </div>
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Lowest</dt>
            <dd className="text-xl font-bold text-foreground">{lowest.toFixed(1)}%</dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}
