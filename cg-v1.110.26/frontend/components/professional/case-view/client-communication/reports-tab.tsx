"use client";

import { useState, useEffect } from "react";
import {
    FileCheck,
    FileText,
    Download,
    Clock,
    AlertCircle,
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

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

async function loadReports(familyFileId: string, token: string): Promise<ComplianceReport[]> {
    try {
        const reportsRes = await fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/reports`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (reportsRes.ok) {
            const data = await reportsRes.json();
            return Array.isArray(data) ? data : [];
        }
    } catch (error) {
        console.error("Error fetching reports:", error);
    }
    return [];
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

export function ReportsTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [reports, setReports] = useState<ComplianceReport[]>([]);
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;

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
        loadReports(familyFileId, token).then((result) => {
            if (cancelled) return;
            setReports(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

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
                setReloadCount((n) => n + 1);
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
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-muted-foreground" aria-hidden="true" />
                <span className="text-sm text-muted-foreground">Loading compliance reports…</span>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h3 className="text-lg font-bold text-foreground">Compliance reports</h3>
                    <p className="text-sm text-muted-foreground">
                        {reports.length} {reports.length === 1 ? "report" : "reports"} for this case
                    </p>
                </div>
                <Button type="button" onClick={() => setIsGenReportOpen(true)}>
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Generate report
                </Button>
            </div>

            <div className="space-y-4">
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
                                                    <h4 className="font-semibold text-foreground text-sm">{title}</h4>
                                                    <p className="text-sm text-muted-foreground">
                                                        Generated {generated}
                                                        {report.date_range_start && report.date_range_end &&
                                                            ` · Covers ${formatFullDate(report.date_range_start)} to ${formatFullDate(report.date_range_end)}`}
                                                    </p>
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
            </div>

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
                                <Label htmlFor="reports-tab-start">Start date</Label>
                                <Input
                                    id="reports-tab-start"
                                    type="date"
                                    value={reportForm.date_range_start}
                                    onChange={(e) => setReportForm({ ...reportForm, date_range_start: e.target.value })}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="reports-tab-end">End date</Label>
                                <Input
                                    id="reports-tab-end"
                                    type="date"
                                    value={reportForm.date_range_end}
                                    onChange={(e) => setReportForm({ ...reportForm, date_range_end: e.target.value })}
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="reports-tab-template">Report template</Label>
                            <Select
                                value={reportForm.report_type}
                                onValueChange={(v) => setReportForm({ ...reportForm, report_type: v })}
                            >
                                <SelectTrigger id="reports-tab-template">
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
