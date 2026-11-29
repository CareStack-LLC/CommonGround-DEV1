"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  FileText,
  Clock,
  CheckCircle,
  AlertCircle,
  Eye,
  ChevronRight,
  Filter,
  Search,
  Scale,
  Calendar,
  User,
} from "lucide-react";
import { useCourtAuth } from "../layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getCourtAuthToken } from "@/lib/court-api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface FormSubmission {
  id: string;
  case_id: string;
  case_name?: string;
  parent_id: string;
  parent_name?: string;
  form_type: string;
  status: string;
  submission_source: string;
  aria_assisted: boolean;
  submitted_at?: string;
  created_at: string;
}

const FORM_LABELS: Record<string, { name: string; color: string }> = {
  "FL-300": { name: "Request for Order", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  "FL-311": { name: "Child Custody Application", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  "FL-320": { name: "Responsive Declaration", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  "FL-340": { name: "Findings and Order", color: "bg-cg-amber-subtle text-cg-amber-dark" },
  "FL-341": { name: "Custody Order Attachment", color: "bg-cg-sage-subtle text-cg-sage-dark" },
  "FL-342": { name: "Child Support Attachment", color: "bg-cg-sage-subtle text-cg-sage-dark" },
};

const STATUS_CONFIG: Record<string, { label: string; variant: "default" | "success" | "warning" | "error"; icon: typeof Clock }> = {
  submitted: { label: "Submitted", variant: "default", icon: Clock },
  under_court_review: { label: "Under Review", variant: "warning", icon: Eye },
};

export default function FormsQueuePage() {
  const router = useRouter();
  const { professional, token, isLoading } = useCourtAuth();

  const [forms, setForms] = useState<FormSubmission[]>([]);
  // Captured once so render stays pure.
  const [loadedAt] = useState(() => Date.now());
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterFormType, setFilterFormType] = useState<string>("all");

  useEffect(() => {
    if (!isLoading && !professional) {
      router.push("/court-portal/login");
    }
  }, [professional, isLoading, router]);

  const loadPendingForms = async () => {
    try {

      const authToken = token || getCourtAuthToken();
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};

      // Fetch forms with pending status across all cases
      const response = await fetch(`${API_BASE}/court/forms/pending`, { headers });

      if (response.ok) {
        const data = await response.json();
        setForms(data.forms || []);
      } else {
        // If endpoint doesn't exist, use empty array
        setForms([]);
      }
    } catch (err) {
      console.error("Failed to load pending forms:", err);
      setError("We couldn't load pending forms. Try again.");
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (professional) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader only sets state after its first await
      loadPendingForms();
    }
  }, [professional]);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);

    if (diffDays > 0) return `${diffDays}d ago`;
    if (diffHours > 0) return `${diffHours}h ago`;
    return "Just now";
  };

  // Filter forms based on search and form type
  const filteredForms = forms.filter((form) => {
    const matchesSearch =
      searchQuery === "" ||
      form.form_type.toLowerCase().includes(searchQuery.toLowerCase()) ||
      form.case_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      form.parent_name?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesType = filterFormType === "all" || form.form_type === filterFormType;

    return matchesSearch && matchesType;
  });

  // Group by urgency (older = more urgent), measured from when the page loaded.
  const urgentForms = filteredForms.filter((f) => {
    const age = loadedAt - new Date(f.submitted_at || f.created_at).getTime();
    return age > 48 * 60 * 60 * 1000; // > 48 hours
  });

  const recentForms = filteredForms.filter((f) => {
    const age = loadedAt - new Date(f.submitted_at || f.created_at).getTime();
    return age <= 48 * 60 * 60 * 1000;
  });

  if (isLoading || !professional) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-cg-slate border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <FileText className="h-6 w-6 text-cg-slate" aria-hidden="true" />
            Form Review Queue
          </h1>
          <p className="text-muted-foreground">
            {filteredForms.length} form{filteredForms.length !== 1 ? "s" : ""} pending review
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="Search forms"
                placeholder="Search by case, parent, or form type"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <div className="flex gap-2">
              <select
                aria-label="Filter by form type"
                value={filterFormType}
                onChange={(e) => setFilterFormType(e.target.value)}
                className="h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="all">All form types</option>
                <option value="FL-300">FL-300 - Request for Order</option>
                <option value="FL-311">FL-311 - Custody Application</option>
                <option value="FL-320">FL-320 - Responsive Declaration</option>
                <option value="FL-340">FL-340 - Findings and Order</option>
                <option value="FL-341">FL-341 - Custody Attachment</option>
                <option value="FL-342">FL-342 - Support Attachment</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Error Display */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="bg-cg-error-subtle border-cg-error-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-error font-medium">Urgent</p>
                <p className="text-2xl font-bold text-cg-error-dark">{urgentForms.length}</p>
                <p className="text-xs text-cg-error">Older than 48h</p>
              </div>
              <AlertCircle className="h-8 w-8 text-cg-error-light" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-cg-amber-subtle border-cg-amber-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-amber-dark font-medium">Recent</p>
                <p className="text-2xl font-bold text-cg-amber-dark">{recentForms.length}</p>
                <p className="text-xs text-cg-amber">Last 48 hours</p>
              </div>
              <Clock className="h-8 w-8 text-cg-amber" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-cg-sage-subtle border-cg-sage-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-sage-dark font-medium">Total Pending</p>
                <p className="text-2xl font-bold text-cg-sage-dark">{filteredForms.length}</p>
                <p className="text-xs text-cg-sage">Awaiting review</p>
              </div>
              <FileText className="h-8 w-8 text-cg-sage-light" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Loading State */}
      {isLoadingData && (
        <Card>
          <CardContent className="py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-10 w-10 border-2 border-cg-slate border-t-transparent mx-auto" />
              <p className="mt-4 text-muted-foreground">Loading pending forms...</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Urgent Forms */}
      {!isLoadingData && urgentForms.length > 0 && (
        <Card className="border-cg-error-subtle">
          <CardHeader className="bg-cg-error-subtle/50">
            <CardTitle className="text-cg-error-deep flex items-center gap-2">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
              Urgent - Needs Immediate Attention
            </CardTitle>
            <CardDescription className="text-cg-error">
              These forms have been waiting more than 48 hours
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-3">
              {urgentForms.map((form) => (
                <FormCard key={form.id} form={form} formatDate={formatDate} getTimeAgo={getTimeAgo} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recent Forms */}
      {!isLoadingData && recentForms.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              Recent Submissions
            </CardTitle>
            <CardDescription>
              Forms submitted in the last 48 hours
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {recentForms.map((form) => (
                <FormCard key={form.id} form={form} formatDate={formatDate} getTimeAgo={getTimeAgo} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Empty State */}
      {!isLoadingData && filteredForms.length === 0 && (
        <Card>
          <CardContent className="py-12">
            <div className="text-center">
              <CheckCircle className="h-12 w-12 mx-auto text-cg-sage mb-4" aria-hidden="true" />
              <h3 className="text-lg font-semibold text-foreground mb-2">
                All Caught Up!
              </h3>
              <p className="text-muted-foreground">
                {searchQuery || filterFormType !== "all"
                  ? "No forms match your search criteria"
                  : "No forms are currently pending review"}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FormCard({
  form,
  formatDate,
  getTimeAgo,
}: {
  form: FormSubmission;
  formatDate: (date: string) => string;
  getTimeAgo: (date: string) => string;
}) {
  const formInfo = FORM_LABELS[form.form_type];
  const statusConfig = STATUS_CONFIG[form.status] || STATUS_CONFIG.submitted;
  const StatusIcon = statusConfig.icon;

  return (
    <Link
      href={`/court-portal/cases/${form.case_id}/forms/${form.id}`}
      className="flex items-center justify-between p-4 bg-muted/50 rounded-lg hover:bg-muted transition-colors group"
    >
      <div className="flex items-center gap-4">
        <div className={`h-12 w-12 rounded-lg flex items-center justify-center ${formInfo?.color || "bg-muted"}`}>
          <FileText className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <p className="font-medium text-foreground">{form.form_type}</p>
            <Badge variant={statusConfig.variant} className="text-xs">
              <StatusIcon className="h-3 w-3 mr-1" aria-hidden="true" />
              {statusConfig.label}
            </Badge>
            {form.aria_assisted && (
              <Badge variant="secondary" className="text-xs">ARIA</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {formInfo?.name || form.form_type}
          </p>
          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
            <span className="flex items-center gap-1">
              <Scale className="h-3 w-3" aria-hidden="true" />
              {form.case_name || `Case ${form.case_id.slice(0, 8)}...`}
            </span>
            {form.parent_name && (
              <span className="flex items-center gap-1">
                <User className="h-3 w-3" aria-hidden="true" />
                {form.parent_name}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Calendar className="h-3 w-3" aria-hidden="true" />
              {getTimeAgo(form.submitted_at || form.created_at)}
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" className="opacity-0 group-hover:opacity-100 transition-opacity">
          Review
          <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
        </Button>
        <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:hidden" aria-hidden="true" />
      </div>
    </Link>
  );
}
