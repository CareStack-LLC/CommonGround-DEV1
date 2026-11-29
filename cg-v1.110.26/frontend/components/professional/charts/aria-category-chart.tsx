"use client";

import { Card } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { MessageSquare, AlertTriangle } from "lucide-react";

interface ARIACategoryData {
  category: string;
  count: number;
  percentage?: number;
}

interface ARIACategoryChartProps {
  data: ARIACategoryData[];
  totalMessages?: number;
}

// Category colours are tokens. Red is kept for threats and profanity only;
// other categories use amber and slate so no parent's messages read as "at fault".
const CATEGORY_COLORS: Record<string, string> = {
  hostility: "var(--cg-amber-dark)",
  blame: "var(--cg-amber)",
  "passive-aggressive": "var(--cg-amber)",
  profanity: "var(--cg-error)",
  dismissive: "var(--cg-slate)",
  controlling: "var(--cg-slate-dark)",
  threatening: "var(--cg-error-dark)",
  sarcasm: "var(--cg-slate)",
};

const CATEGORY_LABELS: Record<string, string> = {
  hostility: "Hostility",
  blame: "Blame",
  "passive-aggressive": "Passive-aggressive",
  profanity: "Profanity",
  dismissive: "Dismissive",
  controlling: "Controlling",
  threatening: "Threatening",
  sarcasm: "Sarcasm",
};

export function ARIACategoryChart({ data, totalMessages = 0 }: ARIACategoryChartProps) {
  const sortedData = [...data].sort((a, b) => b.count - a.count);
  const topCategories = sortedData.slice(0, 6);

  const chartData = topCategories.map((item) => ({
    category: CATEGORY_LABELS[item.category] || item.category,
    count: item.count,
    fill: CATEGORY_COLORS[item.category] || "var(--muted-foreground)",
  }));

  const totalInterventions = data.reduce((sum, item) => sum + item.count, 0);

  return (
    <Card className="border-border">
      <div className="p-6">
        <div className="flex items-start justify-between mb-6">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-cg-amber" aria-hidden="true" />
            <div>
              <h3 className="text-lg font-bold text-foreground">ARIA flags by category</h3>
              <p className="text-sm text-muted-foreground">Categories with the most flags</p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-3xl font-bold text-foreground">{totalInterventions}</div>
            <p className="text-sm text-muted-foreground mt-1">
              {totalInterventions === 1 ? "Flag" : "Flags"} in total
            </p>
          </div>
        </div>

        {chartData.length > 0 ? (
          <>
            <div
              className="h-[280px] -ml-4"
              role="img"
              aria-label={`ARIA flags by category: ${chartData
                .map((d) => `${d.category}, ${d.count}`)
                .join("; ")}.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 20, bottom: 5, left: 80 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={true} vertical={false} />
                  <XAxis
                    type="number"
                    stroke="var(--muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={{ stroke: "var(--border)" }}
                  />
                  <YAxis
                    type="category"
                    dataKey="category"
                    stroke="var(--muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={{ stroke: "var(--border)" }}
                    width={75}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      boxShadow: "var(--portal-shadow-sm)",
                    }}
                    labelStyle={{ color: "var(--foreground)", fontWeight: 600, marginBottom: "4px" }}
                    formatter={(value) => [value || 0, "Flags"]}
                  />
                  <Bar dataKey="count" radius={[0, 8, 8, 0]} animationDuration={300}>
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Category Legend */}
            <ul className="mt-6 pt-4 border-t border-border grid grid-cols-2 md:grid-cols-3 gap-3">
              {chartData.map((item) => (
                <li key={item.category} className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-sm" style={{ backgroundColor: item.fill }} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{item.category}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.count} ({totalMessages > 0 ? ((item.count / totalMessages) * 100).toFixed(1) : 0}% of messages)
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="text-center py-12 text-muted-foreground">
            <MessageSquare className="h-12 w-12 mx-auto mb-3 opacity-30" aria-hidden="true" />
            <p className="text-sm">
              No ARIA flags yet. When ARIA flags a message, its category is counted here.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
