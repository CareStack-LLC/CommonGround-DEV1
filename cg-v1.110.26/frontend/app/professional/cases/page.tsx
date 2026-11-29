"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  FolderOpen,
  Search,
  Filter,
  Calendar,
  Users,
  Bot,
  MessageSquare,
  ChevronRight,
  Building2,
  CheckSquare,
  Square,
  Tag,
  ArrowUpDown,
  ChevronLeft,
  Check,
  ArrowDown,
  ArrowUp,
  Zap,
  Archive,
  Briefcase,
  Scale,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProfessionalAuth } from "../layout";
import { SavedViews } from "@/components/professional/cases/SavedViews";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const PAGE_SIZE = 25;

interface CaseAssignment {
  id: string;
  professional_id: string;
  firm_id?: string;
  family_file_id: string;
  assignment_role: string;
  representing: string;
  access_scopes: string[];
  can_control_aria: boolean;
  can_message_client: boolean;
  status: string;
  assigned_at: string;
  family_file_number?: string;
  family_file_title?: string;
  firm_name?: string;
  urgency?: "urgent" | "high" | "medium" | "low";
  aria_risk?: "high" | "medium" | "low";
  next_court_date?: string;
  compliance_score?: number;
}

const URGENCY_COLORS: Record<string, string> = {
  urgent: "text-red-900 bg-red-50 border-2 border-red-900/30",
  high: "text-cg-amber-deep bg-cg-amber-subtle border-2 border-cg-amber-deep/30",
  medium: "text-blue-900 bg-blue-50 border-2 border-blue-900/30",
  low: "text-slate-600 bg-slate-50 border-2 border-slate-300",
};

// Bulk case operations (select + assign/tag/export/archive) are not wired to a
// backend yet — gate the selection UI off so the page has no dead controls.
const ENABLE_BULK = false;

