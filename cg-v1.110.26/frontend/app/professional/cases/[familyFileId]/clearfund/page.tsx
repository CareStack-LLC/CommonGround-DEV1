"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  DollarSign,
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertCircle,
  Filter,
  Receipt,
  CreditCard,
  Users,
  TrendingUp,
  FileText,
  ExternalLink,
  XCircle,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Obligation {
  id: string;
  title: string;
  description?: string;
  purpose_category: string;
  total_amount: number;
  petitioner_share: number;
  respondent_share: number;
  petitioner_percentage: number;
  amount_funded: number;
  amount_spent: number;
  amount_verified: number;
  status: string;
  due_date?: string;
  verification_required: boolean;
  receipt_required: boolean;
  created_at: string;
  funded_at?: string;
  verified_at?: string;
  child_ids?: string[];
  children_names?: string[];
  source_type: string;
  // Funding records
  funding_records?: FundingRecord[];
  // Verification
  verification_artifacts?: VerificationArtifact[];
}

interface FundingRecord {
  id: string;
  parent_id: string;
  parent_name?: string;
  amount_required: number;
  amount_funded: number;
  is_fully_funded: boolean;
  funded_at?: string;
}

interface VerificationArtifact {
  id: string;
  artifact_type: string;
  vendor_name?: string;
  amount_verified: number;
  receipt_url?: string;
  verified_at?: string;
  verification_method?: string;
}

interface FinancialStats {
  total_obligations: number;
  total_amount: number;
  amount_funded: number;
  amount_verified: number;
  pending_count: number;
  parent_a_contribution: number;
  parent_b_contribution: number;
  parent_a_compliance: number;
  parent_b_compliance: number;
  top_category?: string;
  child_support_paid_pct?: number;
}

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** Dollars, never "-$0.00": amounts that round to zero show as $0.00. */
const formatCurrency = (amount: number) =>
  currencyFormatter.format(Math.abs(amount) < 0.005 ? 0 : amount);

/** Full date ("March 4, 2026"); date-only strings are read as local days, not UTC. */
const formatFullDate = (value: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
};

