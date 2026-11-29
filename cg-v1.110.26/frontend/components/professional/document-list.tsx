"use client";

import { useState, useEffect } from "react";
import {
    FileText,
    Search,
    Filter,
    Download,
    Eye,
    Scale,
    Video,
    FileWarning,
    MoreVertical,
    Calendar,
    Upload,
    Loader2,
    type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

interface ProfessionalDocument {
    id: string;
    title: string;
    type: string;
    status: string;
    created_at: string;
    family_file_id: string;
    file_url: string;
    description?: string;
}

const DOC_TYPE_CONFIG: Record<
    string,
    { label: string; icon: LucideIcon; iconClass: string; barClass: string; badgeClass: string }
> = {
    agreement: { label: "Agreement", icon: FileText, iconClass: "text-cg-slate", barClass: "bg-cg-slate", badgeClass: "text-cg-slate-dark bg-cg-slate-subtle border-cg-slate-subtle" },
    quick_accord: { label: "QuickAccord", icon: Scale, iconClass: "text-cg-amber", barClass: "bg-cg-amber", badgeClass: "text-cg-amber-dark bg-cg-amber-subtle border-cg-amber-tint" },
    report: { label: "Report", icon: Scale, iconClass: "text-cg-sage", barClass: "bg-cg-sage", badgeClass: "text-cg-sage-deep bg-cg-sage-subtle border-cg-sage-tint" },
    recording: { label: "Recording", icon: Video, iconClass: "text-cg-slate", barClass: "bg-cg-slate", badgeClass: "text-cg-slate-dark bg-cg-slate-tint border-cg-slate-tint" },
    attachment: { label: "Evidence", icon: FileWarning, iconClass: "text-cg-slate", barClass: "bg-cg-slate-dark", badgeClass: "text-cg-slate-dark bg-cg-slate-tint border-cg-slate-tint" },
    court_order: { label: "Court order", icon: Scale, iconClass: "text-cg-slate", barClass: "bg-cg-slate", badgeClass: "text-cg-slate-dark bg-cg-slate-tint border-cg-slate-tint" },
};

const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return "Date not recorded";
    return d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
    });
};

