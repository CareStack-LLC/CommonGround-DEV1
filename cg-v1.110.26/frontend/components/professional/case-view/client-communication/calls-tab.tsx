"use client";

import { useState, useEffect } from "react";
import {
    Phone,
    Clock,
    User,
    Calendar,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { CallInterface } from "@/components/professional/call/call-interface";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CallLog {
    id: string;
    family_file_id: string;
    professional_id: string;
    participant_ids: string[];
    call_type: string;
    duration_seconds: number;
    status: string;
    notes: string;
    recording_url?: string;
    started_at: string;
    ended_at?: string;
}

async function loadCalls(familyFileId: string, token: string): Promise<CallLog[]> {
    try {
        const callsRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/calls`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (callsRes.ok) {
            const data = await callsRes.json();
            return Array.isArray(data) ? data : [];
        }
    } catch (error) {
        console.error("Error fetching calls:", error);
    }
    return [];
}

function formatFullDate(value: string): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "Date not recorded";
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function humanize(value: string): string {
    const text = value.replace(/_/g, " ").trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDuration(seconds: number) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins} min ${secs} s`;
}

export function CallsTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [callLogs, setCallLogs] = useState<CallLog[]>([]);
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;
    const [isLiveMode, setIsLiveMode] = useState(false);

    // New call form state
    const [isLogCallOpen, setIsLogCallOpen] = useState(false);
    const [callForm, setCallForm] = useState(() => ({
        call_type: "phone",
        participant_ids: ["parent_a", "parent_b"], // Simplified for demo
        duration_seconds: 600,
        status: "completed",
        notes: "",
        started_at: new Date().toISOString()
    }));

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadCalls(familyFileId, token).then((result) => {
            if (cancelled) return;
            setCallLogs(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

    const handleLogCall = async () => {
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/calls`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(callForm)
            });

            if (res.ok) {
                toast({ title: "Call logged." });
                setIsLogCallOpen(false);
                setReloadCount((n) => n + 1);
            } else {
                toast({ title: "We couldn't log this call.", description: "Check the details and try again.", variant: "destructive" });
            }
        } catch (error) {
            console.error("Error logging call:", error);
            toast({ title: "We couldn't log this call.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center gap-3 py-12" role="status">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-muted-foreground" aria-hidden="true" />
                <span className="text-sm text-muted-foreground">Loading call logs…</span>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h3 className="text-lg font-bold text-foreground">Call logs</h3>
                    <p className="text-sm text-muted-foreground">
                        {callLogs.length} {callLogs.length === 1 ? "call" : "calls"} logged for this case
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => setIsLogCallOpen(true)} variant="outline">
                        <Phone className="h-4 w-4" aria-hidden="true" />
                        Log a past call
                    </Button>
                    <Button type="button" onClick={() => setIsLiveMode(true)}>
                        <Phone className="h-4 w-4" aria-hidden="true" />
                        Start live call
                    </Button>
                </div>
            </div>

            {isLiveMode ? (
                <div>
                    <div className="flex items-center justify-between mb-4 bg-cg-ink text-white p-3 rounded-xl surface-dark">
                        <div className="flex items-center gap-3">
                            <Badge className="bg-cg-error text-white border-none">Live call</Badge>
                            <span className="text-sm font-medium">ARIA monitoring is on</span>
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-white hover:bg-white/10 hover:text-white"
                            onClick={() => setIsLiveMode(false)}
                        >
                            Exit live view
                        </Button>
                    </div>
                    <CallInterface
                        familyFileId={familyFileId}
                        token={token}
                        onEndCall={() => setIsLiveMode(false)}
                    />
                </div>
            ) : callLogs.length > 0 ? (
                <ul className="space-y-3">
                    {callLogs.map((call) => (
                        <li key={call.id}>
                            <Card className="overflow-hidden border-border">
                                <div className="p-4 flex items-start gap-4">
                                    <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground shrink-0" aria-hidden="true">
                                        <Phone className="h-5 w-5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                            <span className="font-semibold text-foreground">
                                                {humanize(call.call_type)} call
                                            </span>
                                            <Badge variant="outline" size="sm" className="font-bold">
                                                {humanize(call.status)}
                                            </Badge>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mb-2">
                                            <span className="flex items-center gap-1">
                                                <Clock className="h-3 w-3" aria-hidden="true" />
                                                {formatDuration(call.duration_seconds)}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <Calendar className="h-3 w-3" aria-hidden="true" />
                                                {formatFullDate(call.started_at)}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <User className="h-3 w-3" aria-hidden="true" />
                                                {call.participant_ids.length} {call.participant_ids.length === 1 ? "participant" : "participants"}
                                            </span>
                                        </div>
                                        <p className="text-sm text-muted-foreground line-clamp-2 leading-relaxed">
                                            {call.notes || "No notes recorded for this call."}
                                        </p>
                                    </div>
                                </div>
                            </Card>
                        </li>
                    ))}
                </ul>
            ) : (
                <div className="bg-muted border border-dashed border-border rounded-xl p-8 text-center">
                    <Phone className="h-10 w-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                    <p className="text-foreground font-medium mb-2">No calls logged yet. Calls you log for this case will appear here.</p>
                    <Button type="button" variant="link" onClick={() => setIsLogCallOpen(true)}>
                        Log a past call
                    </Button>
                </div>
            )}

            <Dialog open={isLogCallOpen} onOpenChange={setIsLogCallOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Log call</DialogTitle>
                        <DialogDescription>
                            Record a case-related call for compliance tracking.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="calls-tab-type">Call type</Label>
                            <Select
                                value={callForm.call_type}
                                onValueChange={(v) => setCallForm({ ...callForm, call_type: v })}
                            >
                                <SelectTrigger id="calls-tab-type">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="phone">Phone call</SelectItem>
                                    <SelectItem value="video">Video call</SelectItem>
                                    <SelectItem value="in_person">In-person meeting</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="calls-tab-duration">Duration (minutes)</Label>
                            <Input
                                id="calls-tab-duration"
                                type="number"
                                min={0}
                                value={callForm.duration_seconds / 60}
                                onChange={(e) => {
                                    const minutes = parseInt(e.target.value, 10);
                                    setCallForm({ ...callForm, duration_seconds: Number.isNaN(minutes) ? 0 : minutes * 60 });
                                }}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="calls-tab-notes">Notes</Label>
                            <Textarea
                                id="calls-tab-notes"
                                className="min-h-[100px]"
                                placeholder="Summary of the discussion and any agreements reached"
                                value={callForm.notes}
                                onChange={(e) => setCallForm({ ...callForm, notes: e.target.value })}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setIsLogCallOpen(false)}>Cancel</Button>
                        <Button type="button" onClick={handleLogCall}>Save call log</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
