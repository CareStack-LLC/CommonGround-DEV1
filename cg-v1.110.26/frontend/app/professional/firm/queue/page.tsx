"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import Link from "next/link";
import {
    ArrowLeft,
    Inbox,
    UserPlus,
    Clock,
    AlertTriangle,
    CheckCircle2,
    Filter,
    Search,
    Loader2,
    RefreshCw,
    Users,
    Calendar,
    MapPin,
    Lock,
    ArrowRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useProfessionalAuth } from "../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const DAY_MS = 1000 * 60 * 60 * 24;

// ─── Types ───────────────────────────────────────────────────────
type Urgency = "normal" | "high" | "urgent";

interface RawInvitation {
    id: string;
    family_file_id: string;
    family_file_number: string | null;
    family_file_title: string | null;
    state: string | null;
    county: string | null;
    children_count: number;
    parent_a_name: string | null;
    parent_b_name: string | null;
    status: string;
    created_at: string;
    expires_at: string | null;
    assigned_to_id: string | null;
    assigned_to_name: string | null;
}

interface QueueItem extends RawInvitation {
    urgency: Urgency;
    /** Whole days until the invitation expires, computed when the queue loads. */
    days_left: number | null;
}

interface RawMember {
    id: string;
    professional_id: string;
    status: string;
    role: string;
    user_first_name?: string | null;
    user_last_name?: string | null;
    user_email?: string | null;
    active_cases?: number;
    specializations?: string[];
}

interface TeamMember {
    id: string;
    professional_id: string;
    display_name: string;
    role: string;
    active_cases: number;
    specializations: string[];
}

function daysUntil(expiresAt: string | null, now: number): number | null {
    if (!expiresAt) return null;
    return Math.ceil((new Date(expiresAt).getTime() - now) / DAY_MS);
}

function urgencyFor(daysLeft: number | null): Urgency {
    if (daysLeft === null) return "normal";
    if (daysLeft <= 1) return "urgent";
    if (daysLeft <= 3) return "high";
    return "normal";
}

function formatFullDate(iso: string): string {
    return new Date(iso).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
    });
}

const URGENCY_ORDER: Record<Urgency, number> = { urgent: 0, high: 1, normal: 2 };

