"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    Plus,
    Loader2,
    RefreshCw,
    TrendingUp,
    Bell,
    Scale,
    FileText,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useProfessionalAuth } from "../layout";
import { CustodyIntakeTable, IntakeSession } from "@/components/professional/intake/custody-intake-table";
import { InvitationSummaryAlert } from "@/components/professional/invitation-summary-alert";
import { AssignProfessionalDialog } from "@/components/professional/assign-professional-dialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface IntakeStats {
    total: number;
    pending: number;
    active: number;
    completed: number;
    cancelled: number;
    reviewed?: number;
    completion_rate: number;
}

interface FirmInvitation {
    id: string;
    status: string;
}

type IntakeSessionResponse = IntakeSession & { access_link_expires_at?: string | null };

/** Returns the firm's invitations, or null when the request failed. */
async function requestFirmInvitations(token: string, firmId: string): Promise<FirmInvitation[] | null> {
    try {
        const res = await fetch(
            `${API_BASE}/api/v1/professional/firms/${firmId}/invitations`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return null;
        const data = await res.json();
        return data.items || [];
    } catch (err) {
        console.error("Error fetching invitations:", err);
        return null;
    }
}

export default function IntakePage() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { token, isLoading: authLoading, activeFirm } = useProfessionalAuth();

    const [links, setLinks] = useState<IntakeSession[]>([]);
    const [stats, setStats] = useState<IntakeStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState("all");

    const [invitations, setInvitations] = useState<FirmInvitation[]>([]);
    const initialTab = searchParams.get("tab") || "aria";
    // Starts true when the page opens on the invitations tab, because the
    // effect below fetches them straight away.
    const [invitationsLoading, setInvitationsLoading] = useState(initialTab === "invitations");
    const [selectedInvitation, setSelectedInvitation] = useState<FirmInvitation | null>(null);
    const [showAssignDialog, setShowAssignDialog] = useState(false);

    const [activeTab, setActiveTab] = useState(initialTab);

    const fetchLinks = useCallback(async () => {
        if (!token) return;
        try {
            const params = new URLSearchParams();
            if (statusFilter !== "all") params.set("status", statusFilter);
            params.set("limit", "100");

            const res = await fetch(
                `${API_BASE}/api/v1/professional/intake/sessions?${params.toString()}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.ok) {
                const data = await res.json();
                const items = Array.isArray(data) ? data : data.items || [];
                // Map backend field names to what the table expects if necessary
                const mappedItems = items.map((item: IntakeSessionResponse) => ({
                    ...item,
                    expires_at: item.access_link_expires_at ?? null,
                }));
                setLinks(mappedItems);
            }
        } catch (err) {
            console.error("Error fetching links:", err);
        }
    }, [token, statusFilter]);

    const fetchStats = useCallback(async () => {
        if (!token) return;
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/intake/stats`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
                const data = await res.json();
                setStats(data);
            }
        } catch (err) {
            console.error("Error fetching stats:", err);
        }
    }, [token]);

    // State is only set in the promise callback, so this can run from an
    // effect. Loading is switched on by the callers (tab change, refresh).
    const fetchInvitations = useCallback(() => {
        if (!token || !activeFirm) return;
        requestFirmInvitations(token, activeFirm.id).then((items) => {
            if (items) setInvitations(items);
            setInvitationsLoading(false);
        });
    }, [token, activeFirm]);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            await Promise.all([fetchLinks(), fetchStats()]);
            setLoading(false);
        };
        load();
    }, [fetchLinks, fetchStats]);

    useEffect(() => {
        if (activeTab === "invitations") {
            fetchInvitations();
        }
    }, [activeTab, fetchInvitations]);

    const refreshInvitations = () => {
        setInvitationsLoading(true);
        fetchInvitations();
    };

    const handleTabChange = (value: string) => {
        if (value === "invitations" && value !== activeTab && token && activeFirm) {
            setInvitationsLoading(true);
        }
        setActiveTab(value);
    };

    const handleAcceptInvitation = (invitation: FirmInvitation) => {
        setSelectedInvitation(invitation);
        setShowAssignDialog(true);
    };

    const handleAssignProfessional = async (professionalId: string) => {
        if (!token || !selectedInvitation || !activeFirm) return;

        try {
            const response = await fetch(
                `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/invitations/${selectedInvitation.id}/accept`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ assigned_professional_id: professionalId }),
                }
            );

            if (response.ok) {
                setShowAssignDialog(false);
                setSelectedInvitation(null);
                refreshInvitations();
            }
        } catch (error) {
            console.error("Error accepting invitation:", error);
        }
    };

    const handleDeclineInvitation = async (invitationId: string) => {
        if (!token || !activeFirm) return;

        try {
            const response = await fetch(
                `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/invitations/${invitationId}/decline`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                    },
                }
            );

            if (response.ok) {
                refreshInvitations();
            }
        } catch (error) {
            console.error("Error declining invitation:", error);
        }
    };

    const completionRate = stats
        ? stats.total > 0
            ? Math.round(((stats.completed + (stats.reviewed ?? 0)) / stats.total) * 100)
            : 0
        : 0;

    const pendingInvitations = invitations.filter(inv => inv.status === "pending");
    // Without a token or firm there is nothing to fetch, so never show a spinner.
    const showInvitationsLoading = invitationsLoading && !!token && !!activeFirm;

    if (authLoading) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 min-h-[60vh]" role="status">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Loading the intake center…</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">

            {/* Header */}
            <div className="pb-2">
                <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">
                    Intake center
                </h1>
                <p className="text-sm text-muted-foreground mt-1">
                    Review case invitations and send ARIA intakes to new clients.
                </p>
            </div>

            <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
                <TabsList className="grid w-full grid-cols-2 max-w-md bg-muted rounded-xl p-1">
                    <TabsTrigger
                        value="invitations"
                        className="relative text-sm font-semibold data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-foreground rounded-lg"
                    >
                        <Scale className="h-4 w-4 mr-2" />
                        Invitations
                        {pendingInvitations.length > 0 && (
                            <Badge className="ml-2 bg-cg-sage text-white px-1.5 py-0 text-xs min-w-[20px]">
                                {pendingInvitations.length}
                                <span className="sr-only"> pending</span>
                            </Badge>
                        )}
                    </TabsTrigger>
                    <TabsTrigger
                        value="aria"
                        className="text-sm font-semibold data-[state=active]:bg-white data-[state=active]:shadow-sm data-[state=active]:text-foreground rounded-lg"
                    >
                        <FileText className="h-4 w-4 mr-2" />
                        ARIA Sessions
                    </TabsTrigger>
                </TabsList>

                {/* Case Invitations Tab */}
                <TabsContent value="invitations" className="space-y-4">
                    <div className="flex items-center justify-between pb-3">
                        <div>
                            <p className="text-sm text-muted-foreground">
                                Review and accept invitations from families who asked your firm to represent them.
                            </p>
                        </div>
                        <Button
                            aria-label="Refresh invitations"
                            variant="outline"
                            size="sm"
                            onClick={refreshInvitations}
                            disabled={showInvitationsLoading}
                            className="border-border hover:bg-background rounded-xl h-9"
                        >
                            <RefreshCw className={`h-4 w-4 ${showInvitationsLoading ? "animate-spin" : ""}`} />
                        </Button>
                    </div>

                    {showInvitationsLoading ? (
                        <div className="flex flex-col items-center justify-center gap-3 min-h-[40vh]" role="status">
                            <Loader2 className="h-8 w-8 animate-spin text-cg-sage" />
                            <p className="text-sm text-muted-foreground">Loading invitations…</p>
                        </div>
                    ) : pendingInvitations.length === 0 ? (
                        <Card className="border border-dashed border-border bg-white rounded-2xl">
                            <CardContent className="py-20 flex flex-col items-center justify-center text-center">
                                <div className="p-4 bg-background rounded-2xl mb-5">
                                    <Bell className="h-10 w-10 text-cg-sage" />
                                </div>
                                <p className="text-lg font-semibold text-foreground mb-1.5">No pending invitations</p>
                                <p className="text-sm text-muted-foreground max-w-sm mb-5">
                                    When a family invites your firm to a case, the invitation appears here for you to accept or decline.
                                </p>
                                <Button variant="outline" onClick={refreshInvitations}>
                                    <RefreshCw className="h-4 w-4" />
                                    Check for invitations
                                </Button>
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="grid gap-6">
                            {pendingInvitations.map((invitation) => (
                                <InvitationSummaryAlert
                                    key={invitation.id}
                                    invitationId={invitation.id}
                                    firmId={activeFirm?.id || ""}
                                    token={token}
                                    onAccept={() => handleAcceptInvitation(invitation)}
                                    onDecline={() => handleDeclineInvitation(invitation.id)}
                                />
                            ))}
                        </div>
                    )}
                </TabsContent>

                {/* ARIA Sessions Tab */}
                <TabsContent value="aria" className="space-y-6">
                    <div className="flex items-center justify-between pb-3">
                        <div>
                            <p className="text-sm text-muted-foreground">
                                Send ARIA intake sessions to clients and track their progress.
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button aria-label="Refresh intake sessions"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    fetchLinks();
                                    fetchStats();
                                }}
                                className="border-border hover:bg-background rounded-xl h-9"
                            >
                                <RefreshCw className="h-4 w-4" />
                            </Button>
                            <Button
                                onClick={() => router.push("/professional/intake/new")}
                                className="bg-cg-sage hover:bg-cg-sage-dark text-white rounded-xl shadow-sm font-semibold"
                            >
                                <Plus className="h-4 w-4 mr-2" />
                                Create ARIA intake
                            </Button>
                        </div>
                    </div>

                    {/* Stats Cards */}
                    {stats && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
                    <Card className="border border-border bg-white shadow-sm rounded-2xl">
                        <CardContent className="pt-4">
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Total sent</p>
                            <p className="text-2xl font-bold text-foreground mt-1">{stats.total}</p>
                        </CardContent>
                    </Card>
                    <Card className="border border-cg-amber-tint bg-cg-amber-subtle/50 shadow-sm rounded-2xl">
                        <CardContent className="pt-4">
                            <p className="text-xs font-semibold text-cg-amber-dark uppercase tracking-wide">Pending</p>
                            <p className="text-2xl font-bold text-cg-amber-deep mt-1">{stats.pending}</p>
                        </CardContent>
                    </Card>
                    <Card className="border border-cg-slate-subtle bg-cg-slate-subtle/50 shadow-sm rounded-2xl">
                        <CardContent className="pt-4">
                            <p className="text-xs font-semibold text-cg-slate-dark uppercase tracking-wide">In progress</p>
                            <p className="text-2xl font-bold text-cg-slate-dark mt-1">{stats.active}</p>
                        </CardContent>
                    </Card>
                    <Card className="border border-cg-sage-tint bg-cg-sage-subtle/50 shadow-sm rounded-2xl">
                        <CardContent className="pt-4">
                            <p className="text-xs font-semibold text-cg-sage-dark uppercase tracking-wide">Completed</p>
                            <p className="text-2xl font-bold text-cg-sage-dark mt-1">{stats.completed}</p>
                        </CardContent>
                    </Card>
                    <Card className="border border-cg-sage/20 bg-background/50 shadow-sm rounded-2xl">
                        <CardContent className="pt-4">
                            <div className="flex items-center justify-between mb-1">
                                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Completion rate</p>
                                <TrendingUp className="h-3.5 w-3.5 text-cg-sage" />
                            </div>
                            <p className="text-2xl font-bold text-foreground mt-1">{completionRate}%</p>
                            <Progress value={completionRate} aria-label="Completion rate" className="h-1.5 mt-1 bg-muted" />
                        </CardContent>
                    </Card>
                    </div>
                    )}

                    {/* Filter Row */}
            <div className="flex flex-wrap items-center gap-2 mb-4" role="group" aria-labelledby="intake-status-filter-label">
                <p id="intake-status-filter-label" className="text-xs font-medium text-muted-foreground uppercase tracking-wide mr-1">Filter by status</p>
                {["all", "pending", "active", "completed", "cancelled"].map((s) => (
                    <Button
                        key={s}
                        variant={statusFilter === s ? "default" : "outline"}
                        size="sm"
                        aria-pressed={statusFilter === s}
                        onClick={() => setStatusFilter(s)}
                        className={
                            statusFilter === s
                                ? "bg-foreground text-white rounded-lg shadow-sm text-xs"
                                : "border-border text-muted-foreground hover:bg-background rounded-lg text-xs"
                        }
                    >
                        {s === "all" ? "All" : s === "active" ? "In progress" : s.charAt(0).toUpperCase() + s.slice(1)}

                    </Button>
                ))}
            </div>

                    {/* Data Table */}
                    <CustodyIntakeTable
                        data={links}
                        isLoading={loading}
                        onRefresh={fetchLinks}
                    />
                </TabsContent>
            </Tabs>

            {/* Assign Professional Dialog */}
            <Dialog open={showAssignDialog} onOpenChange={setShowAssignDialog}>
                <DialogContent>
                    <AssignProfessionalDialog
                        token={token}
                        firmId={activeFirm?.id || ""}
                        invitationId={selectedInvitation?.id || ""}
                        onAccept={handleAssignProfessional}
                        isAccepting={false}
                        onCancel={() => setShowAssignDialog(false)}
                    />
                </DialogContent>
            </Dialog>
        </div>
    );
}
