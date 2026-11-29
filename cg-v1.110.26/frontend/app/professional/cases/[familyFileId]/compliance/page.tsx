"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Shield,
  RefreshCw,
  DollarSign,
  MessageSquare,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  TrendingUp,
  MapPin,
  ArrowRightLeft,
  FileText,
  BarChart3,
  Download,
  Hash,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProfessionalAuth } from "../../../layout";
import { ExchangeBreakdownChart } from "@/components/professional/charts/exchange-breakdown-chart";
import { CaseHealthGauge } from "@/components/professional/charts/case-health-gauge";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ComplianceDashboard {
  overall_score: number;
  exchange_compliance: ExchangeCompliance;
  financial_compliance: FinancialCompliance;
  communication_compliance: CommunicationCompliance;
  period_days: number;
}

interface ExchangeCompliance {
  total_exchanges: number;
  completed_on_time: number;
  completed_late: number;
  missed: number;
  on_time_rate: number;
  gps_verified_rate: number;
  avg_delay_minutes: number;
  by_parent: {
    parent_a: { on_time: number; late: number; missed: number };
    parent_b: { on_time: number; late: number; missed: number };
  };
}

interface FinancialCompliance {
  total_obligations: number;
  paid_on_time: number;
  paid_late: number;
  outstanding: number;
  total_amount_due: number;
  total_amount_paid: number;
  payment_rate: number;
  by_parent: {
    parent_a: { paid: number; outstanding: number };
    parent_b: { paid: number; outstanding: number };
  };
}

interface CommunicationCompliance {
  total_messages: number;
  flagged_messages: number;
  intervention_rate: number;
  avg_response_time_hours: number;
  good_faith_score: number;
  by_parent: {
    parent_a: { messages: number; flagged: number };
    parent_b: { messages: number; flagged: number };
  };
}