const urgencyConfig: Record<Urgency, { label: string; color: string; border: string; icon: ReactNode }> = {
    normal: { label: "Normal", color: "bg-muted text-muted-foreground", border: "border-l-border", icon: null },
    high: {
        label: "High",
        color: "bg-cg-amber-subtle text-cg-amber-deep",
        border: "border-l-cg-amber-bright",
        icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    urgent: {
        label: "Urgent",
        color: "bg-cg-amber-subtle text-cg-amber-deep border-cg-amber",
        border: "border-l-cg-amber",
        icon: <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />,
    },
};

// ─── Page Component ──────────────────────────────────────────────
export default function CaseQueuePage() {
    const { token, activeFirm, isLoading: authLoading } = useProfessionalAuth();
    const { toast } = useToast();

    const [queue, setQueue] = useState<QueueItem[]>([]);
    const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [urgencyFilter, setUrgencyFilter] = useState("all");
    const [assigning, setAssigning] = useState<string | null>(null);
    const [selectedMember, setSelectedMember] = useState<Record<string, string>>({});

    const fetchQueue = useCallback(async () => {
        if (!token || !activeFirm) return;
        try {
            const params = new URLSearchParams({ status: "pending" });
            const res = await fetch(
                `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/invitations?${params.toString()}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.ok) {
                const data = await res.json();
                const raw: RawInvitation[] = Array.isArray(data) ? data : data.invitations || [];
                const now = Date.now();
                const items: QueueItem[] = raw.map((inv) => {
                    const days_left = daysUntil(inv.expires_at, now);
                    return { ...inv, days_left, urgency: urgencyFor(days_left) };
                });
                setQueue(items);
            }
        } catch (err) {
            console.error("Error fetching queue:", err);
        }
    }, [token, activeFirm]);

    const fetchTeam = useCallback(async () => {
        if (!token || !activeFirm) return;
        try {
            const res = await fetch(
                `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.ok) {
                const data = await res.json();
                const raw: RawMember[] = Array.isArray(data) ? data : data.members || [];
                const members: TeamMember[] = raw
                    .filter((m) => m.status === "active")
                    .map((m) => ({
                        id: m.id,
                        professional_id: m.professional_id,
                        display_name:
                            m.user_first_name && m.user_last_name
                                ? `${m.user_first_name} ${m.user_last_name}`
                                : m.user_email || "Unknown",
                        role: m.role,
                        active_cases: m.active_cases || 0,
                        specializations: m.specializations || [],
                    }));
                setTeamMembers(members);
            }
        } catch (err) {
            console.error("Error fetching team:", err);
        }
    }, [token, activeFirm]);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            await Promise.all([fetchQueue(), fetchTeam()]);
            setLoading(false);
        };
        load();
    }, [fetchQueue, fetchTeam]);

    const handleAssign = async (invitationId: string) => {
        const memberId = selectedMember[invitationId];
        if (!token || !activeFirm || !memberId) return;

        setAssigning(invitationId);
        try {
            const member = teamMembers.find((m) => m.id === memberId);
            const res = await fetch(
                `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/invitations/${invitationId}/accept`,
                {
                    method: "POST",
                    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                    body: JSON.stringify({
                        professional_id: member?.professional_id,
                    }),
                }
            );
            if (!res.ok) throw new Error("Assign failed");
            await fetchQueue();
            toast({ title: "Case assigned", description: member ? `Assigned to ${member.display_name}.` : undefined });
        } catch (err) {
            console.error("Error assigning case:", err);
            toast({
                title: "Case not assigned",
                description: "We couldn't assign this case. Refresh the queue and try again.",
                variant: "destructive",
            });
        } finally {
            setAssigning(null);
        }
    };

    // Filter
    const filteredQueue = queue.filter((item) => {
        if (urgencyFilter !== "all" && item.urgency !== urgencyFilter) return false;
        if (search) {
            const q = search.toLowerCase();
            return (
                (item.family_file_title || "").toLowerCase().includes(q) ||
                (item.parent_a_name || "").toLowerCase().includes(q) ||
                (item.parent_b_name || "").toLowerCase().includes(q) ||
                (item.family_file_number || "").toLowerCase().includes(q)
            );
        }
        return true;
    });

    const backLink = (
        <Link
            href="/professional/firm"
            aria-label="Back to firm settings"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
        >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Link>
    );

    if (authLoading) {
        return (
            <div className="flex items-center justify-center gap-2 min-h-[60vh] text-sm text-muted-foreground" role="status" aria-live="polite">
                <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
                Loading case queue…
            </div>
        );
    }

    // Tier gate: Small Firm+
    if (!activeFirm) {
        return (
            <div className="p-6 max-w-4xl mx-auto">
                <div className="flex items-center gap-3 mb-6">
                    {backLink}
                    <h1 className="text-2xl font-bold">Case queue</h1>
                </div>
                <Card className="border-cg-amber-tint bg-cg-amber-subtle">
                    <CardContent className="py-12 text-center">
                        <Lock className="h-12 w-12 mx-auto text-cg-amber mb-4" aria-hidden="true" />
                        <h2 className="text-lg font-semibold mb-2">A firm is required</h2>
                        <p className="text-muted-foreground mb-4 max-w-md mx-auto">
                            The case queue is available on the Small Firm plan and above.
                            Create or join a firm to use it.
                        </p>
                        <Link href="/professional/firm" className={buttonVariants({ variant: "warning" })}>
                            Open firm settings
                        </Link>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const urgentCount = queue.filter((q) => q.urgency === "urgent").length;

    return (
        <div className="p-6 max-w-6xl mx-auto">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                    {backLink}
                    <div>
                        <h1 className="text-2xl font-bold">Case queue</h1>
                        <p className="text-muted-foreground">
                            {activeFirm.name}: assign incoming cases to team members.
                        </p>
                    </div>
                </div>
                <Button variant="outline" size="sm" onClick={fetchQueue}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Refresh queue
                </Button>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
                <Card>
                    <CardContent className="pt-4 flex items-center gap-3">
                        <Inbox className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                        <div>
                            <p className="text-sm text-muted-foreground">In queue</p>
                            <p className="text-xl font-bold">{queue.length}</p>
                        </div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="pt-4 flex items-center gap-3">
                        <AlertTriangle className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                        <div>
                            <p className="text-sm text-muted-foreground">Urgent (1 day or less)</p>
                            <p className="text-xl font-bold text-cg-amber-deep">{urgentCount}</p>
                        </div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="pt-4 flex items-center gap-3">
                        <Users className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                        <div>
                            <p className="text-sm text-muted-foreground">Active team members</p>
                            <p className="text-xl font-bold">{teamMembers.length}</p>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-4">
                <div className="relative flex-1 max-w-full sm:max-w-sm">
                    <label htmlFor="queue-search" className="sr-only">Search cases</label>
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                        id="queue-search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search cases"
                        className="pl-9"
                    />
                </div>
                <Select value={urgencyFilter} onValueChange={setUrgencyFilter}>
                    <SelectTrigger className="w-full sm:w-[160px]" aria-label="Filter by urgency">
                        <Filter className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                        <SelectValue placeholder="Urgency" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All urgency levels</SelectItem>
                        <SelectItem value="urgent">Urgent</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="normal">Normal</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            {/* Queue */}
            {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status" aria-live="polite">
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                    Loading pending cases…
                </div>
            ) : filteredQueue.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <CheckCircle2 className="h-12 w-12 mx-auto text-cg-sage mb-4" aria-hidden="true" />
                        <h2 className="text-lg font-medium mb-2">
                            {queue.length === 0 ? "No cases waiting" : "No matching cases"}
                        </h2>
                        <p className="text-muted-foreground">
                            {queue.length === 0
                                ? "When a family invites your firm, the case appears here for assignment."
                                : "No cases match this search or filter. Clear the search or choose All urgency levels."}
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <ul className="space-y-3">
                    {[...filteredQueue]
                        .sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency])
                        .map((item) => {
                            const urg = urgencyConfig[item.urgency];
                            const daysLeft = item.days_left;
                            const caseTitle = item.family_file_title || `Case ${item.family_file_number || "—"}`;

                            return (
                                <li key={item.id}>
                                <Card className={cn("border-l-4", urg.border)}>
                                    <CardContent className="py-4">
                                        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                            {/* Case Info */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <h3 className="font-medium truncate">{caseTitle}</h3>
                                                    <Badge
                                                        variant="outline"
                                                        className={`${urg.color} text-xs gap-1`}
                                                    >
                                                        {urg.icon}
                                                        {urg.label}
                                                    </Badge>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                                                    {item.parent_a_name && (
                                                        <span className="flex items-center gap-1">
                                                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                                            {item.parent_a_name}
                                                            {item.parent_b_name && ` and ${item.parent_b_name}`}
                                                        </span>
                                                    )}
                                                    {(item.state || item.county) && (
                                                        <span className="flex items-center gap-1">
                                                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                                            {[item.county, item.state].filter(Boolean).join(", ")}
                                                        </span>
                                                    )}
                                                    {item.children_count > 0 && (
                                                        <span>
                                                            {item.children_count} {item.children_count === 1 ? "child" : "children"}
                                                        </span>
                                                    )}
                                                    <span className="flex items-center gap-1">
                                                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                                        Received {formatFullDate(item.created_at)}
                                                    </span>
                                                    {daysLeft !== null && (
                                                        <span
                                                            className={
                                                                daysLeft <= 3 ? "text-cg-amber-deep font-medium" : ""
                                                            }
                                                        >
                                                            {daysLeft <= 0
                                                                ? "Expires today"
                                                                : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} to respond`}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Assign Controls */}
                                            <div className="flex items-center gap-2 w-full md:w-auto mt-2 md:mt-0">
                                                <Select
                                                    value={selectedMember[item.id] || ""}
                                                    onValueChange={(val) =>
                                                        setSelectedMember((prev) => ({ ...prev, [item.id]: val }))
                                                    }
                                                >
                                                    <SelectTrigger
                                                        className="flex-1 md:w-[200px] text-sm"
                                                        aria-label={`Team member to assign ${caseTitle} to`}
                                                    >
                                                        <UserPlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                                                        <SelectValue placeholder="Choose a team member" />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {teamMembers.map((member) => (
                                                            <SelectItem key={member.id} value={member.id}>
                                                                <div className="flex items-center justify-between w-full">
                                                                    <span>{member.display_name}</span>
                                                                    <span className="text-xs text-muted-foreground ml-2">
                                                                        {member.active_cases} {member.active_cases === 1 ? "case" : "cases"}
                                                                    </span>
                                                                </div>
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>

                                                <Button
                                                    onClick={() => handleAssign(item.id)}
                                                    disabled={!selectedMember[item.id] || assigning === item.id}
                                                    aria-label={`Assign ${caseTitle}`}
                                                >
                                                    {assigning === item.id ? (
                                                        <>
                                                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                                            Assigning…
                                                        </>
                                                    ) : (
                                                        <>
                                                            Assign case
                                                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                                        </>
                                                    )}
                                                </Button>
                                            </div>
                                        </div>
                                    </CardContent>
                                </Card>
                                </li>
                            );
                        })}
                </ul>
            )}
        </div>
    );
}
