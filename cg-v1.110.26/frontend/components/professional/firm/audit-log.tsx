"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import {
    Clock,
    UserPlus,
    UserMinus,
    Settings,
    Shield,
    FileText,
    Download,
    Filter,
    Loader2,
    RefreshCw,
    AlertCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const DAY_MS = 24 * 60 * 60 * 1000;

// ─── Types ───────────────────────────────────────────────────────
interface AuditEvent {
    id: string;
    event_type: string;
    actor_name: string | null;
    actor_email: string | null;
    description: string;
    /** Backend field name (FirmAuditLogResponse.event_metadata). */
    event_metadata?: Record<string, unknown> | null;
    /** Legacy name kept as a fallback. */
    metadata?: Record<string, unknown> | null;
    created_at: string;
}

const EVENT_CONFIG: Record<string, { icon: ReactNode; color: string; label: string }> = {
    member_invited: {
        icon: <UserPlus className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-slate",
        label: "Member invited",
    },
    member_joined: {
        icon: <UserPlus className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-sage-dark",
        label: "Member joined",
    },
    member_removed: {
        icon: <UserMinus className="h-4 w-4" aria-hidden="true" />,
        color: "text-muted-foreground",
        label: "Member removed",
    },
    role_changed: {
        icon: <Shield className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-amber",
        label: "Role changed",
    },
    case_assigned: {
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-slate",
        label: "Case assigned",
    },
    case_unassigned: {
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        color: "text-muted-foreground",
        label: "Case unassigned",
    },
    settings_updated: {
        icon: <Settings className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-slate",
        label: "Settings updated",
    },
    template_created: {
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-sage",
        label: "Template created",
    },
    template_updated: {
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        color: "text-cg-sage",
        label: "Template updated",
    },
};

const DEFAULT_CONFIG = {
    icon: <AlertCircle className="h-4 w-4" aria-hidden="true" />,
    color: "text-muted-foreground",
    label: "Activity",
};

/** Quote a value for CSV, doubling any embedded quotes. */
function csvCell(value: string | null | undefined): string {
    return `"${(value ?? "").replace(/"/g, '""')}"`;
}

// ─── Component ───────────────────────────────────────────────────
interface AuditLogProps {
    firmId: string;
    token: string;
}