const humanize = (value: string) =>
  value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default function CaseClearFundPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [stats, setStats] = useState<FinancialStats | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedObligation, setSelectedObligation] = useState<Obligation | null>(null);

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}|${statusFilter}|${categoryFilter}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchObligations = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}|${statusFilter}|${categoryFilter}`;
    const headers = { Authorization: `Bearer ${token}` };

    return (async () => {
      // Build query params
      const query = new URLSearchParams();
      query.append("case_id", familyFileId);
      if (statusFilter !== "all") query.append("status", statusFilter);
      if (categoryFilter !== "all") query.append("category", categoryFilter);

      // Fetch obligations
      const response = await fetch(`${API_BASE}/api/v1/clearfund/obligations?${query}`, { headers });
      if (response.ok) {
        const data = await response.json();
        setObligations(data.items || data.obligations || []);
      }

      // Fetch financial stats
      const statsResponse = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance/financials`,
        { headers }
      );
      if (statsResponse.ok) {
        setStats(await statsResponse.json());
      }
    })()
      .catch((error) => {
        console.error("Error fetching obligations:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token, statusFilter, categoryFilter]);

  useEffect(() => {
    fetchObligations();
  }, [fetchObligations]);

  const getStatusBadge = (status: string) => {
    const statusConfig: Record<string, { color: string; icon: typeof CheckCircle2 }> = {
      open: { color: "bg-cg-slate-subtle text-cg-slate-dark", icon: Clock },
      partially_funded: { color: "bg-cg-amber-subtle text-cg-amber-dark", icon: TrendingUp },
      funded: { color: "bg-cg-sage-subtle text-cg-sage-dark", icon: CheckCircle2 },
      authorized: { color: "bg-cg-slate-subtle text-cg-slate-dark", icon: CreditCard },
      pending_verification: { color: "bg-cg-amber-subtle text-cg-amber-dark", icon: Receipt },
      verified: { color: "bg-cg-sage-subtle text-cg-sage-dark", icon: CheckCircle2 },
      completed: { color: "bg-slate-100 text-slate-800", icon: CheckCircle2 },
      expired: { color: "bg-slate-100 text-slate-800", icon: AlertCircle },
      cancelled: { color: "bg-slate-100 text-slate-700", icon: XCircle },
    };
    const config = statusConfig[status] || statusConfig.open;
    const Icon = config.icon;

    return (
      <Badge className={config.color}>
        <Icon className="h-3 w-3 mr-1" aria-hidden="true" />
        {humanize(status)}
      </Badge>
    );
  };

  const getCategoryLabel = (category: string) => {
    const labels: Record<string, string> = {
      medical: "Medical",
      education: "Education",
      sports: "Sports",
      device: "Device",
      camp: "Camp",
      clothing: "Clothing",
      transportation: "Transportation",
      child_support: "Child support",
      extracurricular: "Extracurricular",
      childcare: "Childcare",
      other: "Other",
    };
    return labels[category] || humanize(category);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 min-h-[50vh]" role="status">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
        <span className="text-sm text-muted-foreground">Loading ClearFund shared expenses…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case file
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <DollarSign className="h-8 w-8 text-cg-sage-dark shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">ClearFund</h1>
            <p className="text-muted-foreground">
              Shared expenses, funding status and receipts (read-only)
            </p>
          </div>
        </div>
      </div>

      {/* Financial summary */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <SummaryCard label="Total amount" value={formatCurrency(stats.total_amount)} icon={<DollarSign className="h-5 w-5 text-cg-slate" aria-hidden="true" />} />
          <SummaryCard label="Amount funded" value={formatCurrency(stats.amount_funded)} icon={<CheckCircle2 className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />} />
          <SummaryCard label="Amount verified by receipt" value={formatCurrency(stats.amount_verified)} icon={<Receipt className="h-5 w-5 text-cg-slate" aria-hidden="true" />} />
          <SummaryCard label="Shared expenses pending" value={String(stats.pending_count)} icon={<Clock className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />} />
        </div>
      )}

      {/* Insights */}
      {stats && (
        <div className="grid md:grid-cols-2 gap-4">
          <Card>
            <CardContent className="pt-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Largest category</p>
                <p className="text-lg font-bold mt-1">
                  {stats.top_category ? getCategoryLabel(stats.top_category) : "No shared expenses yet"}
                </p>
              </div>
              <TrendingUp className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p id="child-support-paid-label" className="text-xs text-muted-foreground">Child support paid</p>
                  <p className="text-lg font-bold mt-1">
                    {stats.child_support_paid_pct != null ? `${stats.child_support_paid_pct}%` : "Not recorded"}
                  </p>
                </div>
                <Users className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              </div>
              <Progress
                value={stats.child_support_paid_pct || 0}
                className="h-2"
                aria-labelledby="child-support-paid-label"
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Contribution by party */}
      {stats && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              Contributions by party
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-6">
              <PartyContribution
                id="party-a"
                label="Petitioner (Parent A)"
                amount={formatCurrency(stats.parent_a_contribution)}
                rate={stats.parent_a_compliance}
              />
              <PartyContribution
                id="party-b"
                label="Respondent (Parent B)"
                amount={formatCurrency(stats.parent_b_contribution)}
                rate={stats.parent_b_compliance}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="clearfund-status-filter" className="text-sm">Status</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger id="clearfund-status-filter" className="w-[200px]">
              <Filter className="h-4 w-4 mr-2" aria-hidden="true" />
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="partially_funded">Partially funded</SelectItem>
              <SelectItem value="funded">Funded</SelectItem>
              <SelectItem value="pending_verification">Pending verification</SelectItem>
              <SelectItem value="verified">Verified</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="clearfund-category-filter" className="text-sm">Category</Label>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger id="clearfund-category-filter" className="w-[200px]">
              <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              <SelectItem value="medical">Medical</SelectItem>
              <SelectItem value="education">Education</SelectItem>
              <SelectItem value="sports">Sports</SelectItem>
              <SelectItem value="extracurricular">Extracurricular</SelectItem>
              <SelectItem value="childcare">Childcare</SelectItem>
              <SelectItem value="transportation">Transportation</SelectItem>
              <SelectItem value="clothing">Clothing</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Shared expense list */}
      <div className="space-y-4">
        {obligations.length > 0 ? (
          obligations.map((obligation) => (
            <ObligationCard
              key={obligation.id}
              obligation={obligation}
              onViewDetails={() => setSelectedObligation(obligation)}
              getStatusBadge={getStatusBadge}
              getCategoryLabel={getCategoryLabel}
            />
          ))
        ) : (
          <Card>
            <CardContent className="py-12 text-center">
              <DollarSign className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
              <h2 className="font-medium text-foreground mb-2">No shared expenses match these filters</h2>
              <p className="text-muted-foreground text-sm mb-5">
                Shared expenses the parents add in ClearFund appear here.
              </p>
              {(statusFilter !== "all" || categoryFilter !== "all") && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setStatusFilter("all");
                    setCategoryFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Shared expense detail dialog */}
      <ObligationDetailDialog
        obligation={selectedObligation}
        onClose={() => setSelectedObligation(null)}
        getStatusBadge={getStatusBadge}
        getCategoryLabel={getCategoryLabel}
      />
    </div>
  );
}

function SummaryCard({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-bold mt-1">{value}</p>
          </div>
          {icon}
        </div>
      </CardContent>
    </Card>
  );
}

function PartyContribution({
  id,
  label,
  amount,
  rate,
}: {
  id: string;
  label: string;
  amount: string;
  rate: number;
}) {
  const pct = Math.round(rate * 100);
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span id={`${id}-label`} className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{amount}</span>
      </div>
      <div className="flex items-center gap-3">
        <Progress value={rate * 100} className="flex-1 h-3" aria-labelledby={`${id}-label`} />
        <span className="text-sm font-medium w-12 text-right">{pct}%</span>
      </div>
    </div>
  );
}

// Shared expense card
function ObligationCard({
  obligation,
  onViewDetails,
  getStatusBadge,
  getCategoryLabel,
}: {
  obligation: Obligation;
  onViewDetails: () => void;
  getStatusBadge: (status: string) => ReactNode;
  getCategoryLabel: (category: string) => string;
}) {
  const fundingProgress =
    obligation.total_amount > 0
      ? (obligation.amount_funded / obligation.total_amount) * 100
      : 0;

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: info */}
          <div className="flex items-start gap-4 flex-1">
            <DollarSign className="h-5 w-5 text-cg-sage-dark shrink-0 mt-1" aria-hidden="true" />
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                {getStatusBadge(obligation.status)}
                <Badge variant="outline" className="text-xs">
                  {getCategoryLabel(obligation.purpose_category)}
                </Badge>
                {obligation.verification_required && (
                  <Badge variant="outline" className="text-xs bg-cg-slate-tint text-cg-slate-dark border-cg-slate-tint">
                    <Receipt className="h-3 w-3 mr-1" aria-hidden="true" />
                    Receipt required
                  </Badge>
                )}
              </div>
              <p className="font-medium">{obligation.title}</p>
              {obligation.description && (
                <p className="text-sm text-muted-foreground line-clamp-1">
                  {obligation.description}
                </p>
              )}
              {obligation.children_names && obligation.children_names.length > 0 && (
                <p className="text-xs text-muted-foreground mt-1">
                  For: {obligation.children_names.join(", ")}
                </p>
              )}
            </div>
          </div>

          {/* Center: funding progress */}
          <div className="lg:w-56">
            <div className="flex items-center justify-between text-sm mb-1">
              <span id={`funded-${obligation.id}`} className="text-muted-foreground">Funded</span>
              <span className="font-medium">
                {formatCurrency(obligation.amount_funded)} of {formatCurrency(obligation.total_amount)}
              </span>
            </div>
            <Progress value={fundingProgress} className="h-2" aria-labelledby={`funded-${obligation.id}`} />
            <div className="flex items-center justify-between text-xs text-muted-foreground mt-1">
              <span>
                Split {Math.round(obligation.petitioner_percentage)}% / {Math.round(100 - obligation.petitioner_percentage)}%
              </span>
              <span>{Math.round(fundingProgress)}% funded</span>
            </div>
          </div>

          {/* Right: amount and action */}
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-lg font-bold">{formatCurrency(obligation.total_amount)}</p>
              {obligation.due_date && (
                <p className="text-xs text-muted-foreground">
                  Due {formatFullDate(obligation.due_date)}
                </p>
              )}
            </div>
            <Button variant="outline" onClick={onViewDetails} aria-label={`View details for ${obligation.title}`}>
              View details
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Shared expense detail dialog
function ObligationDetailDialog({
  obligation,
  onClose,
  getStatusBadge,
  getCategoryLabel,
}: {
  obligation: Obligation | null;
  onClose: () => void;
  getStatusBadge: (status: string) => ReactNode;
  getCategoryLabel: (category: string) => string;
}) {
  return (
    <Dialog open={obligation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        {obligation && (
          <>
            <DialogHeader>
              <DialogTitle>{obligation.title}</DialogTitle>
              <DialogDescription>
                {obligation.description || `Shared expense added ${formatFullDate(obligation.created_at)}.`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-6">
              {/* Status and category */}
              <div className="flex items-center gap-3 flex-wrap">
                {getStatusBadge(obligation.status)}
                <Badge variant="outline">{getCategoryLabel(obligation.purpose_category)}</Badge>
                <Badge variant="outline">{humanize(obligation.source_type)}</Badge>
              </div>

              {/* Amount breakdown */}
              <div className="grid md:grid-cols-3 gap-4">
                <div className="p-4 bg-muted/50 rounded-lg text-center">
                  <p className="text-sm text-muted-foreground">Total amount</p>
                  <p className="text-2xl font-bold">{formatCurrency(obligation.total_amount)}</p>
                </div>
                <div className="p-4 bg-cg-sage-subtle rounded-lg text-center">
                  <p className="text-sm text-cg-sage-dark">Amount funded</p>
                  <p className="text-2xl font-bold text-cg-sage-dark">
                    {formatCurrency(obligation.amount_funded)}
                  </p>
                </div>
                <div className="p-4 bg-cg-slate-tint rounded-lg text-center">
                  <p className="text-sm text-cg-slate-dark">Amount verified</p>
                  <p className="text-2xl font-bold text-cg-slate-dark">
                    {formatCurrency(obligation.amount_verified)}
                  </p>
                </div>
              </div>

              {/* Split */}
              <div>
                <h3 className="text-sm font-medium text-muted-foreground mb-3">
                  Who pays what
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="p-4 bg-cg-slate-subtle rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">
                        Petitioner ({Math.round(obligation.petitioner_percentage)}%)
                      </span>
                      <span className="font-bold text-foreground">
                        {formatCurrency(obligation.petitioner_share)}
                      </span>
                    </div>
                  </div>
                  <div className="p-4 bg-cg-sage-subtle rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">
                        Respondent ({Math.round(100 - obligation.petitioner_percentage)}%)
                      </span>
                      <span className="font-bold text-foreground">
                        {formatCurrency(obligation.respondent_share)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Funding records */}
              {obligation.funding_records && obligation.funding_records.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-3">
                    Funding records ({obligation.funding_records.length})
                  </h3>
                  <ul className="space-y-2">
                    {obligation.funding_records.map((record) => (
                      <li
                        key={record.id}
                        className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                      >
                        <div className="flex items-center gap-2">
                          {record.is_fully_funded ? (
                            <CheckCircle2 className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                          ) : (
                            <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                          )}
                          <span className="text-sm">
                            {record.parent_name || "Parent"}
                            <span className="sr-only">
                              {record.is_fully_funded ? ", fully funded" : ", not fully funded"}
                            </span>
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-sm font-medium">
                            {formatCurrency(record.amount_funded)} of {formatCurrency(record.amount_required)}
                          </span>
                          {record.funded_at && (
                            <p className="text-xs text-muted-foreground">
                              {formatFullDate(record.funded_at)}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Receipts */}
              {obligation.verification_artifacts && obligation.verification_artifacts.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-3">
                    Receipts and verification ({obligation.verification_artifacts.length})
                  </h3>
                  <ul className="space-y-2">
                    {obligation.verification_artifacts.map((artifact) => (
                      <li
                        key={artifact.id}
                        className="flex items-center justify-between p-3 bg-cg-slate-tint rounded-lg"
                      >
                        <div className="flex items-center gap-3">
                          <Receipt className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                          <div>
                            <p className="text-sm font-medium">{artifact.vendor_name || "Receipt"}</p>
                            <p className="text-xs text-muted-foreground">
                              {humanize(artifact.artifact_type)}
                              {artifact.verification_method &&
                                ` · ${artifact.verification_method.replace(/_/g, " ")}`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-medium">
                            {formatCurrency(artifact.amount_verified)}
                          </span>
                          {artifact.receipt_url && (
                            <a
                              href={artifact.receipt_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open receipt from ${artifact.vendor_name || "vendor"} in a new tab`}
                              className={buttonVariants({ variant: "outline", size: "icon" })}
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Children */}
              {obligation.children_names && obligation.children_names.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Children</h3>
                  <div className="flex flex-wrap gap-2">
                    {obligation.children_names.map((name, index) => (
                      <Badge key={index} variant="outline">
                        {name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Dates */}
              <dl className="grid md:grid-cols-3 gap-4 text-sm">
                <div>
                  <dt className="text-muted-foreground">Added</dt>
                  <dd className="font-medium">{formatFullDate(obligation.created_at)}</dd>
                </div>
                {obligation.due_date && (
                  <div>
                    <dt className="text-muted-foreground">Due date</dt>
                    <dd className="font-medium">{formatFullDate(obligation.due_date)}</dd>
                  </div>
                )}
                {obligation.verified_at && (
                  <div>
                    <dt className="text-muted-foreground">Verified</dt>
                    <dd className="font-medium">{formatFullDate(obligation.verified_at)}</dd>
                  </div>
                )}
              </dl>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
