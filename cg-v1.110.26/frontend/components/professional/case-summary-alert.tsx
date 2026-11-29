"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Lightbulb,
  TrendingUp,
  TrendingDown,
  Shield,
  CheckCircle2,
  Clock,
} from "lucide-react";

interface CaseSummaryData {
  compliance_score: number;
  compliance_trend: "up" | "down" | "stable";
  priority_level: "low" | "medium" | "high" | "urgent";
  key_insights: string[];
  action_items: string[];
  health_status: "excellent" | "good" | "fair" | "concerning";
}

interface CaseSummaryAlertProps {
  data: CaseSummaryData;
}

const HEALTH_LABELS: Record<CaseSummaryData["health_status"], string> = {
  excellent: "On track",
  good: "On track",
  fair: "Needs review",
  concerning: "Needs review",
};

export function CaseSummaryAlert({ data }: CaseSummaryAlertProps) {
  const needsReview = data.health_status === "fair" || data.health_status === "concerning";
  const colors = needsReview
    ? { text: "text-cg-amber-dark", badge: "bg-cg-amber-subtle text-cg-amber-dark border-border" }
    : { text: "text-cg-sage-dark", badge: "bg-cg-sage-subtle text-cg-sage-dark border-border" };

  return (
    <Card className="bg-card border border-border overflow-hidden">
      <div className="p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <Lightbulb className={`h-6 w-6 shrink-0 ${colors.text}`} aria-hidden="true" />
            <div>
              <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                Case summary
                <Badge variant="outline" size="sm" className={`${colors.badge} border`}>
                  {HEALTH_LABELS[data.health_status]}
                </Badge>
              </h3>
              <p className="text-sm text-muted-foreground">Overview and open action items</p>
            </div>
          </div>

          <div className="text-right">
            <div className="flex items-center gap-2 justify-end">
              <Shield className={`h-5 w-5 ${colors.text}`} aria-hidden="true" />
              <span className={`text-3xl font-bold ${colors.text}`}>{data.compliance_score}%</span>
              {data.compliance_trend === "up" && (
                <TrendingUp className="h-5 w-5 text-cg-sage-dark" aria-label="Trending up" />
              )}
              {data.compliance_trend === "down" && (
                <TrendingDown className="h-5 w-5 text-cg-amber-dark" aria-label="Trending down" />
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-1">Compliance score</p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <section className="space-y-2">
            <h4 className="text-sm font-bold text-foreground mb-3">
              Observations ({data.key_insights.length})
            </h4>
            <ul className="space-y-2">
              {data.key_insights.map((insight, index) => (
                <li
                  key={index}
                  className="flex items-start gap-2 p-3 bg-muted rounded-lg border border-border"
                >
                  <CheckCircle2 className="h-4 w-4 text-cg-slate mt-0.5 shrink-0" aria-hidden="true" />
                  <p className="text-sm text-foreground leading-snug">{insight}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <h4 className="text-sm font-bold text-foreground mb-3">
              {data.action_items.length > 0 ? `Action items (${data.action_items.length})` : "Action items"}
            </h4>
            {data.action_items.length > 0 ? (
              <ul className="space-y-2">
                {data.action_items.map((action, index) => (
                  <li
                    key={index}
                    className="flex items-start gap-2 p-3 bg-cg-amber-subtle rounded-lg border border-border"
                  >
                    <Clock className="h-4 w-4 text-cg-amber-dark mt-0.5 shrink-0" aria-hidden="true" />
                    <p className="text-sm text-foreground leading-snug">{action}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2 p-3 bg-cg-sage-subtle rounded-lg border border-border">
                <CheckCircle2 className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                <p className="text-sm text-cg-sage-dark font-medium">
                  No open action items.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </Card>
  );
}

// Helper to generate sample data for testing
export function generateSampleCaseSummary(
  complianceScore: number = 76
): CaseSummaryData {
  const health_status =
    complianceScore >= 90
      ? "excellent"
      : complianceScore >= 75
      ? "good"
      : complianceScore >= 60
      ? "fair"
      : "concerning";

  return {
    compliance_score: complianceScore,
    compliance_trend: complianceScore >= 75 ? "up" : complianceScore >= 60 ? "stable" : "down",
    priority_level: complianceScore >= 75 ? "low" : complianceScore >= 60 ? "medium" : "high",
    health_status,
    key_insights: [
      "Handoff compliance has improved 12% over the last 30 days",
      "Both parents are responding to ARIA-mediated messages within 4 hours on average",
      "Shared expenses are current with no outstanding balance",
    ],
    action_items:
      complianceScore < 75
        ? [
            "Follow up on 2 missed handoffs from last week",
            "Review recent ARIA flagged messages for escalation patterns",
          ]
        : [],
  };
}