export default function CasesListPage() {
  const { token, activeFirm } = useProfessionalAuth();
  const { toast } = useToast();
  const [cases, setCases] = useState<CaseAssignment[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [roleFilter, setRoleFilter] = useState("all");
  const [urgencyFilter, setUrgencyFilter] = useState("all");
  const [activeViewId, setActiveViewId] = useState<string | null>("sys_my_cases");
  const [sortBy, setSortBy] = useState<"assigned_at" | "next_court_date" | "compliance_score">("assigned_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);

  // Loading is derived: the list is loading until the request for the current
  // token/firm/status has finished (avoids setState synchronously in an effect).
  const queryKey = `${token ?? ""}|${activeFirm?.id ?? ""}|${statusFilter}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== queryKey;

  const fetchCases = useCallback(() => {
    if (!token) return Promise.resolve();
    const key = `${token}|${activeFirm?.id ?? ""}|${statusFilter}`;
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.append("status", statusFilter);
    if (activeFirm) params.append("firm_id", activeFirm.id);
    if (statusFilter === "all") params.append("include_inactive", "true");

    return fetch(`${API_BASE}/api/v1/professional/cases?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        if (response.ok) setCases(await response.json());
      })
      .catch((error) => {
        console.error("[Cases] Error fetching cases:", error);
      })
      .then(() => {
        // A new firm, status or session starts from a clean selection on page 1.
        setSelectedIds(new Set());
        setPage(1);
        setLoadedKey(key);
      });
  }, [token, activeFirm, statusFilter]);

  useEffect(() => {
    fetchCases();
  }, [fetchCases]);

  const applyView = (filters: Record<string, string>, viewId: string) => {
    setActiveViewId(viewId);
    if (filters.status) setStatusFilter(filters.status);
    else setStatusFilter("all");
    if (filters.urgency) setUrgencyFilter(filters.urgency);
    else setUrgencyFilter("all");
    setPage(1);
  };

  const currentFilters: Record<string, string> = {
    ...(statusFilter !== "all" ? { status: statusFilter } : {}),
    ...(urgencyFilter !== "all" ? { urgency: urgencyFilter } : {}),
    ...(roleFilter !== "all" ? { role: roleFilter } : {}),
  };

  const filteredCases = useMemo(() => {
    let result = cases.filter((c) => {
      const matchesSearch =
        !searchQuery ||
        c.family_file_title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.family_file_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.firm_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.assignment_role.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRole = roleFilter === "all" || c.assignment_role === roleFilter;
      const matchesUrgency = urgencyFilter === "all" || c.urgency === urgencyFilter;
      return matchesSearch && matchesRole && matchesUrgency;
    });

    result = [...result].sort((a, b) => {
      let aVal: string | number, bVal: string | number;
      if (sortBy === "assigned_at") { aVal = a.assigned_at; bVal = b.assigned_at; }
      else if (sortBy === "compliance_score") { aVal = a.compliance_score ?? 0; bVal = b.compliance_score ?? 0; }
      else { aVal = a.next_court_date ?? ""; bVal = b.next_court_date ?? ""; }
      if (aVal < bVal) return sortDir === "asc" ? -1 : 1;
      if (aVal > bVal) return sortDir === "asc" ? 1 : -1;
      return 0;
    });

    return result;
  }, [cases, searchQuery, roleFilter, urgencyFilter, sortBy, sortDir]);

  const totalPages = Math.ceil(filteredCases.length / PAGE_SIZE);
  const pagedCases = filteredCases.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const allSelected = pagedCases.length > 0 && pagedCases.every((c) => selectedIds.has(c.id));
  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds((prev) => { const s = new Set(prev); pagedCases.forEach((c) => s.delete(c.id)); return s; });
    } else {
      setSelectedIds((prev) => { const s = new Set(prev); pagedCases.forEach((c) => s.add(c.id)); return s; });
    }
  };

  const bulkAction = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    if (selectedIds.size === 0 || !token) return;
    try {
      const res = await fetch("/api/professional/cases/bulk-action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, caseIds: Array.from(selectedIds), payload }),
      });
      const data = await res.json();
      if (res.ok) {
        const updated = data.succeeded || selectedIds.size;
        toast({ title: data.message || "Changes applied.", description: `${updated} case file${updated === 1 ? "" : "s"} updated.` });
        setSelectedIds(new Set());
        fetchCases();
      } else {
        toast({ title: "We couldn't update these case files.", description: data.error || "Try again in a moment.", variant: "destructive" });
      }
    } catch {
      toast({ title: "We couldn't reach the server.", description: "Check your connection and try again.", variant: "destructive" });
    }
  }, [selectedIds, token, toast, fetchCases]);

  const roleLabels: Record<string, string> = {
    lead_attorney: "Lead attorney", associate: "Associate",
    paralegal: "Paralegal", mediator: "Mediator",
    parenting_coordinator: "Parenting coordinator", intake_coordinator: "Intake coordinator",
  };

  const representingLabels: Record<string, string> = {
    parent_a: "Petitioner", parent_b: "Respondent", both: "Both parties", court: "Court",
  };

  const statusLabels: Record<string, string> = {
    active: "Active", on_hold: "On hold", completed: "Completed", withdrawn: "Withdrawn",
  };

  const statusColors: Record<string, string> = {
    active: "bg-background text-foreground border border-cg-sage/20",
    on_hold: "bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber-tint",
    completed: "bg-blue-50 text-blue-700 border border-blue-200",
    withdrawn: "bg-slate-50 text-slate-500 border border-slate-200",
  };

  return (
    <div className="min-h-screen font-sans">
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Case files
              </h1>
              <p className="text-sm text-muted-foreground mt-1" aria-live="polite">
                {isLoading ? "Loading your case files…" : `${filteredCases.length} case file${filteredCases.length !== 1 ? "s" : ""} match the current view`}
              </p>
            </div>
            <div className="flex gap-2">
              {/* Professionals don't create family cases — they request access
                  to a family's case (with dual-parent consent). */}
              <Link href="/professional/access-requests" className={buttonVariants({ className: "font-semibold px-5" })}>
                <FolderOpen className="h-4 w-4 mr-2" aria-hidden="true" />
                Request case access
              </Link>
            </div>
          </div>

          {/* Saved Views */}
          {token && (
            <SavedViews
              token={token}
              activeFilters={currentFilters}
              onApplyView={applyView}
              activeViewId={activeViewId}
            />
          )}

          {/* Filter Bar */}
          <Card className="border border-slate-200 bg-white shadow-sm rounded-2xl">
            <CardContent className="py-4 flex items-center">
              <div className="flex flex-col sm:flex-row sm:items-end gap-3 w-full">
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="case-search" className="text-sm">Search case files</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                    <Input
                      id="case-search"
                      type="search"
                      placeholder="File number, name or firm"
                      value={searchQuery}
                      onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
                      className="pl-10 border-slate-200 focus:border-cg-sage focus:ring-cg-sage"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="case-status-filter" className="text-sm">Status</Label>
                  <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
                    <SelectTrigger id="case-status-filter" className="w-full sm:w-40 border-slate-200 font-medium">
                      <Filter className="h-4 w-4 mr-2 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="on_hold">On hold</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                      <SelectItem value="withdrawn">Withdrawn</SelectItem>
                      <SelectItem value="all">All statuses</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="case-urgency-filter" className="text-sm">Urgency</Label>
                  <Select value={urgencyFilter} onValueChange={(v) => { setUrgencyFilter(v); setPage(1); }}>
                    <SelectTrigger id="case-urgency-filter" className="w-full sm:w-40 border-slate-200 font-medium">
                      <Zap className="h-4 w-4 mr-2 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                      <SelectValue placeholder="Urgency" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All urgency levels</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="case-role-filter" className="text-sm">My role</Label>
                  <Select value={roleFilter} onValueChange={(v) => { setRoleFilter(v); setPage(1); }}>
                    <SelectTrigger id="case-role-filter" className="w-full sm:w-48 border-slate-200 font-medium">
                      <Users className="h-4 w-4 mr-2 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                      <SelectValue placeholder="My role" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All roles</SelectItem>
                      <SelectItem value="lead_attorney">Lead attorney</SelectItem>
                      <SelectItem value="associate">Associate</SelectItem>
                      <SelectItem value="paralegal">Paralegal</SelectItem>
                      <SelectItem value="mediator">Mediator</SelectItem>
                      <SelectItem value="parenting_coordinator">Parenting coordinator</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="gap-2 border-slate-200 font-medium h-11">
                      <ArrowUpDown className="h-4 w-4 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                      Sort case files
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="font-sans">
                    <DropdownMenuItem onClick={() => setSortBy("assigned_at")}>
                      Date assigned {sortBy === "assigned_at" && <Check className="ml-auto h-4 w-4" aria-label="selected" />}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSortBy("next_court_date")}>
                      Next court date {sortBy === "next_court_date" && <Check className="ml-auto h-4 w-4" aria-label="selected" />}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSortBy("compliance_score")}>
                      Compliance score {sortBy === "compliance_score" && <Check className="ml-auto h-4 w-4" aria-label="selected" />}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setSortDir(sortDir === "asc" ? "desc" : "asc")}>
                      {sortDir === "asc" ? (
                        <><ArrowDown className="h-4 w-4" aria-hidden="true" /> Sort descending</>
                      ) : (
                        <><ArrowUp className="h-4 w-4" aria-hidden="true" /> Sort ascending</>
                      )}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardContent>
          </Card>

          {/* Bulk Actions Bar */}
          {ENABLE_BULK && selectedIds.size > 0 && (
            <div className="flex items-center gap-3 px-5 py-4 bg-cg-sage-subtle border-2 border-foreground/30 rounded-sm">
              <span className="font-sans text-sm font-bold text-foreground">
                {selectedIds.size} case file{selectedIds.size !== 1 ? "s" : ""} selected
              </span>
              <div className="h-5 w-px bg-foreground/20" aria-hidden="true" />
              <Button size="sm" variant="outline" className="gap-1.5 font-sans font-medium border-2" onClick={() => bulkAction("assign")}>
                <Users className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Assign case files
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5 font-sans font-medium border-2" onClick={() => bulkAction("tag")}>
                <Tag className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Tag case files
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5 font-sans font-medium border-2" onClick={() => bulkAction("export")}>
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Export case files
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5 font-sans font-medium border-2 text-slate-600" onClick={() => bulkAction("archive")}>
                <Archive className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Archive case files
              </Button>
              <Button size="sm" variant="ghost" className="ml-auto font-sans text-muted-foreground hover:text-foreground" onClick={() => setSelectedIds(new Set())}>
                Clear selection
              </Button>
            </div>
          )}

          {/* Table Header */}
          {!isLoading && pagedCases.length > 0 && (
            <div className="flex items-center gap-4 px-3 py-2 text-xs font-sans font-bold text-muted-foreground uppercase tracking-[0.15em]">
              {ENABLE_BULK && (
                <button
                  type="button"
                  onClick={toggleAll}
                  className="shrink-0 min-h-11 min-w-11 flex items-center justify-center"
                  aria-pressed={allSelected}
                  aria-label={allSelected ? "Deselect all case files on this page" : "Select all case files on this page"}
                >
                  {allSelected
                    ? <CheckSquare className="h-4.5 w-4.5 text-foreground" strokeWidth={2} aria-hidden="true" />
                    : <Square className="h-4.5 w-4.5 text-muted-foreground" strokeWidth={2} aria-hidden="true" />}
                </button>
              )}
              <span className="flex-1">Case File</span>
              <span className="hidden md:block w-32 text-center">Role</span>
              <span className="hidden lg:block w-28 text-center">Urgency</span>
              <span className="hidden sm:block w-28 text-center">Status</span>
              <span className="w-4" />
            </div>
          )}

          {/* Cases List */}
          {isLoading ? (
            <div className="space-y-3" role="status" aria-label="Loading your case files">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-24 bg-slate-100 rounded-sm animate-pulse border-2 border-slate-200" />
              ))}
            </div>
          ) : pagedCases.length > 0 ? (
            <div className="space-y-3">
              {pagedCases.map((caseItem) => (
                <CaseRow
                  key={caseItem.id}
                  caseItem={caseItem}
                  selected={selectedIds.has(caseItem.id)}
                  onToggleSelect={() => {
                    setSelectedIds((prev) => {
                      const s = new Set(prev);
                      if (s.has(caseItem.id)) s.delete(caseItem.id);
                      else s.add(caseItem.id);
                      return s;
                    });
                  }}
                  roleLabels={roleLabels}
                  representingLabels={representingLabels}
                  statusColors={statusColors}
                  statusLabels={statusLabels}
                />
              ))}
            </div>
          ) : (
            <Card className="border border-dashed border-slate-200 bg-white rounded-2xl">
              <CardContent className="py-24 flex flex-col items-center justify-center text-center">
                <Briefcase className="h-10 w-10 text-cg-sage mb-5" strokeWidth={1.5} aria-hidden="true" />
                {searchQuery || urgencyFilter !== "all" || roleFilter !== "all" ? (
                  <>
                    <h3 className="text-lg font-semibold text-slate-900 mb-1.5">No case files match these filters</h3>
                    <p className="text-sm text-muted-foreground max-w-sm mb-5">
                      Case files that match your search and filters appear here.
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => { setSearchQuery(""); setUrgencyFilter("all"); setRoleFilter("all"); setPage(1); }}
                    >
                      Clear search and filters
                    </Button>
                  </>
                ) : (
                  <>
                    <h3 className="text-lg font-semibold text-slate-900 mb-1.5">No case files yet</h3>
                    <p className="text-sm text-muted-foreground max-w-sm mb-5">
                      When a family grants you access to their case, the case file appears here.
                    </p>
                    <Link href="/professional/access-requests" className={buttonVariants()}>
                      Request case access
                    </Link>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 pt-4">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="gap-2 font-sans font-medium border-2 border-slate-300"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Previous page
              </Button>
              <span className="font-sans text-sm text-slate-700 font-semibold px-4 py-2 bg-white border-2 border-slate-300 rounded-sm">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page === totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="gap-2 font-sans font-medium border-2 border-slate-300"
              >
                Next page
                <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Case Row - Editorial Legal Style
function CaseRow({
  caseItem,
  selected,
  onToggleSelect,
  roleLabels,
  representingLabels,
  statusColors,
  statusLabels,
}: {
  caseItem: CaseAssignment;
  selected: boolean;
  onToggleSelect: () => void;
  roleLabels: Record<string, string>;
  representingLabels: Record<string, string>;
  statusColors: Record<string, string>;
  statusLabels: Record<string, string>;
}) {
  const caseName =
    caseItem.family_file_title || caseItem.family_file_number || `File ${caseItem.family_file_id.slice(0, 8).toUpperCase()}`;
  const statusAccent: Record<string, string> = {
    active: "border-l-cg-sage-dark",
    on_hold: "border-l-cg-amber-deep",
    completed: "border-l-blue-700",
    withdrawn: "border-l-slate-400",
  };

  return (
    <div
      className={`group flex items-center gap-4 p-5 bg-white rounded-sm border-2 border-slate-300 border-l-4 transition-colors hover:border-cg-sage ${statusAccent[caseItem.status] || "border-l-slate-300"
        } ${selected ? "ring-2 ring-foreground/30 border-foreground/40" : ""}`}
    >
      {ENABLE_BULK && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); e.preventDefault(); onToggleSelect(); }}
          className="shrink-0 transition-colors min-h-11 min-w-11 flex items-center justify-center"
          aria-pressed={selected}
          aria-label={`Select case file ${caseName}`}
        >
          {selected
            ? <CheckSquare className="h-5 w-5 text-foreground" strokeWidth={2} aria-hidden="true" />
            : <Square className="h-5 w-5 text-muted-foreground hover:text-foreground" strokeWidth={2} aria-hidden="true" />}
        </button>
      )}

      <Link href={`/professional/cases/${caseItem.family_file_id}`} className="flex-1 min-w-0 flex items-center gap-4">
        <Scale className="h-6 w-6 text-foreground shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="font-serif font-bold text-slate-900 text-lg truncate leading-tight">
            {caseName}
          </p>
          <div className="flex items-center gap-2.5 mt-1 font-sans text-xs text-slate-600">
            {caseItem.family_file_title && caseItem.family_file_number && (
              <>
                <span className="font-mono text-slate-600">{caseItem.family_file_number}</span>
                <span className="text-slate-300" aria-hidden="true">•</span>
              </>
            )}
            <span className="font-medium">{representingLabels[caseItem.representing] || caseItem.representing}</span>
            {caseItem.firm_name && (
              <>
                <span className="text-slate-300" aria-hidden="true">•</span>
                <span className="flex items-center gap-1">
                  <Building2 className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                  {caseItem.firm_name}
                </span>
              </>
            )}
          </div>
        </div>
      </Link>

      <div className="hidden md:block w-32 text-center">
        <span className="font-sans text-xs text-slate-700 font-semibold">
          {roleLabels[caseItem.assignment_role] || caseItem.assignment_role}
        </span>
      </div>

      <div className="hidden lg:flex w-28 justify-center">
        {caseItem.urgency ? (
          <Badge variant="outline" className={`font-sans text-xs font-bold ${URGENCY_COLORS[caseItem.urgency]}`}>
            <span className="capitalize">{caseItem.urgency}</span>
          </Badge>
        ) : (
          <span className="font-sans text-xs text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">No urgency set</span>
          </span>
        )}
      </div>

      <div className="hidden sm:block w-28 text-center">
        <Badge className={`font-sans text-xs font-bold ${statusColors[caseItem.status] || statusColors.active}`}>
          {statusLabels[caseItem.status] || caseItem.status}
        </Badge>
      </div>

      <div className="hidden md:flex items-center gap-2 shrink-0">
        {caseItem.can_control_aria && (
          <span className="text-cg-sage" title="ARIA controls" role="img" aria-label="ARIA controls">
            <Bot className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </span>
        )}
        {caseItem.can_message_client && (
          <span className="text-cg-slate" title="Client messaging" role="img" aria-label="Client messaging">
            <MessageSquare className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </span>
        )}
        {caseItem.access_scopes?.includes("schedule") && (
          <span className="text-cg-amber" title="Schedule access" role="img" aria-label="Schedule access">
            <Calendar className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </span>
        )}
      </div>

      <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" strokeWidth={2} aria-hidden="true" />
    </div>
  );
}
