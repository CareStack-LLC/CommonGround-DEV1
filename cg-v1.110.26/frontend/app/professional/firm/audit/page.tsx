"use client";

import { useState, useEffect, useCallback } from "react";
import { useProfessionalAuth } from "../../layout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Search, Filter, FileText, Shield, User, Clock } from "lucide-react";
import Link from "next/link";
import { format } from "date-fns";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface AuditLogEntry {
    id: string;
    firm_id: string;
    actor_id: string;
    event_type: string;
    description: string;
    event_metadata: Record<string, unknown> | null;
    created_at: string;
    actor_name: string | null;
    actor_email: string | null;
}

const EVENT_TYPE_LABELS: Record<string, string> = {
    member_invited: "Member invited",
    member_joined: "Member joined",
    member_removed: "Member removed",
    role_updated: "Role updated",
    case_assigned: "Case assigned",
    settings_updated: "Settings updated",
    template_created: "Template created",
    template_updated: "Template updated",
    firm_updated: "Firm updated",
};

export default function FirmAuditLogPage() {
    const { token, activeFirm } = useProfessionalAuth();
    const [logs, setLogs] = useState<AuditLogEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [eventTypeFilter, setEventTypeFilter] = useState<string>("all");

    const loadLogs = useCallback(async () => {
        if (!activeFirm) return;
        try {
            const response = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/audit-log?limit=100`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (response.ok) {
                const data = await response.json();
                setLogs(data);
            }
        } catch (err) {
            console.error("Error fetching audit logs:", err);
        } finally {
            setIsLoading(false);
        }
    }, [activeFirm, token]);

    useEffect(() => {
        if (!token || !activeFirm) return;
        const run = async () => {
            await loadLogs();
        };
        run();
    }, [token, activeFirm, loadLogs]);

    const fetchLogs = () => {
        setIsLoading(true);
        loadLogs();
    };

    const filteredLogs = logs.filter((log) => {
        const matchesSearch =
            log.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (log.actor_name && log.actor_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
            (log.actor_email && log.actor_email.toLowerCase().includes(searchTerm.toLowerCase()));

        const matchesType = eventTypeFilter === "all" || log.event_type === eventTypeFilter;

        return matchesSearch && matchesType;
    });

    const uniqueEventTypes = Array.from(new Set(logs.map((log) => log.event_type)));

    if (!activeFirm) {
        return (
            <div className="p-6">
                <Card>
                    <CardContent className="p-8 text-center">
                        <Shield className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                        <h2 className="text-lg font-semibold mb-2">No firm selected</h2>
                        <p className="text-muted-foreground">Choose a firm from the header to view its audit log.</p>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="p-6 max-w-6xl mx-auto">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
                        <Link href="/professional/firm" className="hover:text-foreground flex items-center gap-1 min-h-11">
                            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            Firm settings
                        </Link>
                    </div>
                    <h1 className="text-2xl font-bold flex items-center gap-2">
                        <Shield className="h-6 w-6" aria-hidden="true" />
                        Compliance audit log
                    </h1>
                    <p className="text-muted-foreground mt-1">
                        Administrative actions and changes recorded for your firm.
                    </p>
                </div>
                <Button variant="outline" onClick={fetchLogs} disabled={isLoading}>
                    Refresh audit log
                </Button>
            </div>

            {/* Filters */}
            <Card className="mb-6">
                <CardContent className="p-4 flex gap-4">
                    <div className="relative flex-1">
                        <label htmlFor="audit-search" className="sr-only">Search audit log</label>
                        <Search className="absolute left-2.5 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <Input
                            id="audit-search"
                            placeholder="Search by description or user"
                            className="pl-9"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <Select value={eventTypeFilter} onValueChange={setEventTypeFilter}>
                        <SelectTrigger className="w-[200px]" aria-label="Filter by event type">
                            <div className="flex items-center gap-2">
                                <Filter className="h-4 w-4" aria-hidden="true" />
                                <SelectValue placeholder="Filter by event" />
                            </div>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All events</SelectItem>
                            {uniqueEventTypes.map((type) => (
                                <SelectItem key={type} value={type}>
                                    {EVENT_TYPE_LABELS[type] || type}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </CardContent>
            </Card>

            {/* Logs Table */}
            <Card>
                <CardHeader>
                    <CardTitle>Activity history</CardTitle>
                    <CardDescription>
                        Showing {filteredLogs.length} {filteredLogs.length === 1 ? "event" : "events"}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <div className="space-y-4" role="status" aria-live="polite">
                            <span className="sr-only">Loading audit log…</span>
                            {[1, 2, 3, 4, 5].map((i) => (
                                <div key={i} className="h-12 bg-muted animate-pulse rounded" />
                            ))}
                        </div>
                    ) : filteredLogs.length === 0 ? (
                        <div className="text-center py-12 text-muted-foreground">
                            <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
                            <p>
                                {logs.length === 0
                                    ? "No audit entries yet. Actions such as inviting members or updating settings will be recorded here."
                                    : "No audit entries match this search or filter. Clear the search or choose All events."}
                            </p>
                        </div>
                    ) : (
                        <div className="rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Event</TableHead>
                                        <TableHead>Description</TableHead>
                                        <TableHead>User</TableHead>
                                        <TableHead>Time</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {filteredLogs.map((log) => (
                                        <TableRow key={log.id}>
                                            <TableCell>
                                                <Badge variant="outline" className="font-mono text-xs">
                                                    {EVENT_TYPE_LABELS[log.event_type] || log.event_type}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="font-medium">
                                                {log.description}
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex items-center gap-2">
                                                    <User className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                                    <span className="text-sm">
                                                        {log.actor_name || log.actor_email || "System"}
                                                    </span>
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                                                <div className="flex items-center gap-2">
                                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                                    {format(new Date(log.created_at), "MMMM d, yyyy, h:mm a")}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
