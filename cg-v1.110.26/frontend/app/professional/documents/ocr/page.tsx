"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
    ScanLine,
    Upload,
    FileText,
    CheckCircle2,
    XCircle,
    Clock,
    AlertTriangle,
    Eye,
    Loader2,
    ArrowLeft,
    Search,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { useProfessionalAuth } from "../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface OCRDocument {
    id: string;
    family_file_id: string;
    original_filename: string;
    detected_form_type: string | null;
    extraction_status: string;
    created_at: string | null;
}

interface OCRDocumentDetail {
    id: string;
    family_file_id: string;
    case_assignment_id: string | null;
    file_url: string;
    original_filename: string;
    file_size_bytes: number | null;
    mime_type: string;
    detected_form_type: string | null;
    detection_confidence: number | null;
    extraction_status: string;
    extracted_data: Record<string, unknown> | null;
    confidence_scores: Record<string, number> | null;
    low_confidence_fields: string[] | null;
    professional_corrections: Record<string, unknown> | null;
    processing_started_at: string | null;
    processing_completed_at: string | null;
    processing_error: string | null;
    approved_at: string | null;
    rejected_at: string | null;
    rejection_reason: string | null;
    created_agreement_id: string | null;
    created_at: string | null;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
    pending: {
        label: "Queued",
        color: "bg-muted text-foreground border-border",
        icon: <Clock className="h-3 w-3" aria-hidden="true" />,
    },
    processing: {
        label: "Processing",
        color: "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate/30",
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />,
    },
    review: {
        label: "Ready for review",
        color: "bg-cg-amber-subtle text-cg-amber-deep border-cg-amber-tint",
        icon: <Eye className="h-3 w-3" aria-hidden="true" />,
    },
    approved: {
        label: "Approved",
        color: "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-tint",
        icon: <CheckCircle2 className="h-3 w-3" aria-hidden="true" />,
    },
    rejected: {
        label: "Rejected",
        color: "bg-muted text-foreground border-border",
        icon: <XCircle className="h-3 w-3" aria-hidden="true" />,
    },
    failed: {
        label: "Extraction failed",
        color: "bg-cg-error-subtle text-cg-error-deep border-cg-error/30",
        icon: <AlertTriangle className="h-3 w-3" aria-hidden="true" />,
    },
};

const STATUS_BORDER: Record<string, string> = {
    approved: "var(--cg-sage)",
    review: "var(--cg-amber)",
    failed: "var(--cg-error)",
    rejected: "var(--muted-foreground)",
    processing: "var(--cg-slate)",
};

