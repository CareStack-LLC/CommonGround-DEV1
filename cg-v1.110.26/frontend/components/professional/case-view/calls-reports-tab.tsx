"use client";

import { useState, useEffect } from "react";
import {
    Phone,
    FileText,
    History,
    Download,
    FileCheck,
    Clock,
    User,
    Calendar,
    AlertCircle
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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

interface ComplianceReport {
    id: string;
    family_file_id: string;
    generated_by_id: string;
    report_type: string;
    export_format?: 'pdf' | 'excel';
    date_range_start: string;
    date_range_end: string;
    status: string;
    file_url?: string;
    created_at: string;
}

interface CallsReportsData {
    callLogs: CallLog[];
    reports: ComplianceReport[];
}

async function loadCallsAndReports(familyFileId: string, token: string): Promise<CallsReportsData> {
    const headers = { Authorization: `Bearer ${token}` };
    const result: CallsReportsData = { callLogs: [], reports: [] };
    try {
        const callsRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/calls`, { headers });
        if (callsRes.ok) {
            const data = await callsRes.json();
            result.callLogs = Array.isArray(data) ? data : [];
        }
        const reportsRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/reports`, { headers });
        if (reportsRes.ok) {
            const data = await reportsRes.json();
            result.reports = Array.isArray(data) ? data : [];
        }
    } catch (error) {
        console.error("Error fetching calls/reports:", error);
    }
    return result;
}

