"use client";

import { Card } from "@/components/ui/card";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { CheckCircle2, Clock, CircleSlash, Calendar } from "lucide-react";

interface ExchangeBreakdownData {
  on_time: number;
  late: number;
  missed: number;
  total: number;
}

interface ExchangeBreakdownChartProps {
  data: ExchangeBreakdownData;
}

export function ExchangeBreakdownChart({ data }: ExchangeBreakdownChartProps) {
  const chartData = [
    { name: "On time", value: data.on_time, color: "var(--cg-sage)", icon: CheckCircle2 },
    { name: "Late", value: data.late, color: "var(--cg-amber)", icon: Clock },
    { name: "Missed", value: data.missed, color: "var(--cg-slate)", icon: CircleSlash },
  ].filter((item) => item.value > 0);

  const onTimeRate = data.total > 0 ? ((data.on_time / data.total) * 100).toFixed(1) : "0.0";
  const completed = data.on_time + data.late;
  const plural = (n: number) => (n === 1 ? "handoff" : "handoffs");

  return (
    <Card className="border-border">
      <div className="p-6">
        <div className="flex items-start justify-between mb-6">
          <div className="flex items-center gap-3">
            <Calendar className="h-5 w-5 text-cg-amber" aria-hidden="true" />
            <div>
              <h3 className="text-lg font-bold text-foreground">Handoff compliance</h3>
              <p className="text-sm text-muted-foreground">Handoffs in the selected period</p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-3xl font-bold text-cg-sage">{onTimeRate}%</div>
            <p className="text-sm text-muted-foreground mt-1">On-time rate</p>
          </div>
        </div>

        {chartData.length > 0 ? (
          <div className="flex flex-col lg:flex-row items-center gap-6">
            <div
              className="w-full lg:w-1/2 h-[240px]"
              role="img"
              aria-label={`Handoffs by outcome: ${data.on_time} on time, ${data.late} late, ${data.missed} missed, of ${data.total} total.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={4}
                    dataKey="value"
                    animationDuration={300}
                  >
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      boxShadow: "var(--portal-shadow-sm)",
                    }}
                    formatter={(value) => [value || 0, ""]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <ul className="w-full lg:w-1/2 space-y-3">
              {chartData.map((item) => {
                const Icon = item.icon;
                const percentage = ((item.value / data.total) * 100).toFixed(1);
                return (
                  <li
                    key={item.name}
                    className="flex items-center justify-between p-3 bg-muted rounded-lg border border-border"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="h-4 w-4" style={{ color: item.color }} aria-hidden="true" />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.name}</p>
                        <p className="text-sm text-muted-foreground">{percentage}% of total</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-bold text-foreground">{item.value}</p>
                      <p className="text-xs text-muted-foreground">{plural(item.value)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="text-center py-12 text-muted-foreground">
            <Calendar className="h-12 w-12 mx-auto mb-3 opacity-30" aria-hidden="true" />
            <p className="text-sm">
              No handoffs in this period. Scheduled handoffs and check-ins will appear here.
            </p>
          </div>
        )}

        <dl className="mt-6 pt-4 border-t border-border grid grid-cols-3 gap-4">
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Total</dt>
            <dd className="text-xl font-bold text-foreground">{data.total}</dd>
          </div>
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Completed</dt>
            <dd className="text-xl font-bold text-foreground">{completed}</dd>
          </div>
          <div className="text-center">
            <dt className="text-sm font-semibold text-muted-foreground mb-1">Completion rate</dt>
            <dd className="text-xl font-bold text-foreground">
              {data.total > 0 ? ((completed / data.total) * 100).toFixed(0) : 0}%
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}