export default function CompliancePage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [dashboard, setDashboard] = useState<ComplianceDashboard | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [periodDays, setPeriodDays] = useState("30");
  const [loadError, setLoadError] = useState(false);

  // Pure request; state is applied in promise callbacks so the effect never
  // sets state synchronously.
  const requestCompliance = useCallback(async (): Promise<ComplianceDashboard> => {
    const response = await fetch(
      `${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance?days=${periodDays}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!response.ok) throw new Error(`Compliance request failed: ${response.status}`);
    return response.json();
  }, [token, familyFileId, periodDays]);

  useEffect(() => {
    if (!token || !familyFileId) return;
    let alive = true;
    requestCompliance()
      .then((data) => {
        if (!alive) return;
        setDashboard(data);
        setLoadError(false);
      })
      .catch((error) => {
        console.error("Error fetching compliance:", error);
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [requestCompliance, token, familyFileId]);

  const fetchCompliance = () => {
    if (!token || !familyFileId) return;
    setIsLoading(true);
    setLoadError(false);
    requestCompliance()
      .then((data) => {
        setDashboard(data);
        setLoadError(false);
      })
      .catch((error) => {
        console.error("Error fetching compliance:", error);
        setLoadError(true);
      })
      .finally(() => setIsLoading(false));
  };

  const changePeriod = (value: string) => {
    setIsLoading(true);
    setLoadError(false);
    setPeriodDays(value);
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return "text-cg-sage-dark";
    if (score >= 60) return "text-cg-amber-dark";
    return "text-cg-error";
  };

  const getScoreBgColor = (score: number) => {
    if (score >= 80) return "bg-cg-sage-subtle";
    if (score >= 60) return "bg-cg-amber-subtle";
    return "bg-cg-error-subtle";
  };

  const formatCurrency = (amount: number) => {
    // Clamp tiny negatives so the page never shows "-$0.00".
    const safe = Math.abs(amount) < 0.005 ? 0 : amount;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(safe);
  };

  // Share of a total as a percentage; 0 when the total is 0 (avoids NaN in progress bars).
  const pct = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0);

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case
      </Link>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
            <Shield className="h-6 w-6 text-cg-sage" aria-hidden="true" />
            Compliance dashboard
          </h1>
          <p className="text-muted-foreground mt-1">
            Handoff, expense and message records measured against the parenting plan
          </p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label htmlFor="compliance-period" className="block text-sm font-medium text-foreground mb-1.5">
              Period
            </label>
            <Select value={periodDays} onValueChange={changePeriod}>
              <SelectTrigger id="compliance-period" className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
                <SelectItem value="90">Last 90 days</SelectItem>
                <SelectItem value="365">Last 365 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" onClick={fetchCompliance}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh data
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-cg-sage" aria-hidden="true" />
          Loading compliance data…
        </div>
      ) : loadError ? (
        <Card>
          <CardContent className="py-12 text-center" role="alert">
            <AlertTriangle className="h-10 w-10 mx-auto text-cg-error mb-4" aria-hidden="true" />
            <h3 className="text-lg font-medium text-foreground mb-2">We couldn&apos;t load compliance data</h3>
            <p className="text-muted-foreground mb-4">Check your connection, then try again.</p>
            <Button variant="outline" onClick={fetchCompliance}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : dashboard ? (
        <>
          {/* Health Gauge */}
          <CaseHealthGauge
            score={Math.round(dashboard.overall_score)}
            trend={dashboard.overall_score >= 75 ? "up" : dashboard.overall_score >= 60 ? "stable" : "down"}
          />

          {/* Overall Score Card (keep for additional details) */}
          <Card className="bg-cg-sage-subtle border-cg-sage-tint">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Overall compliance score</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className={`text-5xl font-bold ${getScoreColor(dashboard.overall_score)}`}>
                      {dashboard.overall_score}
                    </span>
                    <span className="text-2xl text-muted-foreground">/ 100</span>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Based on the last {dashboard.period_days} days of activity
                  </p>
                </div>
                <div className={`p-6 rounded-full ${getScoreBgColor(dashboard.overall_score)}`}>
                  {dashboard.overall_score >= 80 ? (
                    <CheckCircle2 className={`h-12 w-12 ${getScoreColor(dashboard.overall_score)}`} aria-hidden="true" />
                  ) : dashboard.overall_score >= 60 ? (
                    <AlertTriangle className={`h-12 w-12 ${getScoreColor(dashboard.overall_score)}`} aria-hidden="true" />
                  ) : (
                    <XCircle className={`h-12 w-12 ${getScoreColor(dashboard.overall_score)}`} aria-hidden="true" />
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Tabs for Different Compliance Areas */}
          <Tabs defaultValue="exchanges" className="space-y-4">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="exchanges" className="flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                Handoffs
              </TabsTrigger>
              <TabsTrigger value="financial" className="flex items-center gap-2">
                <DollarSign className="h-4 w-4" aria-hidden="true" />
                Expenses
              </TabsTrigger>
              <TabsTrigger value="communication" className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                Communication
              </TabsTrigger>
            </TabsList>

            {/* Exchange Compliance */}
            <TabsContent value="exchanges" className="space-y-4">
              {/* Exchange Breakdown Chart */}
              <ExchangeBreakdownChart
                data={{
                  on_time: dashboard.exchange_compliance.completed_on_time,
                  late: dashboard.exchange_compliance.completed_late,
                  missed: dashboard.exchange_compliance.missed,
                  total: dashboard.exchange_compliance.total_exchanges,
                }}
              />

              <div className="grid md:grid-cols-4 gap-4">
                {/* Rates are 0-100 on the wire per ADR-001 — no more * 100. */}
                <MetricCard
                  label="On-time rate"
                  value={`${dashboard.exchange_compliance.on_time_rate.toFixed(0)}%`}
                  icon={<Clock className="h-5 w-5" />}
                  color={dashboard.exchange_compliance.on_time_rate >= 80 ? "green" : "amber"}
                />
                <MetricCard
                  label="GPS-confirmed check-ins"
                  value={`${dashboard.exchange_compliance.gps_verified_rate.toFixed(0)}%`}
                  icon={<MapPin className="h-5 w-5" />}
                  color="blue"
                />
                <MetricCard
                  label="Average delay"
                  value={`${dashboard.exchange_compliance.avg_delay_minutes} min`}
                  icon={<Clock className="h-5 w-5" />}
                  color={dashboard.exchange_compliance.avg_delay_minutes <= 10 ? "green" : "amber"}
                />
                <MetricCard
                  label="Total handoffs"
                  value={dashboard.exchange_compliance.total_exchanges.toString()}
                  icon={<ArrowRightLeft className="h-5 w-5" />}
                  color="slate"
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Handoff breakdown</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                            On time
                          </span>
                          <span className="font-medium">{dashboard.exchange_compliance.completed_on_time}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.exchange_compliance.completed_on_time, dashboard.exchange_compliance.total_exchanges)}
                          className="h-2"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                            Late
                          </span>
                          <span className="font-medium">{dashboard.exchange_compliance.completed_late}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.exchange_compliance.completed_late, dashboard.exchange_compliance.total_exchanges)}
                          className="h-2 [&>div]:bg-cg-amber"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <XCircle className="h-4 w-4 text-cg-error" aria-hidden="true" />
                            Missed
                          </span>
                          <span className="font-medium">{dashboard.exchange_compliance.missed}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.exchange_compliance.missed, dashboard.exchange_compliance.total_exchanges)}
                          className="h-2 [&>div]:bg-cg-error"
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* By Parent */}
              <div className="grid md:grid-cols-2 gap-4">
                <ParentComplianceCard
                  title="Parent A"
                  data={dashboard.exchange_compliance.by_parent.parent_a}
                  color="blue"
                />
                <ParentComplianceCard
                  title="Parent B"
                  data={dashboard.exchange_compliance.by_parent.parent_b}
                  color="purple"
                />
              </div>
            </TabsContent>

            {/* Financial Compliance */}
            <TabsContent value="financial" className="space-y-4">
              <div className="grid md:grid-cols-4 gap-4">
                <MetricCard
                  label="Payment rate"
                  value={`${dashboard.financial_compliance.payment_rate.toFixed(0)}%`}
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  color={dashboard.financial_compliance.payment_rate >= 90 ? "green" : "amber"}
                />
                <MetricCard
                  label="Total paid"
                  value={formatCurrency(dashboard.financial_compliance.total_amount_paid)}
                  icon={<DollarSign className="h-5 w-5" />}
                  color="green"
                />
                <MetricCard
                  label="Outstanding"
                  value={formatCurrency(
                    Math.max(
                      0,
                      dashboard.financial_compliance.total_amount_due -
                        dashboard.financial_compliance.total_amount_paid
                    )
                  )}
                  icon={<DollarSign className="h-5 w-5" />}
                  color={
                    dashboard.financial_compliance.outstanding > 0 ? "amber" : "green"
                  }
                />
                <MetricCard
                  label="Shared expenses"
                  value={dashboard.financial_compliance.total_obligations.toString()}
                  icon={<FileText className="h-5 w-5" />}
                  color="slate"
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Payment status</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                            Paid on time
                          </span>
                          <span className="font-medium">{dashboard.financial_compliance.paid_on_time}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.financial_compliance.paid_on_time, dashboard.financial_compliance.total_obligations)}
                          className="h-2"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                            Paid late
                          </span>
                          <span className="font-medium">{dashboard.financial_compliance.paid_late}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.financial_compliance.paid_late, dashboard.financial_compliance.total_obligations)}
                          className="h-2 [&>div]:bg-cg-amber"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm flex items-center gap-2">
                            <XCircle className="h-4 w-4 text-cg-error" aria-hidden="true" />
                            Outstanding
                          </span>
                          <span className="font-medium">{dashboard.financial_compliance.outstanding}</span>
                        </div>
                        <Progress
                          value={pct(dashboard.financial_compliance.outstanding, dashboard.financial_compliance.total_obligations)}
                          className="h-2 [&>div]:bg-cg-error"
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* By Parent */}
              <div className="grid md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full bg-cg-slate" aria-hidden="true" />
                      Parent A
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">Paid</p>
                        <p className="text-lg font-bold text-cg-sage-dark">
                          {dashboard.financial_compliance.by_parent.parent_a.paid}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">Outstanding</p>
                        <p className="text-lg font-bold text-cg-error">
                          {dashboard.financial_compliance.by_parent.parent_a.outstanding}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full bg-cg-sage" aria-hidden="true" />
                      Parent B
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">Paid</p>
                        <p className="text-lg font-bold text-cg-sage-dark">
                          {dashboard.financial_compliance.by_parent.parent_b.paid}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">Outstanding</p>
                        <p className="text-lg font-bold text-cg-error">
                          {dashboard.financial_compliance.by_parent.parent_b.outstanding}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Communication Compliance */}
            <TabsContent value="communication" className="space-y-4">
              <div className="grid md:grid-cols-4 gap-4">
                <MetricCard
                  label="Good-faith score"
                  value={`${dashboard.communication_compliance.good_faith_score.toFixed(0)}%`}
                  icon={<TrendingUp className="h-5 w-5" />}
                  color={dashboard.communication_compliance.good_faith_score >= 70 ? "green" : "amber"}
                />
                <MetricCard
                  label="ARIA intervention rate"
                  value={`${dashboard.communication_compliance.intervention_rate.toFixed(1)}%`}
                  icon={<AlertTriangle className="h-5 w-5" />}
                  color={dashboard.communication_compliance.intervention_rate <= 10 ? "green" : "amber"}
                />
                <MetricCard
                  label="Average response time"
                  value={`${dashboard.communication_compliance.avg_response_time_hours.toFixed(1)}h`}
                  icon={<Clock className="h-5 w-5" />}
                  color={dashboard.communication_compliance.avg_response_time_hours <= 24 ? "green" : "amber"}
                />
                <MetricCard
                  label="Total messages"
                  value={dashboard.communication_compliance.total_messages.toString()}
                  icon={<MessageSquare className="h-5 w-5" />}
                  color="slate"
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Communication quality</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-8">
                    <div className="flex-1">
                      <p className="text-sm text-muted-foreground mb-2">Good-faith score</p>
                      <Progress
                        value={dashboard.communication_compliance.good_faith_score}
                        className="h-3"
                      />
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-2xl font-bold ${getScoreColor(
                          dashboard.communication_compliance.good_faith_score
                        )}`}
                      >
                        {dashboard.communication_compliance.good_faith_score.toFixed(0)}%
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* By Parent */}
              <div className="grid md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full bg-cg-slate" aria-hidden="true" />
                      Parent A
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Messages sent</span>
                        <span className="font-medium">
                          {dashboard.communication_compliance.by_parent.parent_a.messages}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Flagged</span>
                        <span className="font-medium text-cg-amber-dark">
                          {dashboard.communication_compliance.by_parent.parent_a.flagged}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Flag rate</span>
                        <span className="font-medium">
                          {dashboard.communication_compliance.by_parent.parent_a.messages > 0
                            ? (
                              (dashboard.communication_compliance.by_parent.parent_a.flagged /
                                dashboard.communication_compliance.by_parent.parent_a.messages) *
                              100
                            ).toFixed(1)
                            : 0}
                          %
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full bg-cg-sage" aria-hidden="true" />
                      Parent B
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Messages sent</span>
                        <span className="font-medium">
                          {dashboard.communication_compliance.by_parent.parent_b.messages}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Flagged</span>
                        <span className="font-medium text-cg-amber-dark">
                          {dashboard.communication_compliance.by_parent.parent_b.flagged}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Flag rate</span>
                        <span className="font-medium">
                          {dashboard.communication_compliance.by_parent.parent_b.messages > 0
                            ? (
                              (dashboard.communication_compliance.by_parent.parent_b.flagged /
                                dashboard.communication_compliance.by_parent.parent_b.messages) *
                              100
                            ).toFixed(1)
                            : 0}
                          %
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>

          {/* Report Generation & Export */}
          <ReportGenerationSection familyFileId={familyFileId} token={token} periodDays={periodDays} />
        </>
      ) : (
        <Card>
          <CardContent className="py-12 text-center">
            <Shield className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            <h3 className="text-lg font-medium text-foreground mb-2">No compliance data for this period</h3>
            <p className="text-muted-foreground mb-4">
              Handoff, expense and message metrics appear here once the family has activity in the selected period.
            </p>
            {periodDays !== "365" && (
              <Button variant="outline" onClick={() => changePeriod("365")}>
                Show the last 365 days
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Metric Card Component
function MetricCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: "green" | "amber" | "red" | "blue" | "slate";
}) {
  const colorClasses = {
    green: "text-cg-sage",
    amber: "text-cg-amber",
    red: "text-cg-error",
    blue: "text-cg-slate",
    slate: "text-muted-foreground",
  };

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-xl font-bold mt-1">{value}</p>
          </div>
          <span className={colorClasses[color]} aria-hidden="true">{icon}</span>
        </div>
      </CardContent>
    </Card>
  );
}