function toDateInput(d: Date): string {
    return d.toISOString().split("T")[0];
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

export function CallsReportsTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [data, setData] = useState<CallsReportsData>({ callLogs: [], reports: [] });
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;
    const { callLogs, reports } = data;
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

    // New report form state
    const [isGenReportOpen, setIsGenReportOpen] = useState(false);
    const [reportForm, setReportForm] = useState(() => {
        const now = new Date();
        const start = new Date(now);
        start.setDate(start.getDate() - 30);
        return {
            report_type: "standard_compliance",
            date_range_start: toDateInput(start),
            date_range_end: toDateInput(now),
        };
    });

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadCallsAndReports(familyFileId, token).then((result) => {
            if (cancelled) return;
            setData(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

    const refresh = () => setReloadCount((n) => n + 1);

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
                refresh();
            } else {
                toast({ title: "We couldn't log this call.", description: "Check the details and try again.", variant: "destructive" });
            }
        } catch (error) {
            console.error("Error logging call:", error);
            toast({ title: "We couldn't log this call.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    const handleGenerateReport = async () => {
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/reports`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(reportForm)
            });

            if (res.ok) {
                toast({ title: "Report requested.", description: "It will appear in the list when it is ready." });
                setIsGenReportOpen(false);
                refresh();
            } else {
                toast({ title: "We couldn't start this report.", description: "Check the dates and try again.", variant: "destructive" });
            }
        } catch (error) {
            console.error("Error generating report:", error);
            toast({ title: "We couldn't start this report.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    const handleDownloadReport = async (reportId: string, filename: string) => {
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/reports/${reportId}/download`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.ok) {
                const blob = await res.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
                toast({ title: "Report downloaded." });
            } else {
                toast({ title: "We couldn't download this report.", description: "Try again in a moment.", variant: "destructive" });
            }
        } catch (error) {
            console.error("Error downloading report:", error);
            toast({ title: "We couldn't download this report.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center gap-3 py-12" role="status">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-foreground" aria-hidden="true" />
                <span className="text-sm text-muted-foreground">Loading calls and reports…</span>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h3 className="text-lg font-bold text-foreground">Calls and reports</h3>
                    <p className="text-sm text-muted-foreground">Professional call logs and compliance reports for this case</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => setIsLogCallOpen(true)}>
                        <Phone className="h-4 w-4" aria-hidden="true" />
                        Log call
                    </Button>
                    <Button type="button" onClick={() => setIsGenReportOpen(true)} variant="outline">
                        <FileText className="h-4 w-4" aria-hidden="true" />
                        Generate report
                    </Button>
                    <Button type="button" onClick={() => setIsLiveMode(true)} variant="outline">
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
            ) : (
                <div className="grid lg:grid-cols-2 gap-8">
                    <section className="space-y-4" aria-labelledby="calls-heading">
                        <h4 id="calls-heading" className="flex items-center gap-2 text-foreground font-semibold px-1">
                            <History className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                            Recent calls · {callLogs.length}
                        </h4>

                        {callLogs.length > 0 ? (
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
                                    Log call
                                </Button>
                            </div>
                        )}
                    </section>

                    <section className="space-y-4" aria-labelledby="reports-heading">
                        <h4 id="reports-heading" className="flex items-center gap-2 text-foreground font-semibold px-1">
                            <FileCheck className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                            Compliance reports · {reports.length}
                        </h4>

                        {reports.length > 0 ? (
                            <ul className="space-y-3">
                                {reports.map((report) => {
                                    const title = humanize(report.report_type);
                                    const generated = formatFullDate(report.created_at);
                                    return (
                                        <li key={report.id}>
                                            <Card className="overflow-hidden border-border">
                                                <div className="p-4 flex items-center justify-between gap-4">
                                                    <div className="flex items-center gap-4">
                                                        <FileText className="h-5 w-5 text-cg-sage shrink-0" aria-hidden="true" />
                                                        <div>
                                                            <h5 className="font-semibold text-foreground text-sm">{title}</h5>
                                                            <p className="text-sm text-muted-foreground">Generated {generated}</p>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-3">
                                                        <Badge variant={report.status === "completed" ? "success" : "secondary"} size="sm">
                                                            {humanize(report.status)}
                                                        </Badge>
                                                        {report.status === "completed" ? (
                                                            <Button
                                                                type="button"
                                                                aria-label={`Download ${title} report generated ${generated}`}
                                                                size="icon"
                                                                variant="ghost"
                                                                className="text-cg-slate"
                                                                onClick={() => handleDownloadReport(report.id, `Report-${report.id.slice(0, 8)}.${report.export_format === "excel" ? "csv" : "pdf"}`)}
                                                            >
                                                                <Download className="h-4 w-4" aria-hidden="true" />
                                                            </Button>
                                                        ) : (
                                                            <span className="flex h-11 w-11 items-center justify-center text-muted-foreground" title="Report is being prepared">
                                                                <Clock className="h-4 w-4" aria-hidden="true" />
                                                                <span className="sr-only">Report is being prepared</span>
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </Card>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <div className="bg-muted border border-dashed border-border rounded-xl p-8 text-center">
                                <FileCheck className="h-10 w-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                                <p className="text-foreground font-medium mb-2">No reports generated yet. Reports you generate will appear here.</p>
                                <Button type="button" variant="link" onClick={() => setIsGenReportOpen(true)}>
                                    Generate report
                                </Button>
                            </div>
                        )}

                        <Card className="bg-cg-slate-subtle border-none mt-6">
                            <CardContent className="p-4 flex gap-3">
                                <AlertCircle className="h-5 w-5 text-cg-slate shrink-0" aria-hidden="true" />
                                <div className="text-sm text-foreground leading-relaxed">
                                    <p className="font-bold mb-1">About compliance reports</p>
                                    Compliance reports combine ARIA flags, handoff records and message sentiment for the dates you choose. They describe the record; they do not draw conclusions.
                                </div>
                            </CardContent>
                        </Card>
                    </section>
                </div>
            )}

            {/* Log call dialog */}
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
                            <Label htmlFor="call_type">Call type</Label>
                            <Select
                                value={callForm.call_type}
                                onValueChange={(v) => setCallForm({ ...callForm, call_type: v })}
                            >
                                <SelectTrigger id="call_type">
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
                            <Label htmlFor="duration">Duration (minutes)</Label>
                            <Input
                                id="duration"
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
                            <Label htmlFor="notes">Notes</Label>
                            <Textarea
                                id="notes"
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

            {/* Generate report dialog */}
            <Dialog open={isGenReportOpen} onOpenChange={setIsGenReportOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Generate compliance report</DialogTitle>
                        <DialogDescription>
                            Create a PDF summary of case activity for the dates you choose.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label htmlFor="report-start">Start date</Label>
                                <Input
                                    id="report-start"
                                    type="date"
                                    value={reportForm.date_range_start}
                                    onChange={(e) => setReportForm({ ...reportForm, date_range_start: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="report-end">End date</Label>
                                <Input
                                    id="report-end"
                                    type="date"
                                    value={reportForm.date_range_end}
                                    onChange={(e) => setReportForm({ ...reportForm, date_range_end: e.target.value })}
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="report-template">Report template</Label>
                            <Select
                                value={reportForm.report_type}
                                onValueChange={(v) => setReportForm({ ...reportForm, report_type: v })}
                            >
                                <SelectTrigger id="report-template">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="standard_compliance">Standard compliance review</SelectItem>
                                    <SelectItem value="communication_audit">Communication audit (sentiment and flags)</SelectItem>
                                    <SelectItem value="financial_reconciliation">Financial reconciliation</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setIsGenReportOpen(false)}>Cancel</Button>
                        <Button type="button" onClick={handleGenerateReport}>Generate PDF report</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
