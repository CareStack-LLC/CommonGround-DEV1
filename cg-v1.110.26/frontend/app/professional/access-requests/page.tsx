"use client";

import { useState, useEffect } from "react";
import { useProfessionalAuth } from "../layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  UserPlus,
  Check,
  X,
  Clock,
  Users,
  FileText,
  Calendar,
  AlertCircle,
  Shield,
  Eye,
  MessageSquare,
  DollarSign,
  CalendarDays,
  Gavel,
  CheckSquare,
  Square,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const SCOPE_ICONS: Record<string, LucideIcon> = {
  messages: MessageSquare,
  schedule: CalendarDays,
  agreement: FileText,
  compliance: Shield,
  interventions: Eye,
  financials: DollarSign,
};

const SCOPE_LABELS: Record<string, string> = {
  messages: "View messages",
  schedule: "View schedule",
  agreement: "View agreement",
  compliance: "View compliance",
  interventions: "View ARIA interventions",
  financials: "View financials",
};

interface ConflictItem {
  message: string;
  [key: string]: unknown;
}

interface ConflictCheck {
  has_blocking_conflict: boolean;
  conflicts: ConflictItem[];
}

async function requestAccessRequests(token: string | null): Promise<AccessRequest[] | null> {
  const response = await fetch(`${API_BASE}/api/v1/professional/access-requests`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok ? response.json() : null;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface AccessRequest {
  id: string;
  family_file_id: string;
  professional_id: string | null;
  professional_email: string | null;
  firm_id: string | null;
  requested_by: "parent" | "professional";
  requested_by_user_id: string;
  requested_scopes: string[];
  status: "pending" | "approved" | "declined" | "expired";
  parent_a_approved: boolean;
  parent_b_approved: boolean;
  parent_a_approved_at: string | null;
  parent_b_approved_at: string | null;
  approved_at: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  expires_at: string | null;
  created_at: string;
  // Enriched fields
  family_name?: string;
  parent_a_name?: string;
  parent_b_name?: string;
  children_count?: number;
  case_type?: string;
}

export default function AccessRequestsPage() {
  const { token } = useProfessionalAuth();
  const { toast } = useToast();
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState<AccessRequest | null>(null);
  const [showDeclineDialog, setShowDeclineDialog] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [conflicts, setConflicts] = useState<Record<string, ConflictCheck>>({});

  const isBlocked = (id: string) => conflicts[id]?.has_blocking_conflict === true;

  const toggleSelect = (id: string) => {
    if (isBlocked(id)) return; // cannot select a conflicted invite
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const applyRequests = (data: AccessRequest[] | null) => {
    if (data) {
      setRequests(data);
      loadConflicts(data.filter((r) => r.status === "pending"));
    }
  };

  const fetchRequests = async () => {
    setIsLoading(true);
    try {
      applyRequests(await requestAccessRequests(token));
    } catch (err) {
      console.error("Error fetching access requests:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // Check each pending invite for conflicts of interest so we can warn (and
  // block) before the professional accepts.
  const loadConflicts = async (pending: AccessRequest[]) => {
    const entries = await Promise.all(
      pending.map(async (r) => {
        try {
          const res = await fetch(
            `${API_BASE}/api/v1/professional/access-requests/${r.id}/conflicts`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (res.ok) return [r.id, await res.json()] as const;
        } catch {
          /* ignore — absence of data just means no warning shown */
        }
        return [r.id, null] as const;
      })
    );
    setConflicts(
      Object.fromEntries(entries.filter(([, v]) => v)) as Record<string, ConflictCheck>
    );
  };

  useEffect(() => {
    if (!token) return;
    let alive = true;
    requestAccessRequests(token)
      .then((data) => {
        if (alive) applyRequests(data);
      })
      .catch((err) => console.error("Error fetching access requests:", err))
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
    // applyRequests is recreated each render; the list only needs reloading when the token changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleAccept = async (requestId: string) => {
    setIsProcessing(true);
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/access-requests/${requestId}/accept`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (response.ok) {
        toast({
          title: "Invitation accepted",
          description: "You now have access to this case.",
        });
        fetchRequests();
      } else {
        const error = await response.json();
        throw new Error(error.detail || "");
      }
    } catch (err: unknown) {
      toast({
        title: "We couldn't accept this invitation",
        description: errorMessage(err, "Check your connection and try again."),
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleBulkAccept = async (ids: string[]) => {
    if (ids.length === 0) return;
    setIsProcessing(true);
    let accepted = 0;
    const failures: string[] = [];
    // Accept sequentially so per-case checks (tier case-limit, consent) run
    // independently and one failure never blocks the rest.
    for (const id of ids) {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/professional/access-requests/${id}/accept`,
          { method: "POST", headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          accepted++;
        } else {
          const e = await res.json().catch(() => ({}));
          const msg =
            typeof e.detail === "string"
              ? e.detail
              : e.detail?.message || "The invitation could not be accepted.";
          failures.push(msg);
        }
      } catch {
        failures.push("We couldn't reach the server. Check your connection and try again.");
      }
    }
    setSelectedIds(new Set());
    await fetchRequests();
    setIsProcessing(false);

    if (failures.length === 0) {
      toast({
        title: `Accepted ${accepted} invitation${accepted !== 1 ? "s" : ""}`,
        description: "You now have access to these cases.",
      });
    } else {
      // Surface distinct reasons (e.g. case-limit) rather than a silent partial.
      const uniqueReasons = Array.from(new Set(failures)).slice(0, 2).join("; ");
      toast({
        title: `${accepted} accepted, ${failures.length} not accepted`,
        description: uniqueReasons,
        variant: accepted > 0 ? "default" : "destructive",
      });
    }
  };

  const handleDecline = async () => {
    if (!selectedRequest) return;
    setIsProcessing(true);
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/access-requests/${selectedRequest.id}/decline`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reason: declineReason }),
        }
      );
      if (response.ok) {
        toast({
          title: "Invitation declined",
          description: "The parents were notified.",
        });
        setShowDeclineDialog(false);
        setSelectedRequest(null);
        setDeclineReason("");
        fetchRequests();
      } else {
        const error = await response.json();
        throw new Error(error.detail || "");
      }
    } catch (err: unknown) {
      toast({
        title: "We couldn't decline this invitation",
        description: errorMessage(err, "Check your connection and try again."),
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === "pending");
  const processedRequests = requests.filter((r) => r.status !== "pending");

  const formatFullDate = (dateStr: string | null) => {
    if (!dateStr) return "—";
    try {
      return format(new Date(dateStr), "MMMM d, yyyy");
    } catch {
      return "—";
    }
  };

  const isExpiringSoon = (expiresAt: string | null) => {
    if (!expiresAt) return false;
    const expires = new Date(expiresAt);
    const now = new Date();
    const hoursRemaining = (expires.getTime() - now.getTime()) / (1000 * 60 * 60);
    return hoursRemaining > 0 && hoursRemaining < 24;
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4" role="status" aria-busy="true">
        <span className="sr-only">Loading access requests…</span>
        <div className="h-8 w-48 bg-muted animate-pulse rounded" />
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <div className="h-20 bg-muted animate-pulse rounded" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">

      {/* Header */}
      <div className="rounded-2xl bg-card px-8 py-8 border border-border mb-6">
        <div className="flex items-start gap-5">
          <UserPlus className="h-8 w-8 text-cg-sage shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <div>
            <h1 className="font-serif text-3xl lg:text-4xl text-foreground leading-tight tracking-tight">
              Access requests
            </h1>
            <p className="font-sans text-base text-muted-foreground mt-2">
              Review and respond to case access invitations from parents.
            </p>
          </div>
        </div>
      </div>

      {/* Pending Requests */}
      <div className="mb-8">
        <h2 className="font-serif text-xl flex items-center gap-2 mb-4 text-foreground">
          <Clock className="h-5 w-5 text-foreground" aria-hidden="true" />
          Pending invitations
          {pendingRequests.length > 0 && (
            <Badge className="bg-background text-foreground border border-border font-sans font-semibold">{pendingRequests.length}</Badge>
          )}
        </h2>

        {/* Bulk actions — accept several clients at once */}
        {pendingRequests.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Button
              variant="outline"
              size="sm"
              disabled={isProcessing}
              onClick={() => {
                const selectable = pendingRequests
                  .filter((r) => !isBlocked(r.id))
                  .map((r) => r.id);
                setSelectedIds(
                  selectedIds.size === selectable.length
                    ? new Set()
                    : new Set(selectable)
                );
              }}
            >
              {selectedIds.size > 0 ? "Clear selection" : "Select all invitations"}
            </Button>
            <Button
              size="sm"
              disabled={isProcessing || selectedIds.size === 0}
              onClick={() => handleBulkAccept(Array.from(selectedIds))}
            >
              <Check className="h-4 w-4 mr-2" aria-hidden="true" />
              {isProcessing
                ? "Accepting…"
                : `Accept selected${selectedIds.size ? ` (${selectedIds.size})` : ""}`}
            </Button>
          </div>
        )}

        {pendingRequests.length === 0 ? (
          <Card className="border border-border bg-card">
            <CardContent className="p-8 text-center">
              <Check className="h-12 w-12 mx-auto text-cg-sage-deep mb-4" aria-hidden="true" />
              <h3 className="font-serif text-lg mb-2 text-foreground">No pending invitations</h3>
              <p className="font-sans text-muted-foreground">
                When a parent invites you to a case, the invitation will appear here for you to accept or decline.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {pendingRequests.map((request) => (
              <Card
                key={request.id}
                className={`border border-l-4 bg-card ${
                  isExpiringSoon(request.expires_at)
                    ? "border-l-cg-amber border-border"
                    : "border-l-cg-slate border-border"
                }`}
              >
                <CardContent className="p-6">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => toggleSelect(request.id)}
                          disabled={isBlocked(request.id)}
                          className="shrink-0 inline-flex items-center justify-center h-11 w-11 -ml-3 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          aria-pressed={selectedIds.has(request.id)}
                          aria-label={`Select invitation for ${request.family_name || "this family case"}`}
                        >
                          {selectedIds.has(request.id) ? (
                            <CheckSquare className="h-5 w-5 text-foreground" strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <Square className="h-5 w-5 text-muted-foreground hover:text-foreground" strokeWidth={2} aria-hidden="true" />
                          )}
                        </button>
                        <h3 className="font-serif text-lg text-foreground">
                          {request.family_name || "Family case"}
                        </h3>
                        {isExpiringSoon(request.expires_at) && (
                          <Badge className="bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber-deep/30 font-sans">
                            <AlertCircle className="h-3 w-3 mr-1" aria-hidden="true" />
                            Expires within 24 hours
                          </Badge>
                        )}
                      </div>

                      {/* Conflict of interest — block accept, or warn (firm imputed) */}
                      {(conflicts[request.id]?.conflicts?.length ?? 0) > 0 && (
                        <div
                          role="alert"
                          className={`mb-4 rounded-md border p-3 text-sm ${
                            isBlocked(request.id)
                              ? "border-cg-error/40 bg-cg-error-subtle text-cg-error-deep"
                              : "border-cg-amber-tint bg-cg-amber-subtle text-cg-amber-deep"
                          }`}
                        >
                          <div className="flex items-center gap-2 font-semibold mb-1">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {isBlocked(request.id)
                              ? "Conflict of interest. This invitation can't be accepted."
                              : "Possible conflict of interest. Review before accepting."}
                          </div>
                          <ul className="list-disc pl-5 space-y-0.5">
                            {conflicts[request.id].conflicts.map((c, i) => (
                              <li key={i}>{c.message}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4 mb-4">
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Users className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {request.parent_a_name} and {request.parent_b_name}
                          </span>
                        </div>
                        {!!request.children_count && request.children_count > 0 && (
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Users className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {request.children_count} child{request.children_count !== 1 ? "ren" : ""}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Calendar className="h-4 w-4" aria-hidden="true" />
                          <span>Invited {formatFullDate(request.created_at)}</span>
                        </div>
                        {request.case_type && (
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Gavel className="h-4 w-4" aria-hidden="true" />
                            <span>{request.case_type}</span>
                          </div>
                        )}
                      </div>

                      {/* Requested Scopes */}
                      <div className="mb-4">
                        <p className="text-sm font-medium text-foreground mb-2">Access requested</p>
                        <div className="flex flex-wrap gap-2">
                          {request.requested_scopes.map((scope) => {
                            const Icon = SCOPE_ICONS[scope] || Shield;
                            return (
                              <Badge key={scope} variant="outline" className="flex items-center gap-1">
                                <Icon className="h-3 w-3" aria-hidden="true" />
                                {SCOPE_LABELS[scope] || scope}
                              </Badge>
                            );
                          })}
                        </div>
                      </div>

                      {/* Parent Approval Status */}
                      <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-1">
                          {request.parent_a_approved ? (
                            <Check className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                          ) : (
                            <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className={request.parent_a_approved ? "text-cg-sage-dark" : "text-muted-foreground"}>
                            Parent A {request.parent_a_approved ? "approved" : "has not approved yet"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {request.parent_b_approved ? (
                            <Check className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                          ) : (
                            <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className={request.parent_b_approved ? "text-cg-sage-dark" : "text-muted-foreground"}>
                            Parent B {request.parent_b_approved ? "approved" : "has not approved yet"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col gap-2 ml-4">
                      <Button
                        onClick={() => handleAccept(request.id)}
                        disabled={isProcessing || isBlocked(request.id)}
                        title={isBlocked(request.id) ? "Blocked by a conflict of interest" : undefined}
                      >
                        <Check className="h-4 w-4 mr-2" aria-hidden="true" />
                        Accept invitation
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSelectedRequest(request);
                          setShowDeclineDialog(true);
                        }}
                        disabled={isProcessing}
                      >
                        <X className="h-4 w-4 mr-2" aria-hidden="true" />
                        Decline invitation
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Processed Requests */}
      {processedRequests.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
            <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            History
          </h2>
          <div className="space-y-3">
            {processedRequests.slice(0, 10).map((request) => (
              <Card key={request.id} className="bg-background">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{request.family_name || "Family case"}</p>
                      <p className="text-sm text-muted-foreground">
                        {request.status === "approved"
                          ? `Accepted ${formatFullDate(request.approved_at)}`
                          : request.status === "declined"
                          ? `Declined ${formatFullDate(request.declined_at)}`
                          : request.expires_at
                          ? `Expired ${formatFullDate(request.expires_at)}`
                          : "Expired"}
                      </p>
                    </div>
                    <Badge
                      className={
                        request.status === "approved"
                          ? "bg-cg-sage-subtle text-cg-sage-dark"
                          : "bg-muted text-foreground"
                      }
                    >
                      {request.status === "approved"
                        ? "Accepted"
                        : request.status === "declined"
                        ? "Declined"
                        : "Expired"}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Decline Dialog */}
      <Dialog open={showDeclineDialog} onOpenChange={setShowDeclineDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline invitation</DialogTitle>
            <DialogDescription>
              You can add a reason for declining this case access request. The parents will see it.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="decline-reason">Reason (optional)</Label>
            <Textarea
              id="decline-reason"
              placeholder="For example: conflict of interest, or not accepting new cases"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              className="mt-2"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeclineDialog(false)}>
              Keep invitation
            </Button>
            <Button
              variant="destructive"
              onClick={handleDecline}
              disabled={isProcessing}
            >
              {isProcessing ? "Declining…" : "Decline invitation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
