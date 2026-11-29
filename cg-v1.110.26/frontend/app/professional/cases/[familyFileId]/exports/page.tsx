"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Download,
  FileText,
  RefreshCw,
  Calendar,
  MessageSquare,
  DollarSign,
  Clock,
  CheckCircle2,
  Loader2,
  Shield,
  Scale,
  ArrowRightLeft,
  FileCheck,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useProfessionalAuth } from "../../../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ExportTemplate {
  id: string;
  name: string;
  description: string;
  sections: string[];
  icon: string;
}

interface ExportHistory {
  id: string;
  export_type: string;
  created_at: string;
  status: "pending" | "processing" | "completed" | "failed";
  download_url?: string;
  file_size?: number;
  sections_included: string[];
  date_range?: {
    start: string;
    end: string;
  };
  integrity_hash?: string;
}

const EXPORT_TEMPLATES: ExportTemplate[] = [
  {
    id: "full_case",
    name: "Full case package",
    description: "The complete case record, prepared for court submission",
    sections: ["messages", "schedule", "exchanges", "financials", "compliance", "agreements"],
    icon: "scale",
  },
  {
    id: "communication_log",
    name: "Communication log",
    description: "All parent-to-parent messages with ARIA interventions",
    sections: ["messages", "interventions"],
    icon: "message",
  },
  {
    id: "custody_schedule",
    name: "Custody schedule report",
    description: "Handoff history, custody time and schedule compliance",
    sections: ["schedule", "exchanges", "compliance"],
    icon: "calendar",
  },
  {
    id: "financial_summary",
    name: "Financial summary",
    description: "ClearFund shared expenses, obligations and payment history",
    sections: ["financials", "obligations"],
    icon: "dollar",
  },
  {
    id: "compliance_report",
    name: "Compliance report",
    description: "Agreement adherence metrics and recorded deviations",
    sections: ["compliance", "exchanges", "financials"],
    icon: "shield",
  },
];

const SECTION_OPTIONS = [
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "schedule", label: "Schedule", icon: Calendar },
  { id: "exchanges", label: "Handoffs", icon: ArrowRightLeft },
  { id: "financials", label: "ClearFund", icon: DollarSign },
  { id: "compliance", label: "Compliance", icon: Shield },
  { id: "agreements", label: "Agreements", icon: FileText },
  { id: "interventions", label: "ARIA interventions", icon: AlertCircle },
];