// Parent Compliance Card for Exchanges
function ParentComplianceCard({
  title,
  data,
  color,
}: {
  title: string;
  data: { on_time: number; late: number; missed: number };
  color: "blue" | "purple";
}) {
  const total = data.on_time + data.late + data.missed;
  const onTimeRate = total > 0 ? (data.on_time / total) * 100 : 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <span className={`h-3 w-3 rounded-full ${color === "blue" ? "bg-cg-slate" : "bg-cg-sage"}`} aria-hidden="true" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-sm text-muted-foreground">On-time rate</span>
            <span className={`font-bold ${onTimeRate >= 80 ? "text-cg-sage-dark" : "text-cg-amber-dark"}`}>
              {onTimeRate.toFixed(0)}%
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2 bg-cg-sage-subtle rounded">
              <p className="text-lg font-bold text-cg-sage-dark">{data.on_time}</p>
              <p className="text-sm text-muted-foreground">On time</p>
            </div>
            <div className="p-2 bg-cg-amber-subtle rounded">
              <p className="text-lg font-bold text-cg-amber-dark">{data.late}</p>
              <p className="text-sm text-muted-foreground">Late</p>
            </div>
            <div className="p-2 bg-cg-error-subtle rounded">
              <p className="text-lg font-bold text-cg-error">{data.missed}</p>
              <p className="text-sm text-muted-foreground">Missed</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Report Generation & Export Section
function ReportGenerationSection({
  familyFileId,
  token,
  periodDays,
}: {
  familyFileId: string;
  token: string | null;
  periodDays: string;
}) {
  const [exportFormat, setExportFormat] = useState("pdf");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedReportId, setGeneratedReportId] = useState<string | null>(null);
  const [verificationHash, setVerificationHash] = useState<string | null>(null);
  const [downloadCount, setDownloadCount] = useState(0);

  const generateReport = async () => {
    if (!token) return;
    setIsGenerating(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance/report`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ period_days: parseInt(periodDays), export_format: exportFormat }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setGeneratedReportId(data.id);
        setVerificationHash(data.content_hash);
      }
    } catch (err) {
      console.error("Error generating report:", err);
    } finally {
      setIsGenerating(false);
    }
  };

  const trackDownload = async () => {
    if (!token || !generatedReportId) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/professional/reports/${generatedReportId}/download`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (res.ok) {
        const data = await res.json();
        setDownloadCount(data.download_count || downloadCount + 1);
      }
    } catch (err) {
      console.error("Error tracking download:", err);
    }
  };

  const verifyReport = async () => {
    if (!token || !generatedReportId) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/professional/reports/${generatedReportId}/verify`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setVerificationHash(data.content_hash);
        setDownloadCount(data.download_count || 0);
      }
    } catch (err) {
      console.error("Error verifying report:", err);
    }
  };

  return (
    <Card className="border-cg-sage-tint">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <FileText className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
          Generate compliance report
        </CardTitle>
        <CardDescription>
          Export a compliance report with a SHA-256 hash that confirms the file has not changed since it was generated
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="compliance-export-format" className="text-sm font-medium text-foreground block mb-1.5">
              Export format
            </label>
            <Select value={exportFormat} onValueChange={setExportFormat}>
              <SelectTrigger id="compliance-export-format" className="w-[160px] bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pdf">PDF report</SelectItem>
                <SelectItem value="csv">CSV export</SelectItem>
                <SelectItem value="json">JSON data</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={generateReport} disabled={isGenerating}>
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            )}
            {isGenerating ? "Generating report…" : "Generate report"}
          </Button>

          {generatedReportId && (
            <>
              <Button variant="outline" onClick={trackDownload}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download report ({downloadCount})
              </Button>
              <Button variant="outline" onClick={verifyReport}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Verify report
              </Button>
            </>
          )}
        </div>

        {/* Verification Hash */}
        {verificationHash && (
          <div className="mt-4 p-3 bg-white border border-cg-sage-subtle rounded-lg">
            <div className="flex items-center gap-2 mb-1.5">
              <Hash className="h-3.5 w-3.5 text-cg-sage-dark" aria-hidden="true" />
              <span className="text-sm font-semibold text-foreground">
                SHA-256 verification hash
              </span>
            </div>
            <code className="text-sm text-muted-foreground font-mono break-all leading-relaxed">
              {verificationHash}
            </code>
            {downloadCount > 0 && (
              <p className="text-sm text-muted-foreground mt-2">
                Downloaded {downloadCount} time{downloadCount !== 1 ? "s" : ""}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