export function FirmAuditLog({ firmId, token }: AuditLogProps) {
    const [events, setEvents] = useState<AuditEvent[]>([]);
    const [loading, setLoading] = useState(true);
    const [eventFilter, setEventFilter] = useState("all");
    const [dateRange, setDateRange] = useState("30d");
    // Captured when the events load, so the date-range filter stays pure during render.
    const [loadedAt, setLoadedAt] = useState(0);

    const fetchEvents = useCallback(async () => {
        if (!firmId || !token) return;
        try {
            const params = new URLSearchParams({ limit: "100" });
            if (eventFilter !== "all") params.set("event_type", eventFilter);

            const res = await fetch(
                `${API_BASE}/api/v1/professional/firms/${firmId}/audit-log?${params.toString()}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.ok) {
                const data = await res.json();
                setEvents(data);
            } else {
                setEvents([]);
            }
        } catch (err) {
            console.error("Error fetching audit log:", err);
            setEvents([]);
        } finally {
            setLoadedAt(Date.now());
            setLoading(false);
        }
    }, [firmId, token, eventFilter]);

    useEffect(() => {
        const run = async () => {
            await fetchEvents();
        };
        run();
    }, [fetchEvents]);

    const refresh = () => {
        setLoading(true);
        fetchEvents();
    };

    const changeEventFilter = (value: string) => {
        setLoading(true);
        setEventFilter(value);
    };

    // The API has no "since" parameter yet, so the date range is applied to the
    // most recent 100 entries on the client.
    const visibleEvents =
        dateRange === "all"
            ? events
            : events.filter(
                  (e) => loadedAt - new Date(e.created_at).getTime() <= parseInt(dateRange, 10) * DAY_MS
              );

    const exportAuditLog = () => {
        const csv = [
            "Date,Event,Actor,Description",
            ...visibleEvents.map((e) =>
                [
                    csvCell(new Date(e.created_at).toISOString()),
                    csvCell(e.event_type),
                    csvCell(e.actor_name || e.actor_email || "System"),
                    csvCell(e.description),
                ].join(",")
            ),
        ].join("\n");

        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `audit-log-${firmId}-${new Date().toISOString().split("T")[0]}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const formatTime = (dateStr: string) =>
        new Date(dateStr).toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
        });

    const groupByDate = (list: AuditEvent[]) => {
        const groups: Record<string, AuditEvent[]> = {};
        list.forEach((event) => {
            const dateKey = new Date(event.created_at).toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
            });
            if (!groups[dateKey]) groups[dateKey] = [];
            groups[dateKey].push(event);
        });
        return groups;
    };

    const grouped = groupByDate(visibleEvents);

    return (
        <div className="space-y-4">
            {/* Controls */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-0">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <Select value={eventFilter} onValueChange={changeEventFilter}>
                        <SelectTrigger className="flex-1 sm:w-[180px] text-sm" aria-label="Filter by event type">
                            <Filter className="h-3 w-3 mr-1" aria-hidden="true" />
                            <SelectValue placeholder="Event type" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All events</SelectItem>
                            <SelectItem value="member_invited">Member invited</SelectItem>
                            <SelectItem value="member_joined">Member joined</SelectItem>
                            <SelectItem value="member_removed">Member removed</SelectItem>
                            <SelectItem value="role_changed">Role changed</SelectItem>
                            <SelectItem value="case_assigned">Case assigned</SelectItem>
                            <SelectItem value="settings_updated">Settings updated</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={dateRange} onValueChange={setDateRange}>
                        <SelectTrigger className="flex-1 sm:w-[150px] text-sm" aria-label="Date range">
                            <Clock className="h-3 w-3 mr-1" aria-hidden="true" />
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="7d">Last 7 days</SelectItem>
                            <SelectItem value="30d">Last 30 days</SelectItem>
                            <SelectItem value="90d">Last 90 days</SelectItem>
                            <SelectItem value="all">All time</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={exportAuditLog}
                        disabled={visibleEvents.length === 0}
                        className="min-h-11 text-sm flex-1 sm:flex-none"
                    >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Export audit log (CSV)
                    </Button>
                    <Button aria-label="Refresh audit log" variant="ghost" size="icon" onClick={refresh}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            {/* Timeline */}
            {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground" role="status" aria-live="polite">
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    Loading firm activity…
                </div>
            ) : visibleEvents.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                    <Clock className="h-8 w-8 mx-auto mb-2" aria-hidden="true" />
                    <p className="text-sm">
                        {events.length === 0
                            ? "No activity recorded yet. Invitations, role changes and settings updates will be listed here."
                            : "No activity in this date range. Choose a longer range to see earlier entries."}
                    </p>
                </div>
            ) : (
                <div className="space-y-6">
                    {Object.entries(grouped).map(([dateKey, dayEvents]) => (
                        <section key={dateKey} aria-label={dateKey}>
                            <h3 className="text-sm font-medium text-muted-foreground mb-2">{dateKey}</h3>
                            <ul className="space-y-1">
                                {dayEvents.map((event) => {
                                    const cfg = EVENT_CONFIG[event.event_type] || DEFAULT_CONFIG;
                                    const meta = event.event_metadata ?? event.metadata ?? null;
                                    return (
                                        <li
                                            key={event.id}
                                            className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 py-2 px-3 rounded-lg hover:bg-muted/50 transition-colors"
                                        >
                                            <div className="flex items-start gap-3 flex-1">
                                                <span className={`${cfg.color} flex-shrink-0 mt-0.5`} title={cfg.label}>
                                                    {cfg.icon}
                                                    <span className="sr-only">{cfg.label}:</span>
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-sm">
                                                        <span className="font-medium">
                                                            {event.actor_name || event.actor_email || "System"}
                                                        </span>{" "}
                                                        <span className="text-muted-foreground">{event.description}</span>
                                                    </p>
                                                    {meta && Object.keys(meta).length > 0 && (
                                                        <div className="flex flex-wrap gap-1 mt-1">
                                                            {Object.entries(meta).map(([k, v]) => (
                                                                <Badge
                                                                    key={k}
                                                                    variant="outline"
                                                                    className="text-xs py-0"
                                                                >
                                                                    {k}: {String(v)}
                                                                </Badge>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <time
                                                dateTime={event.created_at}
                                                className="text-sm text-muted-foreground flex-shrink-0 ml-7 sm:ml-0"
                                            >
                                                {formatTime(event.created_at)}
                                            </time>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
