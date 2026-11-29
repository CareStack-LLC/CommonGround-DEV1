"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
    Bell, Check, CheckCheck, FileText, Users, Calendar, MessageSquare,
    Settings, Trash2, Filter, ChevronRight, Clock, Bot,
    Shield,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useProfessionalAuth } from "../layout";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
interface Notification {
    id: string;
    type: string;
    title: string;
    body?: string;
    action_url?: string;
    resource_type?: string;
    resource_id?: string;
    is_read: boolean;
    read_at?: string;
    severity: "info" | "warning" | "error" | "success";
    created_at: string;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
const TYPE_ICONS: Record<string, React.ReactNode> = {
    intake_pending: <FileText className="h-4 w-4 text-cg-amber" aria-hidden="true" />,
    access_request: <Users className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    court_event: <Calendar className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    message: <MessageSquare className="h-4 w-4 text-cg-sage" aria-hidden="true" />,
    compliance: <Shield className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    task_due: <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />,
    system: <Bot className="h-4 w-4 text-muted-foreground" aria-hidden="true" />,
};

const SEVERITY_DOT: Record<string, string> = {
    error: "bg-cg-error",
    warning: "bg-cg-amber",
    success: "bg-cg-sage",
    info: "bg-cg-slate",
};

function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const m = Math.floor(diff / 60000);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d} ${d === 1 ? "day" : "days"} ago`;
    if (h > 0) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
    if (m > 0) return `${m} min ago`;
    return "Just now";
}

function fullDateTime(dateStr: string): string {
    return new Date(dateStr).toLocaleString("en-US", {
        month: "long", day: "numeric", year: "numeric",
        hour: "numeric", minute: "2-digit",
    });
}

function dateGroup(dateStr: string): string {
    const date = new Date(dateStr);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today.getTime() - 86400000);
    const weekAgo = new Date(today.getTime() - 7 * 86400000);
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (d >= today) return "Today";
    if (d >= yesterday) return "Yesterday";
    if (d >= weekAgo) return "This week";
    return "Older";
}

const GROUP_ORDER = ["Today", "Yesterday", "This week", "Older"];

async function loadNotifications(
    token: string,
    typeFilter: string,
    readFilter: string,
): Promise<Notification[]> {
    const params = new URLSearchParams();
    if (readFilter !== "all") params.append("read", readFilter === "read" ? "true" : "false");
    if (typeFilter !== "all") params.append("type", typeFilter);
    params.append("limit", "100");
    try {
        const res = await fetch(
            `${API_BASE}/api/v1/professional/notifications?${params.toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return []; // Graceful: show empty state if endpoint not yet wired
        const data = await res.json();
        return Array.isArray(data) ? data : data.items || [];
    } catch {
        return [];
    }
}