export default function ExportsPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const { toast } = useToast();
  const familyFileId = params.familyFileId as string;

  const [history, setHistory] = useState<ExportHistory[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showCustomDialog, setShowCustomDialog] = useState(false);
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState("30");

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchHistory = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}`;

    return fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/exports`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        if (response.ok) {
          const data = await response.json();
          setHistory(data.items || []);
        }
      })
      .catch((error) => {
        console.error("Error fetching export history:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const generateExport = async (templateId: string, sections?: string[]) => {
    if (!token || !familyFileId) return;

    setIsGenerating(true);
    try {
      const template = EXPORT_TEMPLATES.find((t) => t.id === templateId);
      const exportSections = sections || template?.sections || [];

      const response = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/exports`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            export_type: templateId,
            sections: exportSections,
            date_range_days: parseInt(dateRange),
          }),
        }
      );

      if (response.ok) {
        toast({
          title: "Export started.",
          description: "It appears in the export history when it is ready to download.",
        });
        fetchHistory();
        setShowCustomDialog(false);
      } else {
        throw new Error("Failed to generate export");
      }
    } catch {
      toast({
        title: "We couldn't start this export.",
        description: "Try again in a moment. If it keeps failing, refresh the page.",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadExport = (downloadUrl: string) => {
    window.open(downloadUrl, "_blank", "noopener,noreferrer");
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  const getTemplateIcon = (iconName: string) => {
    switch (iconName) {
      case "scale":
        return <Scale className="h-6 w-6" aria-hidden="true" />;
      case "message":
        return <MessageSquare className="h-6 w-6" aria-hidden="true" />;
      case "calendar":
        return <Calendar className="h-6 w-6" aria-hidden="true" />;
      case "dollar":
        return <DollarSign className="h-6 w-6" aria-hidden="true" />;
      case "shield":
        return <Shield className="h-6 w-6" aria-hidden="true" />;
      default:
        return <FileText className="h-6 w-6" aria-hidden="true" />;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "completed":
        return (
          <Badge className="bg-cg-sage-subtle text-cg-sage-dark">
            <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
            Ready
          </Badge>
        );
      case "processing":
        return (
          <Badge className="bg-cg-slate-subtle text-cg-slate-dark">
            <Loader2 className="h-3 w-3 mr-1 animate-spin" aria-hidden="true" />
            Processing
          </Badge>
        );
      case "pending":
        return (
          <Badge className="bg-cg-amber-subtle text-cg-amber-dark">
            <Clock className="h-3 w-3 mr-1" aria-hidden="true" />
            Pending
          </Badge>
        );
      case "failed":
        return (
          <Badge className="bg-cg-error-subtle text-cg-error-dark">
            <AlertCircle className="h-3 w-3 mr-1" aria-hidden="true" />
            Failed
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const toggleSection = (sectionId: string) => {
    setSelectedSections((prev) =>
      prev.includes(sectionId)
        ? prev.filter((s) => s !== sectionId)
        : [...prev, sectionId]
    );
  };

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case file
      </Link>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
            <Download className="h-6 w-6 text-slate-600" aria-hidden="true" />
            Case exports
          </h1>
          <p className="text-muted-foreground mt-1">
            Generate court-ready exports of this case record.
          </p>
        </div>
        <Button variant="outline" onClick={fetchHistory}>
          <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
          Refresh export history
        </Button>
      </div>

      {/* Export Templates */}
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Export templates</h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {EXPORT_TEMPLATES.map((template) => (
            <Card key={template.id}>
              <CardContent className="pt-6">
                <div className="flex items-start gap-4">
                  <span className="text-slate-600 shrink-0">
                    {getTemplateIcon(template.icon)}
                  </span>
                  <div className="flex-1">
                    <h3 className="font-semibold">{template.name}</h3>
                    <p className="text-sm text-muted-foreground mt-1">{template.description}</p>
                    <div className="flex flex-wrap gap-1 mt-3">
                      {template.sections.slice(0, 3).map((section) => (
                        <Badge key={section} variant="outline" className="text-xs capitalize">
                          {section}
                        </Badge>
                      ))}
                      {template.sections.length > 3 && (
                        <Badge variant="outline" className="text-xs">
                          {template.sections.length - 3} more
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <Button
                  className="w-full mt-4"
                  onClick={() => generateExport(template.id)}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4 mr-2" aria-hidden="true" />
                  )}
                  Generate {template.name.toLowerCase()}
                </Button>
              </CardContent>
            </Card>
          ))}

          {/* Custom Export Card */}
          <Card className="border-dashed">
            <CardContent className="pt-6">
              <div className="flex items-start gap-4">
                <FileCheck className="h-6 w-6 text-cg-slate shrink-0" aria-hidden="true" />
                <div className="flex-1">
                  <h3 className="font-semibold">Custom export</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Choose the sections and date range to include.
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                className="w-full mt-4"
                onClick={() => {
                  setSelectedSections([]);
                  setShowCustomDialog(true);
                }}
              >
                <FileCheck className="h-4 w-4 mr-2" aria-hidden="true" />
                Build a custom export
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Export History */}
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Export history</h2>
        {isLoading ? (
          <div className="flex items-center justify-center gap-3 py-12" role="status">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
            <span className="text-sm text-muted-foreground">Loading export history…</span>
          </div>
        ) : history.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Download className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
              <h3 className="text-lg font-medium text-foreground mb-2">No exports yet</h3>
              <p className="text-muted-foreground">
                Exports you generate for this case appear here. Choose a template above to generate the first one.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollArea className="max-h-[400px]">
                <div className="divide-y">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-4 hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-4">
                        <FileText className="h-5 w-5 text-slate-600 shrink-0" aria-hidden="true" />
                        <div>
                          <p className="font-medium capitalize">
                            {item.export_type.replace(/_/g, " ")}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <time dateTime={item.created_at} className="text-xs text-muted-foreground">
                              {formatDate(item.created_at)}
                            </time>
                            {item.file_size && (
                              <>
                                <span className="text-muted-foreground" aria-hidden="true">•</span>
                                <span className="text-xs text-muted-foreground">
                                  {formatFileSize(item.file_size)}
                                </span>
                              </>
                            )}
                          </div>
                          {item.sections_included && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {item.sections_included.slice(0, 4).map((section) => (
                                <Badge key={section} variant="outline" className="text-xs capitalize">
                                  {section}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {getStatusBadge(item.status)}
                        {item.status === "completed" && item.download_url && (
                          <Button
                            onClick={() => downloadExport(item.download_url!)}
                            aria-label={`Download ${item.export_type.replace(/_/g, " ")} export from ${formatDate(item.created_at)}`}
                          >
                            <Download className="h-4 w-4 mr-1" aria-hidden="true" />
                            Download export
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Integrity Notice */}
      <Card className="bg-cg-slate-subtle border-cg-slate-tint">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <Shield className="h-5 w-5 text-cg-slate mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-medium text-foreground">What each export contains</h2>
              <p className="text-sm text-foreground mt-1">
                Each export is a PDF record of the selected sections, with a timestamp and a
                SHA-256 hash that verifies the file has not changed since it was generated.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Custom Export Dialog */}
      <Dialog open={showCustomDialog} onOpenChange={setShowCustomDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Custom export</DialogTitle>
            <DialogDescription>
              Choose a date range and the sections to include in the export.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="custom-export-range" className="text-sm">Date range</Label>
              <Select value={dateRange} onValueChange={setDateRange}>
                <SelectTrigger id="custom-export-range">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Last 7 days</SelectItem>
                  <SelectItem value="30">Last 30 days</SelectItem>
                  <SelectItem value="90">Last 90 days</SelectItem>
                  <SelectItem value="180">Last 6 months</SelectItem>
                  <SelectItem value="365">Last year</SelectItem>
                  <SelectItem value="0">All time</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2" role="group" aria-labelledby="custom-export-sections">
              <p id="custom-export-sections" className="text-sm font-medium">Sections to include</p>
              <div className="grid grid-cols-2 gap-2">
                {SECTION_OPTIONS.map((section) => {
                  const Icon = section.icon;
                  return (
                    // A wrapping <label> names the checkbox and makes the whole tile
                    // clickable without toggling twice.
                    <label
                      key={section.id}
                      className={`flex items-center gap-2 p-3 min-h-11 rounded-lg border cursor-pointer transition-colors ${
                        selectedSections.includes(section.id)
                          ? "border-cg-sage bg-cg-sage-subtle"
                          : "border-muted hover:bg-muted/50"
                      }`}
                    >
                      <Checkbox
                        checked={selectedSections.includes(section.id)}
                        onCheckedChange={() => toggleSection(section.id)}
                      />
                      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <span className="text-sm">{section.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCustomDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => generateExport("custom", selectedSections)}
              disabled={isGenerating || selectedSections.length === 0}
            >
              {isGenerating ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 mr-2" aria-hidden="true" />
              )}
              {isGenerating ? "Generating export…" : "Generate export"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
