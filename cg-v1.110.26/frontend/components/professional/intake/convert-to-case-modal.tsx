"use client";

import { useState } from "react";
import Link from "next/link";
import {
    CheckCircle2,
    FolderOpen,
    Loader2,
    ArrowRight,
    AlertCircle,
    Users,
    Bot,
    FileText,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ConvertToCaseModalProps {
    open: boolean;
    onClose: () => void;
    sessionId: string;
    clientName: string;
    token: string | null;
    firmId?: string;
    onSuccess: (caseId: string) => void;
}

const GENERIC_ERROR = "We couldn't create the case. Check your connection and try again.";

export function ConvertToCaseModal({
    open,
    onClose,
    sessionId,
    clientName,
    token,
    firmId,
    onSuccess,
}: ConvertToCaseModalProps) {
    const [assignmentRole, setAssignmentRole] = useState("lead_attorney");
    const [representing, setRepresenting] = useState("parent_a");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [caseId, setCaseId] = useState<string | null>(null);

    const handleConvert = async () => {
        if (!token || !sessionId) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(
                `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/convert-to-case`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                        assignment_role: assignmentRole,
                        representing,
                        firm_id: firmId,
                    }),
                }
            );
            if (!res.ok) {
                const err: { detail?: unknown } = await res.json().catch(() => ({}));
                // FastAPI validation errors return an array in `detail`; only
                // show plain-string details to the reader.
                const detail = typeof err.detail === "string" ? err.detail : null;
                throw new Error(
                    detail
                        ? `We couldn't create the case: ${detail}. Check the details and try again.`
                        : GENERIC_ERROR
                );
            }
            const data = await res.json();
            setCaseId(data.family_file_id || data.case_id);
            setSuccess(true);
            onSuccess(data.family_file_id || data.case_id);
        } catch (e: unknown) {
            setError(e instanceof Error && e.message ? e.message : GENERIC_ERROR);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <FolderOpen className="h-5 w-5 text-cg-sage-dark" />
                        Convert intake to case
                    </DialogTitle>
                    <DialogDescription>
                        Convert the completed intake for <strong>{clientName}</strong> into an active case file.
                    </DialogDescription>
                </DialogHeader>

                {success ? (
                    <div className="py-6 text-center" role="status">
                        <CheckCircle2 className="h-10 w-10 text-cg-sage-dark mx-auto mb-4" />
                        <h3 className="text-lg font-semibold text-foreground mb-1">Case created</h3>
                        <p className="text-muted-foreground mb-4">
                            The intake for {clientName} is now a case file.
                        </p>
                        <Link
                            href={`/professional/cases/${caseId}`}
                            className={buttonVariants({ variant: "default" })}
                        >
                            Open case
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </div>
                ) : (
                    <>
                        {/* Confirmation Details */}
                        <div className="space-y-4 py-2">
                            {error && (
                                <div role="alert" className="flex items-start gap-2 text-cg-error text-sm bg-cg-error-subtle p-3 rounded-lg">
                                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                                    {error}
                                </div>
                            )}

                            <ul className="bg-muted rounded-xl p-4 space-y-2 border border-border">
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <FileText className="h-4 w-4 shrink-0" />
                                    <span>Intake data, responses and documents are attached to the case.</span>
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Bot className="h-4 w-4 shrink-0" />
                                    <span>ARIA controls are turned on for the new case.</span>
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Users className="h-4 w-4 shrink-0" />
                                    <span>You are assigned as the case professional.</span>
                                </li>
                            </ul>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label htmlFor="convert-case-role">Your role on this case</Label>
                                    <Select value={assignmentRole} onValueChange={setAssignmentRole}>
                                        <SelectTrigger id="convert-case-role">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="lead_attorney">Lead attorney</SelectItem>
                                            <SelectItem value="associate">Associate</SelectItem>
                                            <SelectItem value="paralegal">Paralegal</SelectItem>
                                            <SelectItem value="mediator">Mediator</SelectItem>
                                            <SelectItem value="parenting_coordinator">Parenting coordinator</SelectItem>
                                            <SelectItem value="intake_coordinator">Intake coordinator</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="convert-case-representing">Representing</Label>
                                    <Select value={representing} onValueChange={setRepresenting}>
                                        <SelectTrigger id="convert-case-representing">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="parent_a">Petitioner</SelectItem>
                                            <SelectItem value="parent_b">Respondent</SelectItem>
                                            <SelectItem value="both">Both parties</SelectItem>
                                            <SelectItem value="court">Court / neutral</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        </div>

                        <DialogFooter className="gap-2">
                            <Button variant="outline" onClick={onClose} disabled={loading}>
                                Cancel
                            </Button>
                            <Button onClick={handleConvert} disabled={loading} className="gap-2">
                                {loading ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        Creating case…
                                    </>
                                ) : (
                                    <>
                                        <FolderOpen className="h-4 w-4" />
                                        Convert to case
                                    </>
                                )}
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