// ─────────────────────────────────────────────
// NotificationItem component
// ─────────────────────────────────────────────
function NotificationItem({
    notification,
    onMarkRead,
    onDismiss,
}: {
    notification: Notification;
    onMarkRead: (id: string) => void;
    onDismiss: (id: string) => void;
}) {
    const handleOpen = () => {
        if (!notification.is_read) onMarkRead(notification.id);
    };

    const content = (
        <>
            <span className="mt-1 shrink-0 relative">
                <span className="block p-2 bg-card border border-border rounded-lg">
                    {TYPE_ICONS[notification.type] || TYPE_ICONS.system}
                </span>
                {!notification.is_read && (
                    <span
                        className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${SEVERITY_DOT[notification.severity] || "bg-cg-amber"}`}
                        aria-hidden="true"
                    />
                )}
            </span>
            <span className="flex-1 min-w-0">
                <span className={`block text-sm leading-snug ${notification.is_read ? "text-foreground font-medium" : "text-foreground font-bold"}`}>
                    {!notification.is_read && <span className="sr-only">Unread: </span>}
                    {notification.title}
                </span>
                {notification.body && (
                    <span className="block text-sm text-muted-foreground mt-0.5 line-clamp-2">{notification.body}</span>
                )}
                <time
                    dateTime={notification.created_at}
                    className="block text-xs text-muted-foreground mt-1"
                >
                    {fullDateTime(notification.created_at)} · {timeAgo(notification.created_at)}
                </time>
            </span>
            {notification.action_url && (
                <ChevronRight className="h-4 w-4 mt-2 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
        </>
    );

    const rowClass = "flex flex-1 min-w-0 items-start gap-3 p-4 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2";

    return (
        <li
            className={`group flex items-start gap-1 rounded-xl border transition-colors ${notification.is_read
                ? "bg-card border-border"
                : "bg-background border-cg-sage/30 hover:border-cg-sage/50"
                }`}
        >
            {notification.action_url ? (
                <Link href={notification.action_url} onClick={handleOpen} className={rowClass}>
                    {content}
                </Link>
            ) : notification.is_read ? (
                <div className={rowClass}>{content}</div>
            ) : (
                <button type="button" onClick={handleOpen} className={rowClass}>
                    {content}
                </button>
            )}

            {/* Actions */}
            <div className="flex items-center gap-1 p-2 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                {!notification.is_read && (
                    <button
                        type="button"
                        onClick={() => onMarkRead(notification.id)}
                        aria-label={`Mark "${notification.title}" as read`}
                        title="Mark as read"
                        className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-cg-sage-deep hover:bg-cg-sage-subtle rounded-lg transition-colors"
                    >
                        <Check className="h-4 w-4" aria-hidden="true" />
                    </button>
                )}
                <button
                    type="button"
                    aria-label={`Dismiss "${notification.title}"`}
                    onClick={() => onDismiss(notification.id)}
                    title="Dismiss notification"
                    className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-cg-error hover:bg-cg-error-subtle rounded-lg transition-colors"
                >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
        </li>
    );
}

// ─────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────
export default function NotificationsPage() {
    const { token } = useProfessionalAuth();
    const { toast } = useToast();

    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [typeFilter, setTypeFilter] = useState("all");
    const [readFilter, setReadFilter] = useState("all");

    const requestKey = `${token ?? ""}|${typeFilter}|${readFilter}`;
    const isLoading = !!token && loadedKey !== requestKey;

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        loadNotifications(token, typeFilter, readFilter).then((items) => {
            if (cancelled) return;
            setNotifications(items);
            setLoadedKey(`${token}|${typeFilter}|${readFilter}`);
        });
        return () => { cancelled = true; };
    }, [token, typeFilter, readFilter]);

    const markRead = async (id: string) => {
        setNotifications(ns => ns.map(n => n.id === id ? { ...n, is_read: true } : n));
        try {
            await fetch(`${API_BASE}/api/v1/professional/notifications/${id}/read`, {
                method: "PATCH",
                headers: { Authorization: `Bearer ${token}` },
            });
        } catch { /* optimistic update already applied */ }
    };

    const dismiss = async (id: string) => {
        setNotifications(ns => ns.filter(n => n.id !== id));
        try {
            await fetch(`${API_BASE}/api/v1/professional/notifications/${id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            });
        } catch { /* already removed from UI */ }
    };

    const markAllRead = async () => {
        setNotifications(ns => ns.map(n => ({ ...n, is_read: true })));
        try {
            await fetch(`${API_BASE}/api/v1/professional/notifications/mark-all-read`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
            });
            toast({ title: "All notifications marked as read." });
        } catch { /* optimistic applied */ }
    };

    // Group notifications
    const grouped = notifications.reduce<Record<string, Notification[]>>((acc, n) => {
        const g = dateGroup(n.created_at);
        if (!acc[g]) acc[g] = [];
        acc[g].push(n);
        return acc;
    }, {});

    const unreadCount = notifications.filter(n => !n.is_read).length;
    const isFiltered = typeFilter !== "all" || readFilter !== "all";

    return (
        <div className="max-w-3xl mx-auto space-y-5">

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2">
                <div>
                    <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight flex items-center gap-3">
                        Notifications
                        {unreadCount > 0 && (
                            <Badge className="bg-cg-sage-subtle text-cg-sage-deep border border-cg-sage/20 text-xs font-semibold">
                                {unreadCount} unread
                            </Badge>
                        )}
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">Case activity, invitations and alerts for your account.</p>
                </div>
                <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                        <Button variant="outline" onClick={markAllRead} className="gap-1.5 text-sm rounded-xl">
                            <CheckCheck className="h-4 w-4" aria-hidden="true" />
                            Mark all as read
                        </Button>
                    )}
                    <Link
                        href="/professional/notifications/preferences"
                        className={cn(buttonVariants({ variant: "outline" }), "gap-1.5 text-sm rounded-xl")}
                    >
                        <Settings className="h-4 w-4" aria-hidden="true" />
                        Notification preferences
                    </Link>
                </div>
            </div>

            {/* Filters */}
            <Card className="border border-border bg-card rounded-2xl">
                <CardContent className="py-3">
                    <div className="flex gap-4 flex-wrap">
                        <div className="flex flex-col gap-1">
                            <label id="notif-type-label" htmlFor="notif-type" className="text-sm font-semibold text-foreground">
                                Type
                            </label>
                            <Select value={typeFilter} onValueChange={setTypeFilter}>
                                <SelectTrigger id="notif-type" aria-labelledby="notif-type-label notif-type" className="w-48 h-11 text-sm rounded-lg">
                                    <Filter className="h-4 w-4 mr-1.5 text-muted-foreground" aria-hidden="true" />
                                    <SelectValue placeholder="All types" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All types</SelectItem>
                                    <SelectItem value="intake_pending">Intake</SelectItem>
                                    <SelectItem value="access_request">Case invitations</SelectItem>
                                    <SelectItem value="court_event">Court events</SelectItem>
                                    <SelectItem value="message">Messages</SelectItem>
                                    <SelectItem value="compliance">Compliance</SelectItem>
                                    <SelectItem value="task_due">Tasks</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                            <label id="notif-read-label" htmlFor="notif-read" className="text-sm font-semibold text-foreground">
                                Status
                            </label>
                            <Select value={readFilter} onValueChange={setReadFilter}>
                                <SelectTrigger id="notif-read" aria-labelledby="notif-read-label notif-read" className="w-40 h-11 text-sm rounded-lg">
                                    <SelectValue placeholder="Read and unread" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Read and unread</SelectItem>
                                    <SelectItem value="unread">Unread only</SelectItem>
                                    <SelectItem value="read">Read only</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Notifications list */}
            {isLoading ? (
                <div className="space-y-3" role="status">
                    <span className="sr-only">Loading your notifications…</span>
                    {[1, 2, 3, 4].map(i => (
                        <div key={i} className="h-20 bg-muted rounded-xl animate-pulse" aria-hidden="true" />
                    ))}
                </div>
            ) : notifications.length === 0 ? (
                <Card className="border border-dashed border-border bg-card rounded-2xl">
                    <CardContent className="py-16 text-center">
                        <Bell className="h-12 w-12 mx-auto mb-3 text-muted-foreground" aria-hidden="true" />
                        {isFiltered ? (
                            <>
                                <p className="text-foreground font-semibold">No notifications match these filters</p>
                                <p className="text-sm text-muted-foreground mt-1">Change the type or status to see other notifications.</p>
                                <Button
                                    variant="outline"
                                    className="mt-4"
                                    onClick={() => { setTypeFilter("all"); setReadFilter("all"); }}
                                >
                                    Clear filters
                                </Button>
                            </>
                        ) : (
                            <>
                                <p className="text-foreground font-semibold">No notifications</p>
                                <p className="text-sm text-muted-foreground mt-1">
                                    Case invitations, court events, messages and tasks will appear here.
                                </p>
                                <Link
                                    href="/professional/notifications/preferences"
                                    className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
                                >
                                    Choose what to be notified about
                                </Link>
                            </>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {GROUP_ORDER.filter(g => grouped[g]?.length > 0).map(group => (
                        <section key={group} aria-labelledby={`notif-group-${group.replace(" ", "-")}`}>
                            <h2 id={`notif-group-${group.replace(" ", "-")}`} className="text-sm font-bold text-muted-foreground mb-2 px-1">
                                {group} · {grouped[group].length} {grouped[group].length === 1 ? "notification" : "notifications"}
                            </h2>
                            <ul className="space-y-2">
                                {grouped[group].map(n => (
                                    <NotificationItem
                                        key={n.id}
                                        notification={n}
                                        onMarkRead={markRead}
                                        onDismiss={dismiss}
                                    />
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            )}

        </div>
    );
}
