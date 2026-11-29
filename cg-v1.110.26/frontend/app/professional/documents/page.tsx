"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
    FileText, Download, ScanLine, FolderOpen, Scale, FileCheck,
    Search, Upload, Loader2, RefreshCw, Eye, Hash,
    MoreVertical, Trash2, FilePlus, X,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem,
    DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { useProfessionalAuth } from "../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const DOC_TYPES = [
    { value: "all", label: "All documents", icon: <FolderOpen className="h-4 w-4" aria-hidden="true" /> },
    { value: "court_order", label: "Court orders", icon: <Scale className="h-4 w-4" aria-hidden="true" /> },
    { value: "parenting_plan", label: "Parenting plans", icon: <FileCheck className="h-4 w-4" aria-hidden="true" /> },
    { value: "agreement", label: "Agreements", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
    { value: "evidence", label: "Evidence", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
    { value: "financial", label: "Financial", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
    { value: "other", label: "Other", icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
];

async function requestDocs(token: string, typeFilter: string): Promise<Doc[] | null> {
    const params = new URLSearchParams({ limit: "200" });
    if (typeFilter !== "all") params.set("document_type", typeFilter);
    const res = await fetch(`${API_BASE}/api/v1/professional/documents?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : data.items || [];
}

interface Doc {
    id: string;
    family_file_id?: string;
    family_file_number?: string;
    document_type: string;
    title: string;
    filename: string;
    file_size_bytes?: number;
    sha256_hash?: string;
    uploaded_at: string;
    uploaded_by_name?: string;
    ocr_processed?: boolean;
    url?: string;
}

export default function ProfessionalDocumentsPage() {
    const { token } = useProfessionalAuth();
    const { toast } = useToast();
    const [docs, setDocs] = useState<Doc[]>([]);
    const [reloadTick, setReloadTick] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [typeFilter, setTypeFilter] = useState("all");
    const [showUpload, setShowUpload] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [uploadMeta, setUploadMeta] = useState({ document_type: "other", title: "" });
    const [uploadFile, setUploadFile] = useState<File | null>(null);

    // Loading is derived: true until the current filter (and reload) has been fetched.
    const loadKey = `${typeFilter}-${reloadTick}`;
    const isLoading = loadedKey !== loadKey;
    const fetchDocs = () => setReloadTick((t) => t + 1);

    useEffect(() => {
        if (!token) return;
        let alive = true;
        requestDocs(token, typeFilter)
            .then((data) => {
                if (alive && data) setDocs(data);
            })
            .catch((e) => console.error("Error fetching documents:", e))
            .finally(() => {
                if (alive) setLoadedKey(loadKey);
            });
        return () => {
            alive = false;
        };
    }, [token, typeFilter, loadKey]);

    const handleUpload = async () => {
        if (!token || !uploadFile) return;
        setUploading(true);
        try {
            const form = new FormData();
            form.append("file", uploadFile);
            form.append("document_type", uploadMeta.document_type);
            form.append("title", uploadMeta.title || uploadFile.name);
            const res = await fetch(`${API_BASE}/api/v1/professional/documents`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: form,
            });
            if (!res.ok) throw new Error("upload");
            toast({ title: "Document uploaded", description: `${uploadFile.name} added to your library.` });
            setShowUpload(false);
            setUploadFile(null);
            setUploadMeta({ document_type: "other", title: "" });
            fetchDocs();
        } catch {
            toast({
                title: "We couldn't upload this document",
                description: "Check the file type and size, then try again.",
                variant: "destructive",
            });
        } finally {
            setUploading(false);
        }
    };

    const handleDelete = async (docId: string, title: string) => {
        if (!token || !confirm(`Delete "${title}"?`)) return;
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/documents/${docId}`, {
                method: "DELETE", headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
                setDocs((prev) => prev.filter((d) => d.id !== docId));
                toast({ title: "Document deleted" });
            } else {
                throw new Error("delete");
            }
        } catch {
            toast({
                title: "We couldn't delete this document",
                description: "Try again. If it keeps happening, contact support.",
                variant: "destructive",
            });
        }
    };

    const handleBatchExport = async () => {
        if (!token) return;
        // Send the JWT in the Authorization header, not the URL. A token in the
        // query string leaks into browser history, Referer, and access logs.
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/documents/export`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) throw new Error("export");
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const disposition = res.headers.get("Content-Disposition") || "";
            const match = disposition.match(/filename="?([^"]+)"?/i);
            const a = document.createElement("a");
            a.href = url;
            a.download = match?.[1] || "documents-export.zip";
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch {
            toast({
                title: "We couldn't export your documents",
                description: "Check your connection and try again.",
                variant: "destructive",
            });
        }
    };

    const filtered = docs.filter((d) =>
        !searchQuery ||
        d.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        d.filename?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        d.family_file_number?.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const typeCounts = DOC_TYPES.reduce((acc, t) => {
        acc[t.value] = t.value === "all" ? docs.length : docs.filter((d) => d.document_type === t.value).length;
        return acc;
    }, {} as Record<string, number>);

    const formatBytes = (b?: number) => {
        if (!b) return "-";
        if (b < 1024) return `${b} B`;
        if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
        return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    };

    return (
        <div className="space-y-6">

            {/* Header */}
            <div className="rounded-2xl bg-card px-8 py-8 border border-border">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-5">
                        <FileText className="h-8 w-8 text-cg-sage shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <div>
                            <h1 className="font-serif text-3xl lg:text-4xl text-foreground leading-tight tracking-tight">
                                Document library
                            </h1>
                            <p className="font-sans text-base text-muted-foreground mt-2">
                                Court orders, agreements and evidence for all of your cases.
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <Button aria-label="Refresh documents" variant="outline" size="icon" onClick={fetchDocs} className="font-sans">
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button variant="outline" onClick={handleBatchExport} className="font-sans">
                            <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                            Export all documents
                        </Button>
                        <Link
                            href="/professional/documents/ocr"
                            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-[var(--portal-radius-md)] border-2 border-[var(--portal-border)] text-base font-medium font-sans hover:bg-[var(--portal-surface)] transition-colors"
                        >
                            <ScanLine className="h-4 w-4" aria-hidden="true" />
                            Scan a court order
                        </Link>
                        <Button onClick={() => setShowUpload(true)} className="font-sans font-semibold">
                            <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                            Upload document
                        </Button>
                    </div>
                </div>
            </div>

            {/* Type filter pills */}
            <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Filter by document type">
                {DOC_TYPES.map((t) => (
                    <button
                        type="button"
                        key={t.value}
                        onClick={() => setTypeFilter(t.value)}
                        aria-pressed={typeFilter === t.value}
                        className={`flex items-center gap-1.5 px-3 min-h-11 rounded-full font-sans text-sm border transition-colors ${typeFilter === t.value
                            ? "bg-cg-sage text-white border-cg-sage font-semibold"
                            : "bg-card text-foreground border-border hover:border-cg-sage/40"
                            }`}
                    >
                        {t.icon}
                        {t.label}
                        <span className={`font-mono text-xs font-bold ${typeFilter === t.value ? "text-white" : "text-muted-foreground"}`}>
                            {typeCounts[t.value] ?? 0}
                        </span>
                    </button>
                ))}
            </div>

            {/* Search */}
            <div className="max-w-sm space-y-1.5">
                <Label htmlFor="documents-search">Search documents</Label>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                        id="documents-search"
                        type="search"
                        placeholder="Title, file name or case number"
                        className="pl-9 pr-11 border-border"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => setSearchQuery("")}
                            className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center justify-center h-11 w-11"
                        >
                            <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>

            {/* Document Grid */}
            {isLoading ? (
                <div className="space-y-2" role="status" aria-busy="true">
                    <span className="sr-only">Loading your documents…</span>
                    {[1, 2, 3, 4].map((i) => <div key={i} className="h-16 bg-muted rounded-xl animate-pulse" />)}
                </div>
            ) : filtered.length === 0 ? (
                <Card className="border-dashed border-border bg-background">
                    <CardContent className="py-16 text-center">
                        <FilePlus className="h-10 w-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                        <p className="font-sans text-muted-foreground mb-4">
                            {searchQuery
                                ? `No documents match "${searchQuery}". Try a different title, file name or case number.`
                                : "No documents yet. Court orders, agreements and evidence you upload will appear here."}
                        </p>
                        <Button onClick={() => setShowUpload(true)} className="font-sans font-semibold">
                            <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                            Upload a document
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <Card className="border border-border overflow-hidden bg-card">
                    <table className="w-full text-sm">
                        <caption className="sr-only">
                            {filtered.length} document{filtered.length !== 1 ? "s" : ""}
                        </caption>
                        <thead className="bg-background border-b border-border">
                            <tr>
                                <th scope="col" className="text-left px-4 py-3 text-foreground font-semibold">Title</th>
                                <th scope="col" className="text-left px-4 py-3 text-foreground font-semibold hidden md:table-cell">Type</th>
                                <th scope="col" className="text-left px-4 py-3 text-foreground font-semibold hidden lg:table-cell">Case</th>
                                <th scope="col" className="text-left px-4 py-3 text-foreground font-semibold hidden lg:table-cell">Size</th>
                                <th scope="col" className="text-left px-4 py-3 text-foreground font-semibold hidden xl:table-cell">Uploaded</th>
                                <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {filtered.map((doc) => (
                                <tr key={doc.id} className="hover:bg-background transition-colors group">
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <FileText className="h-4 w-4 text-foreground shrink-0" aria-hidden="true" />
                                            <div className="min-w-0">
                                                <p className="font-semibold text-foreground truncate">{doc.title || doc.filename}</p>
                                                {doc.sha256_hash && (
                                                    <div className="flex items-center gap-1 mt-0.5" title={`SHA-256 ${doc.sha256_hash}`}>
                                                        <Hash className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                                        <span className="text-xs text-muted-foreground font-mono">
                                                            <span className="sr-only">SHA-256 </span>{doc.sha256_hash.slice(0, 12)}…
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3 hidden md:table-cell">
                                        <Badge variant="outline" className="text-xs capitalize">
                                            {(doc.document_type || "other").replace(/_/g, " ")}
                                        </Badge>
                                    </td>
                                    <td className="px-4 py-3 hidden lg:table-cell">
                                        {doc.family_file_id ? (
                                            <Link
                                                href={`/professional/cases/${doc.family_file_id}`}
                                                className="text-cg-slate hover:underline text-sm"
                                            >
                                                {doc.family_file_number || doc.family_file_id.slice(0, 8)}
                                            </Link>
                                        ) : (
                                            <span className="text-muted-foreground text-sm">—</span>
                                        )}
                                    </td>
                                    <td className="px-4 py-3 hidden lg:table-cell text-muted-foreground">
                                        {formatBytes(doc.file_size_bytes)}
                                    </td>
                                    <td className="px-4 py-3 hidden xl:table-cell text-muted-foreground">
                                        {new Date(doc.uploaded_at).toLocaleDateString("en-US", {
                                            month: "long", day: "numeric", year: "numeric",
                                        })}
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button aria-label={`Actions for ${doc.title || doc.filename}`} variant="ghost" size="icon">
                                                    <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                                {doc.url && (
                                                    <DropdownMenuItem asChild>
                                                        <a href={doc.url} target="_blank" rel="noopener noreferrer">
                                                            <Eye className="h-4 w-4 mr-2" aria-hidden="true" />
                                                            View document
                                                        </a>
                                                    </DropdownMenuItem>
                                                )}
                                                {doc.url && (
                                                    <DropdownMenuItem asChild>
                                                        <a href={doc.url} download={doc.filename}>
                                                            <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                                                            Download document
                                                        </a>
                                                    </DropdownMenuItem>
                                                )}
                                                {doc.family_file_id && (
                                                    <DropdownMenuItem asChild>
                                                        <Link href={`/professional/cases/${doc.family_file_id}`}>
                                                            <FolderOpen className="h-4 w-4 mr-2" aria-hidden="true" />
                                                            Open case
                                                        </Link>
                                                    </DropdownMenuItem>
                                                )}
                                                <DropdownMenuSeparator />
                                                <DropdownMenuItem
                                                    className="text-cg-error"
                                                    onClick={() => handleDelete(doc.id, doc.title || doc.filename)}
                                                >
                                                    <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                                                    Delete document
                                                </DropdownMenuItem>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Card>
            )}

            {/* Upload Dialog */}
            <Dialog open={showUpload} onOpenChange={setShowUpload}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Upload className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                            Upload document
                        </DialogTitle>
                        <DialogDescription>
                            Upload a PDF, image, or document to your library.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="upload-document-type">Document type</Label>
                            <Select
                                value={uploadMeta.document_type}
                                onValueChange={(v) => setUploadMeta((p) => ({ ...p, document_type: v }))}
                            >
                                <SelectTrigger id="upload-document-type">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {DOC_TYPES.filter((t) => t.value !== "all").map((t) => (
                                        <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="upload-document-title">Title (optional)</Label>
                            <Input
                                id="upload-document-title"
                                placeholder="Uses the file name if left blank"
                                value={uploadMeta.title}
                                onChange={(e) => setUploadMeta((p) => ({ ...p, title: e.target.value }))}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <span className="text-sm font-semibold" id="upload-document-file-label">File (required)</span>
                            <label
                                htmlFor="upload-document-file"
                                className={`block border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-cg-sage ${uploadFile ? "border-cg-slate/40 bg-cg-slate-tint" : "border-border hover:border-cg-slate/40"
                                    }`}
                            >
                                {uploadFile ? (
                                    <span className="flex items-center justify-center gap-2 text-cg-slate-dark">
                                        <FileText className="h-5 w-5" aria-hidden="true" />
                                        <span className="font-medium">{uploadFile.name}</span>
                                        <span className="text-sm">({formatBytes(uploadFile.size)})</span>
                                    </span>
                                ) : (
                                    <span className="block text-muted-foreground">
                                        <Upload className="h-8 w-8 mx-auto mb-2" aria-hidden="true" />
                                        <span className="block text-sm">Choose a file</span>
                                        <span className="block text-sm mt-1">PDF, DOCX, PNG or JPG, up to 50 MB</span>
                                    </span>
                                )}
                                <input
                                    id="upload-document-file"
                                    aria-labelledby="upload-document-file-label"
                                    type="file"
                                    className="sr-only"
                                    accept=".pdf,.docx,.doc,.png,.jpg,.jpeg"
                                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                                />
                            </label>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setShowUpload(false)} disabled={uploading}>
                            Cancel
                        </Button>
                        <Button
                            onClick={handleUpload}
                            disabled={!uploadFile || uploading}
                            className="gap-2"
                        >
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
                            {uploading ? "Uploading…" : "Upload document"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

        </div>
    );
}