export function DocumentList({
    familyFileId,
    token
}: {
    familyFileId?: string;
    token: string
}) {
    const [documents, setDocuments] = useState<ProfessionalDocument[]>([]);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [typeFilter, setTypeFilter] = useState("all");
    // Bumped to refetch the list after an upload.
    const [reloadCount, setReloadCount] = useState(0);
    const { toast } = useToast();

    const requestKey = JSON.stringify([familyFileId ?? "", typeFilter, searchQuery, reloadCount]);
    const isLoading = loadedKey !== requestKey;

    // One debounced fetch for every change of case, filter, search or reload.
    // (Previously two effects both fetched on mount and on token changes.)
    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            const params = new URLSearchParams();
            if (familyFileId) params.append("family_file_id", familyFileId);
            if (typeFilter !== "all") params.append("doc_type", typeFilter);
            if (searchQuery) params.append("search", searchQuery);

            fetch(
                `${process.env.NEXT_PUBLIC_API_URL}/api/v1/professional/documents?${params.toString()}`,
                { headers: { Authorization: `Bearer ${token}` } }
            )
                .then(async (response) => {
                    if (!response.ok) return;
                    const data: { items?: ProfessionalDocument[] } = await response.json();
                    if (!cancelled) setDocuments(data.items || []);
                })
                .catch((error) => console.error("Error fetching documents:", error))
                .finally(() => {
                    if (!cancelled) setLoadedKey(requestKey);
                });
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [familyFileId, typeFilter, searchQuery, reloadCount, token, requestKey]);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !token || !familyFileId) return;

        setIsUploading(true);
        const formData = new FormData();
        formData.append("file", file);
        formData.append("family_file_id", familyFileId);
        formData.append("document_type", "court_order"); // Defaulting to court order based on button label

        try {
            const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/professional/ocr/upload`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                },
                body: formData,
            });

            if (response.ok) {
                toast({
                    title: "Court order uploaded",
                    description: "It is queued for processing and will appear in this list.",
                });
                // Refresh list
                setReloadCount((c) => c + 1);
            } else {
                throw new Error("Upload failed");
            }
        } catch (error) {
            console.error("Upload error:", error);
            toast({
                title: "We couldn't upload this court order",
                description: "Check the file is a PDF or image and try again.",
                variant: "destructive",
            });
        } finally {
            setIsUploading(false);
            // Reset input
            e.target.value = "";
        }
    };

    const handleAction = (doc: ProfessionalDocument, action: 'view' | 'download') => {
        if (!doc.file_url) {
            toast({
                title: "This file isn't available",
                description: "The document has no file attached. Ask the uploader to add it again.",
                variant: "destructive",
            });
            return;
        }

        // Construct full URL if relative
        const url = doc.file_url.startsWith("http")
            ? doc.file_url
            : `${process.env.NEXT_PUBLIC_API_URL}${doc.file_url}`;

        if (action === 'view') {
            window.open(url, '_blank', 'noopener,noreferrer');
        } else {
            // Force download by creating a temporary link
            const link = document.createElement('a');
            link.href = url;
            link.download = `${doc.title}.${doc.type === 'recording' ? 'mp4' : 'pdf'}`; // Simple extension guess
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    };

    const hasFilters = searchQuery !== "" || typeFilter !== "all";

    return (
        <div className="space-y-6">
            {/* Filters */}
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                <div className="flex-1 space-y-1.5">
                    <label htmlFor="document-search" className="text-sm font-medium text-foreground">
                        Search documents
                    </label>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <Input
                            id="document-search"
                            type="search"
                            placeholder="Title or description"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="pl-9 h-11 border-border"
                        />
                    </div>
                </div>
                <div className="space-y-1.5">
                    <label id="document-type-label" htmlFor="document-type" className="text-sm font-medium text-foreground">
                        Document type
                    </label>
                    <Select value={typeFilter} onValueChange={setTypeFilter}>
                        <SelectTrigger
                            id="document-type"
                            aria-labelledby="document-type-label"
                            className="w-full sm:w-48 h-11 border-border"
                        >
                            <Filter className="h-4 w-4 mr-2 text-muted-foreground" aria-hidden="true" />
                            <SelectValue placeholder="All types" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All types</SelectItem>
                            <SelectItem value="agreement">Agreements</SelectItem>
                            <SelectItem value="quick_accord">QuickAccords</SelectItem>
                            <SelectItem value="report">Reports</SelectItem>
                            <SelectItem value="recording">Recordings</SelectItem>
                            <SelectItem value="attachment">Evidence</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="flex items-center gap-2">
                    <input
                        type="file"
                        id="court-order-upload"
                        className="hidden"
                        accept=".pdf,.png,.jpg,.jpeg"
                        onChange={handleFileUpload}
                        disabled={isUploading}
                        tabIndex={-1}
                        aria-hidden="true"
                    />
                    <Button
                        onClick={() => document.getElementById('court-order-upload')?.click()}
                        disabled={isUploading}
                        variant="secondary"
                        className="whitespace-nowrap"
                    >
                        {isUploading ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                        ) : (
                            <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                        )}
                        {isUploading ? "Uploading court order…" : "Upload court order"}
                    </Button>
                </div>
            </div>

            {/* Grid view */}
            {isLoading ? (
                <div className="flex items-center justify-center gap-3 py-12 text-sm text-muted-foreground" role="status">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
                    Loading documents…
                </div>
            ) : documents.length > 0 ? (
                <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {documents.map((doc) => {
                        const config = DOC_TYPE_CONFIG[doc.type] || DOC_TYPE_CONFIG.agreement;
                        const Icon = config.icon;
                        return (
                            <li key={doc.id}>
                            <Card className="group h-full transition-colors hover:border-cg-sage/30 border-border overflow-hidden">
                                <div className={`h-1.5 w-full ${config.barClass}`} aria-hidden="true" />
                                <CardContent className="p-4">
                                    <div className="flex items-start justify-between gap-3 mb-3">
                                        <Icon className={`h-5 w-5 mt-2 ${config.iconClass}`} aria-hidden="true" />
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button
                                                    aria-label={`Actions for ${doc.title}`}
                                                    variant="ghost"
                                                    size="icon"
                                                    className="text-muted-foreground"
                                                >
                                                    <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                                <DropdownMenuItem onClick={() => handleAction(doc, 'view')}>
                                                    <Eye className="h-4 w-4 mr-2" aria-hidden="true" />
                                                    View document
                                                </DropdownMenuItem>
                                                <DropdownMenuItem onClick={() => handleAction(doc, 'download')}>
                                                    <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                                                    Download document
                                                </DropdownMenuItem>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </div>

                                    <div>
                                        <h3 className="font-semibold text-foreground line-clamp-1 mb-1" title={doc.title}>
                                            {doc.title}
                                        </h3>
                                        <p className="text-sm text-muted-foreground line-clamp-2 mb-4 min-h-10">
                                            {doc.description || "No description."}
                                        </p>

                                        <div className="flex items-center justify-between mt-auto pt-3 border-t border-border">
                                            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                                <Calendar className="h-3 w-3" aria-hidden="true" />
                                                <span className="sr-only">Added </span>
                                                {formatDate(doc.created_at)}
                                            </div>
                                            <Badge variant="outline" className={`text-xs px-1.5 py-0 font-semibold ${config.badgeClass}`}>
                                                {config.label}
                                            </Badge>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <div className="text-center py-20 bg-muted rounded-2xl border-2 border-dashed border-border">
                    <FileText className="h-10 w-10 text-muted-foreground/50 mx-auto mb-4" aria-hidden="true" />
                    <h3 className="text-lg font-semibold text-foreground">
                        {hasFilters ? "No documents match these filters" : "No documents yet"}
                    </h3>
                    <p className="text-muted-foreground max-w-sm mx-auto mt-2">
                        {hasFilters
                            ? "Change the search or document type to see more documents."
                            : "Agreements, reports, recordings and court orders for this case appear here."}
                    </p>
                    {hasFilters && (
                        <Button
                            variant="outline"
                            className="mt-4"
                            onClick={() => {
                                setSearchQuery("");
                                setTypeFilter("all");
                            }}
                        >
                            Clear search and filter
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}