async function requestOcrDocuments(token: string, activeTab: string): Promise<OCRDocument[] | null> {
    const statusFilter = activeTab !== "all" ? `&status=${activeTab}` : "";
    const res = await fetch(
        `${API_BASE}/api/v1/professional/ocr/documents?limit=100${statusFilter}`,
        { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.items || [];
}

const FORM_TYPE_LABELS: Record<string, string> = {
    "FL-341": "Child custody and visitation order",
    "FL-311": "Child support information",
    "FL-312": "Spousal support declaration",
    "FL-150": "Income and expense declaration",
    "FL-342": "Child support attachment",
};

export default function OCRDocumentCenterPage() {
    const { token } = useProfessionalAuth();
    const [documents, setDocuments] = useState<OCRDocument[]>([]);
    const [reloadTick, setReloadTick] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");

    // Upload state
    const [isUploading, setIsUploading] = useState(false);
    const [uploadForm, setUploadForm] = useState({ fileUrl: "", filename: "", familyFileId: "" });
    const [showUploadForm, setShowUploadForm] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

    // Detail view
    const [selectedDoc, setSelectedDoc] = useState<OCRDocumentDetail | null>(null);
    const [showDetail, setShowDetail] = useState(false);

    // Loading is derived: true until the current status filter (and reload) has been fetched.
    const loadKey = `${activeTab}-${reloadTick}`;
    const isLoading = loadedKey !== loadKey;
    const fetchDocuments = () => setReloadTick((t) => t + 1);

    useEffect(() => {
        if (!token) return;
        let alive = true;
        requestOcrDocuments(token, activeTab)
            .then((items) => {
                if (alive && items) setDocuments(items);
            })
            .catch((err) => console.error("Error fetching OCR documents:", err))
            .finally(() => {
                if (alive) setLoadedKey(loadKey);
            });
        return () => {
            alive = false;
        };
    }, [token, activeTab, loadKey]);

    const handleUpload = async () => {
        if (!token || !uploadForm.fileUrl || !uploadForm.filename || !uploadForm.familyFileId) return;
        setIsUploading(true);
        setUploadError(null);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/ocr/upload`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    file_url: uploadForm.fileUrl,
                    original_filename: uploadForm.filename,
                    family_file_id: uploadForm.familyFileId,
                    mime_type: "application/pdf",
                }),
            });
            if (res.ok) {
                setShowUploadForm(false);
                setUploadForm({ fileUrl: "", filename: "", familyFileId: "" });
                fetchDocuments();
            } else {
                setUploadError("We couldn't start extraction for this court order. Check the family file ID and file URL, then try again.");
            }
        } catch (err) {
            console.error("Error uploading:", err);
            setUploadError("We couldn't reach the server. Check your connection and try again.");
        } finally {
            setIsUploading(false);
        }
    };

    const fetchDocumentDetail = async (docId: string) => {
        if (!token) return;
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/ocr/documents/${docId}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
                const data = await res.json();
                setSelectedDoc(data);
                setShowDetail(true);
            }
        } catch (err) {
            console.error("Error fetching detail:", err);
        }
    };

    const handleApprove = async (docId: string, caseNumber: string) => {
        if (!token) return;
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/ocr/documents/${docId}/approve`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ case_number: caseNumber }),
            });
            if (res.ok) {
                fetchDocuments();
                setShowDetail(false);
            }
        } catch (err) {
            console.error("Error approving:", err);
        }
    };

    const handleReject = async (docId: string, reason: string) => {
        if (!token) return;
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/ocr/documents/${docId}/reject`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ reason }),
            });
            if (res.ok) {
                fetchDocuments();
                setShowDetail(false);
            }
        } catch (err) {
            console.error("Error rejecting:", err);
        }
    };

    const filteredDocs = documents.filter(
        (d) =>
            !searchQuery ||
            d.original_filename.toLowerCase().includes(searchQuery.toLowerCase()) ||
            d.detected_form_type?.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const statusCounts = documents.reduce((acc, d) => {
        acc[d.extraction_status] = (acc[d.extraction_status] || 0) + 1;
        return acc;
    }, {} as Record<string, number>);

    return (
        <div className="space-y-6">
            {/* Back Link */}
            <Link
                href="/professional/documents"
                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to documents
            </Link>

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-serif text-foreground flex items-center gap-3">
                        <ScanLine className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                        Court order OCR
                    </h1>
                    <p className="text-muted-foreground mt-1">
                        Upload a court order and review the fields read from it before they are used.
                    </p>
                </div>
                <Button
                    onClick={() => setShowUploadForm(!showUploadForm)}
                    aria-expanded={showUploadForm}
                    aria-controls="ocr-upload-form"
                >
                    <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                    Upload court order
                </Button>
            </div>

            {/* Upload Form */}
            {showUploadForm && (
                <Card id="ocr-upload-form" className="border-cg-slate-tint bg-cg-slate-tint/50">
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <Upload className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                            Upload a court order
                        </CardTitle>
                        <CardDescription>
                            Supported California forms: FL-341, FL-311, FL-312, FL-150, FL-342
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="grid sm:grid-cols-3 gap-4">
                            <div>
                                <Label htmlFor="ocr-family-file-id" className="block mb-1.5">Family file ID</Label>
                                <Input
                                    id="ocr-family-file-id"
                                    placeholder="family-file-uuid"
                                    value={uploadForm.familyFileId}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                        setUploadForm((p) => ({ ...p, familyFileId: e.target.value }))
                                    }
                                />
                            </div>
                            <div>
                                <Label htmlFor="ocr-file-url" className="block mb-1.5">File URL</Label>
                                <Input
                                    id="ocr-file-url"
                                    type="url"
                                    placeholder="https://storage.example.com/order.pdf"
                                    value={uploadForm.fileUrl}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                        setUploadForm((p) => ({ ...p, fileUrl: e.target.value }))
                                    }
                                />
                            </div>
                            <div>
                                <Label htmlFor="ocr-filename" className="block mb-1.5">File name</Label>
                                <Input
                                    id="ocr-filename"
                                    placeholder="court-order.pdf"
                                    value={uploadForm.filename}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                        setUploadForm((p) => ({ ...p, filename: e.target.value }))
                                    }
                                />
                            </div>
                        </div>
                        {uploadError && (
                            <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-cg-error">
                                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {uploadError}
                            </p>
                        )}
                        <div className="flex justify-end gap-2 mt-4">
                            <Button variant="outline" onClick={() => setShowUploadForm(false)}>Cancel</Button>
                            <Button
                                onClick={handleUpload}
                                disabled={isUploading || !uploadForm.fileUrl || !uploadForm.filename || !uploadForm.familyFileId}
                            >
                                {isUploading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4 mr-2" aria-hidden="true" />}
                                {isUploading ? "Uploading…" : "Upload and extract fields"}
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Status Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3" role="group" aria-label="Filter by status">
                {Object.entries(STATUS_CONFIG).map(([key, config]) => (
                    <button
                        type="button"
                        key={key}
                        aria-pressed={activeTab === key}
                        className={`text-left rounded-[var(--portal-radius-md)] border border-border bg-card px-6 pt-4 pb-3 transition-colors hover:border-cg-slate/40 ${activeTab === key ? "ring-2 ring-cg-slate" : ""}`}
                        onClick={() => setActiveTab(activeTab === key ? "all" : key)}
                    >
                        <span className="flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                {config.icon}
                                <span className="text-sm font-medium text-muted-foreground">{config.label}</span>
                            </span>
                            <span className="text-lg font-bold">{statusCounts[key] || 0}</span>
                        </span>
                    </button>
                ))}
            </div>

            {/* Search */}
            <div className="space-y-1.5">
                <Label htmlFor="ocr-search">Search court orders</Label>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                        id="ocr-search"
                        type="search"
                        placeholder="File name or form type, for example FL-341"
                        className="pl-10"
                        value={searchQuery}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
                    />
                </div>
            </div>

            {/* Document List */}
            {isLoading ? (
                <div className="flex items-center justify-center py-12" role="status">
                    <Loader2 className="h-8 w-8 animate-spin text-cg-slate" aria-hidden="true" />
                    <span className="sr-only">Loading court orders…</span>
                </div>
            ) : filteredDocs.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <ScanLine className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                        <h3 className="text-lg font-medium text-foreground mb-2">
                            {searchQuery || activeTab !== "all" ? "No court orders match" : "No court orders uploaded"}
                        </h3>
                        <p className="text-muted-foreground mb-4">
                            {searchQuery || activeTab !== "all"
                                ? "Try a different search or status filter."
                                : "Court orders you upload appear here with the fields read from them, ready for review."}
                        </p>
                        {!searchQuery && activeTab === "all" && (
                            <Button onClick={() => setShowUploadForm(true)}>
                                <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                                Upload court order
                            </Button>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-3">
                    {filteredDocs.map((doc) => {
                        const statusInfo = STATUS_CONFIG[doc.extraction_status] || STATUS_CONFIG.pending;
                        return (
                            <button
                                type="button"
                                key={doc.id}
                                className="group block w-full text-left rounded-[var(--portal-radius-lg)] border border-border bg-card transition-colors hover:border-cg-slate/40 border-l-4"
                                style={{ borderLeftColor: STATUS_BORDER[doc.extraction_status] || "var(--border)" }}
                                onClick={() => fetchDocumentDetail(doc.id)}
                                aria-label={`Open ${doc.original_filename}, ${statusInfo.label}`}
                            >
                                <span className="block px-6 py-4">
                                    <span className="flex items-center justify-between">
                                        <span className="flex items-center gap-4">
                                            <FileText className="h-5 w-5 text-muted-foreground group-hover:text-cg-slate shrink-0" aria-hidden="true" />
                                            <span>
                                                <span className="block font-medium text-foreground">{doc.original_filename}</span>
                                                <span className="flex items-center gap-2 mt-1">
                                                    {doc.detected_form_type && (
                                                        <span className={badgeVariants({ variant: "outline", className: "text-xs" })}>
                                                            {doc.detected_form_type}
                                                            {FORM_TYPE_LABELS[doc.detected_form_type] && (
                                                                <span className="ml-1 text-muted-foreground">
                                                                    — {FORM_TYPE_LABELS[doc.detected_form_type]}
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                    {doc.created_at && (
                                                        <span className="text-sm text-muted-foreground">
                                                            {new Date(doc.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
                                                        </span>
                                                    )}
                                                </span>
                                            </span>
                                        </span>
                                        <span className={badgeVariants({ className: `${statusInfo.color} border flex items-center gap-1.5` })}>
                                            {statusInfo.icon}
                                            {statusInfo.label}
                                        </span>
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Detail dialog */}
            <Dialog open={showDetail && !!selectedDoc} onOpenChange={(open) => { if (!open) setShowDetail(false); }}>
                <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0 gap-0">
                    {selectedDoc && (
                        <OCRDetailPanel
                            key={selectedDoc.id}
                            doc={selectedDoc}
                            onApprove={handleApprove}
                            onReject={handleReject}
                            token={token}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}

// ---- OCR Detail Panel (rendered inside the detail Dialog) ----
function OCRDetailPanel({
    doc,
    onApprove,
    onReject,
    token,
}: {
    doc: OCRDocumentDetail;
    onApprove: (docId: string, caseNumber: string) => void;
    onReject: (docId: string, reason: string) => void;
    token: string | null;
}) {
    const [caseNumber, setCaseNumber] = useState("");
    const [rejectReason, setRejectReason] = useState("");
    const [showRejectForm, setShowRejectForm] = useState(false);
    const [corrections, setCorrections] = useState<Record<string, string>>({});
    const [isSavingCorrections, setIsSavingCorrections] = useState(false);

    const submitCorrections = async () => {
        if (!token || Object.keys(corrections).length === 0) return;
        setIsSavingCorrections(true);
        try {
            await fetch(`${API_BASE}/api/v1/professional/ocr/documents/${doc.id}/corrections`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify(corrections),
            });
            setCorrections({});
        } catch (err) {
            console.error("Error saving corrections:", err);
        } finally {
            setIsSavingCorrections(false);
        }
    };

    const confidenceColor = (score: number) => {
        if (score >= 0.85) return "text-cg-sage-dark bg-cg-sage-subtle";
        if (score >= 0.5) return "text-cg-amber-dark bg-cg-amber-subtle";
        return "text-cg-error-deep bg-cg-error-subtle";
    };

    const formatDateTime = (value: string | null) =>
        value
            ? new Date(value).toLocaleString("en-US", {
                month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
            })
            : "—";

    const fieldLabel = (field: string) => {
        const text = field.replace(/_/g, " ");
        return text.charAt(0).toUpperCase() + text.slice(1);
    };

    return (
        <>
            {/* Header */}
            <div className="p-6 pr-14 border-b border-border bg-background rounded-t-[var(--portal-radius-lg)]">
                <DialogHeader className="space-y-0 text-left">
                    <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                        <ScanLine className="h-5 w-5 text-cg-slate shrink-0" aria-hidden="true" />
                        {doc.original_filename}
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        Extracted fields and review actions for this court order.
                    </DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-3 mt-2 flex-wrap">
                    {doc.detected_form_type && (
                        <Badge variant="outline">{doc.detected_form_type}</Badge>
                    )}
                    {doc.detection_confidence !== null && (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${confidenceColor(doc.detection_confidence)}`}>
                            {(doc.detection_confidence * 100).toFixed(0)}% form-type confidence
                        </span>
                    )}
                    <Badge className={STATUS_CONFIG[doc.extraction_status]?.color || ""}>
                        {STATUS_CONFIG[doc.extraction_status]?.label || doc.extraction_status}
                    </Badge>
                </div>
            </div>

            {/* Body */}
            <div className="p-6 space-y-6">
                {/* Extraction Results */}
                {doc.extracted_data && Object.keys(doc.extracted_data).length > 0 ? (
                    <div>
                        <h3 className="text-sm font-semibold text-foreground mb-3">Extracted fields</h3>
                        <div className="border border-border rounded-xl overflow-hidden">
                            <table className="w-full">
                                <thead>
                                    <tr className="bg-background text-sm text-muted-foreground">
                                        <th scope="col" className="text-left px-4 py-2 font-medium">Field</th>
                                        <th scope="col" className="text-left px-4 py-2 font-medium">Value</th>
                                        <th scope="col" className="text-center px-4 py-2 font-medium">Confidence</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {Object.entries(doc.extracted_data).map(([field, value]) => {
                                        const confidence = doc.confidence_scores?.[field];
                                        const isLowConfidence = doc.low_confidence_fields?.includes(field);
                                        const labelId = `ocr-field-${doc.id}-${field}`;
                                        return (
                                            <tr key={field} className={isLowConfidence ? "bg-cg-amber-subtle/50" : ""}>
                                                <th scope="row" id={labelId} className="px-4 py-2.5 text-left text-sm font-medium text-foreground">
                                                    {isLowConfidence && (
                                                        <>
                                                            <AlertTriangle className="h-3 w-3 text-cg-amber inline mr-1.5" aria-hidden="true" />
                                                            <span className="sr-only">Low confidence: </span>
                                                        </>
                                                    )}
                                                    {fieldLabel(field)}
                                                </th>
                                                <td className="px-4 py-2.5 text-sm text-foreground">
                                                    {doc.extraction_status === "review" ? (
                                                        <Input
                                                            aria-labelledby={labelId}
                                                            className="text-sm"
                                                            defaultValue={String(value)}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                                                setCorrections((prev) => ({ ...prev, [field]: e.target.value }))
                                                            }
                                                        />
                                                    ) : (
                                                        String(value)
                                                    )}
                                                </td>
                                                <td className="px-4 py-2.5 text-center">
                                                    {confidence !== undefined && (
                                                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${confidenceColor(confidence)}`}>
                                                            {(confidence * 100).toFixed(0)}%
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : doc.extraction_status === "pending" || doc.extraction_status === "processing" ? (
                    <div className="text-center py-8" role="status">
                        <Loader2 className="h-10 w-10 mx-auto text-cg-slate animate-spin mb-3" aria-hidden="true" />
                        <p className="text-sm text-muted-foreground">
                            {doc.extraction_status === "pending"
                                ? "This document is queued for extraction."
                                : "Extracting fields from this document…"}
                        </p>
                    </div>
                ) : doc.processing_error ? (
                    <div className="bg-cg-error-subtle border border-cg-error/30 rounded-xl p-4" role="alert">
                        <p className="text-sm text-cg-error-deep font-medium">We couldn&apos;t extract fields from this document</p>
                        <p className="text-sm text-cg-error-deep mt-1">{doc.processing_error}</p>
                        <p className="text-sm text-cg-error-deep mt-1">Check that the file is a readable PDF of a supported form, then upload it again.</p>
                    </div>
                ) : null}

                {/* Rejection reason */}
                {doc.rejection_reason && (
                    <div className="bg-background border border-border rounded-xl p-4">
                        <p className="text-sm text-foreground font-medium">Reason for rejection</p>
                        <p className="text-sm text-muted-foreground mt-1">{doc.rejection_reason}</p>
                    </div>
                )}

                {/* Meta info */}
                <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                    <div className="bg-background rounded-lg p-3">
                        <dt className="text-sm text-muted-foreground">File size</dt>
                        <dd className="font-medium">{doc.file_size_bytes ? `${(doc.file_size_bytes / 1024).toFixed(0)} KB` : "—"}</dd>
                    </div>
                    <div className="bg-background rounded-lg p-3">
                        <dt className="text-sm text-muted-foreground">Type</dt>
                        <dd className="font-medium">{doc.mime_type}</dd>
                    </div>
                    <div className="bg-background rounded-lg p-3">
                        <dt className="text-sm text-muted-foreground">Uploaded</dt>
                        <dd className="font-medium">{formatDateTime(doc.created_at)}</dd>
                    </div>
                    <div className="bg-background rounded-lg p-3">
                        <dt className="text-sm text-muted-foreground">Processed</dt>
                        <dd className="font-medium">{formatDateTime(doc.processing_completed_at)}</dd>
                    </div>
                </dl>

                {/* Action buttons */}
                {doc.extraction_status === "review" && (
                    <div className="flex items-end gap-3 pt-4 border-t border-border flex-wrap">
                        {Object.keys(corrections).length > 0 && (
                            <Button
                                onClick={submitCorrections}
                                disabled={isSavingCorrections}
                                variant="outline"
                                className="text-cg-slate-dark"
                            >
                                {isSavingCorrections ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> : null}
                                Save {Object.keys(corrections).length} correction{Object.keys(corrections).length !== 1 ? "s" : ""}
                            </Button>
                        )}
                        <div className="flex-1" />
                        {showRejectForm ? (
                            <div className="flex items-end gap-2 flex-wrap">
                                <div className="space-y-1.5">
                                    <Label htmlFor={`ocr-reject-reason-${doc.id}`}>Reason for rejection</Label>
                                    <Input
                                        id={`ocr-reject-reason-${doc.id}`}
                                        placeholder="For example: wrong form or unreadable scan"
                                        className="w-64"
                                        value={rejectReason}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRejectReason(e.target.value)}
                                    />
                                </div>
                                <Button
                                    variant="destructive"
                                    onClick={() => onReject(doc.id, rejectReason)}
                                    disabled={!rejectReason}
                                >
                                    Reject document
                                </Button>
                                <Button variant="outline" onClick={() => setShowRejectForm(false)}>
                                    Keep reviewing
                                </Button>
                            </div>
                        ) : (
                            <>
                                <Button
                                    variant="outline"
                                    className="text-cg-error"
                                    onClick={() => setShowRejectForm(true)}
                                >
                                    <XCircle className="h-4 w-4 mr-2" aria-hidden="true" />
                                    Reject document
                                </Button>
                                <div className="flex items-end gap-2">
                                    <div className="space-y-1.5">
                                        <Label htmlFor={`ocr-case-number-${doc.id}`}>Case number</Label>
                                        <Input
                                            id={`ocr-case-number-${doc.id}`}
                                            className="w-40"
                                            value={caseNumber}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCaseNumber(e.target.value)}
                                        />
                                    </div>
                                    <Button
                                        onClick={() => onApprove(doc.id, caseNumber)}
                                        disabled={!caseNumber}
                                    >
                                        <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" />
                                        Approve and lock fields
                                    </Button>
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </>
    );
}
