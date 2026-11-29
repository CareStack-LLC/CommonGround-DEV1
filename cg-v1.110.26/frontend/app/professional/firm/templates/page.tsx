"use client";

import { useState, useEffect, useCallback } from "react";
import { useProfessionalAuth } from "../../layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  FileText,
  Plus,
  MoreVertical,
  ArrowLeft,
  Search,
  Copy,
  Trash2,
  Edit,
  Eye,
  CheckCircle2,
  Clock,
  Sparkles,
  FileQuestion,
  MessageSquare,
  Scale,
  Calendar,
  DollarSign,
  History,
} from "lucide-react";
import Link from "next/link";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const TEMPLATE_TYPES = [
  { value: "intake", label: "Intake form", icon: MessageSquare, description: "Questions for ARIA intake sessions" },
  { value: "agreement", label: "Agreement template", icon: Scale, description: "Custody agreement sections" },
  { value: "schedule", label: "Schedule template", icon: Calendar, description: "Parenting schedule presets" },
  { value: "financial", label: "Financial template", icon: DollarSign, description: "Expense and support templates" },
  { value: "custom", label: "Custom", icon: FileQuestion, description: "Custom document templates" },
];

/** Icon colour per template type (icons are shown bare, without a tinted tile). */
const TYPE_ICON_COLORS: Record<string, string> = {
  intake: "text-foreground",
  agreement: "text-cg-slate",
  schedule: "text-cg-sage-dark",
  financial: "text-cg-amber",
  custom: "text-muted-foreground",
};

/** Badge colours per template type. */
const TYPE_COLORS: Record<string, string> = {
  intake: "bg-cg-sage-subtle text-foreground",
  agreement: "bg-cg-slate-subtle text-cg-slate-dark",
  schedule: "bg-cg-sage-subtle text-cg-sage-dark",
  financial: "bg-cg-amber-subtle text-cg-amber-deep",
  custom: "bg-muted text-foreground",
};

interface Template {
  id: string;
  firm_id: string;
  created_by: string;
  name: string;
  template_type: string;
  description: string | null;
  content: Record<string, unknown>;
  version: number;
  is_current: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  creator_name?: string;
}

interface TemplateVersion {
  version: number;
  created_at: string;
  is_current: boolean;
}

export default function FirmTemplatesPage() {
  const { token, activeFirm } = useProfessionalAuth();
  const { toast } = useToast();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);
  const [showVersionsDialog, setShowVersionsDialog] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<Template | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    template_type: "intake",
    description: "",
    content: "{}",
    is_active: true,
  });

  const fetchTemplates = useCallback(async () => {
    if (!activeFirm) return;
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/templates`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (response.ok) {
        const data = await response.json();
        setTemplates(data);
      }
    } catch (err) {
      console.error("Error fetching templates:", err);
    } finally {
      setIsLoading(false);
    }
  }, [activeFirm, token]);

  useEffect(() => {
    if (!token || !activeFirm) return;
    const run = async () => {
      await fetchTemplates();
    };
    run();
  }, [token, activeFirm, fetchTemplates]);

  const handleCreate = async () => {
    if (!activeFirm || !formData.name) return;
    setIsSubmitting(true);
    try {
      let parsedContent = {};
      try {
        parsedContent = JSON.parse(formData.content);
      } catch {
        toast({
          title: "Template content isn't valid JSON",
          description: "Check for missing quotes, commas or brackets, then try again.",
          variant: "destructive",
        });
        setIsSubmitting(false);
        return;
      }

      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/templates`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: formData.name,
            template_type: formData.template_type,
            description: formData.description || null,
            content: parsedContent,
            is_active: formData.is_active,
          }),
        }
      );

      if (response.ok) {
        toast({
          title: "Template created",
          description: "Your new template has been saved.",
        });
        setShowCreateDialog(false);
        resetForm();
        fetchTemplates();
      } else {
        const error = await response.json().catch(() => ({}));
        throw new Error(typeof error.detail === "string" ? error.detail : undefined);
      }
    } catch (err: unknown) {
      toast({
        title: "Template not created",
        description:
          (err instanceof Error && err.message) ||
          "We couldn't create the template. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdate = async () => {
    if (!activeFirm || !selectedTemplate) return;
    setIsSubmitting(true);
    try {
      let parsedContent = {};
      try {
        parsedContent = JSON.parse(formData.content);
      } catch {
        toast({
          title: "Template content isn't valid JSON",
          description: "Check for missing quotes, commas or brackets, then try again.",
          variant: "destructive",
        });
        setIsSubmitting(false);
        return;
      }

      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/templates/${selectedTemplate.id}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: formData.name,
            description: formData.description || null,
            content: parsedContent,
            is_active: formData.is_active,
          }),
        }
      );

      if (response.ok) {
        toast({
          title: "Template updated",
          description: "Your changes have been saved. A new version was created.",
        });
        setShowEditDialog(false);
        setSelectedTemplate(null);
        resetForm();
        fetchTemplates();
      } else {
        const error = await response.json().catch(() => ({}));
        throw new Error(typeof error.detail === "string" ? error.detail : undefined);
      }
    } catch (err: unknown) {
      toast({
        title: "Changes not saved",
        description:
          (err instanceof Error && err.message) ||
          "We couldn't save the template. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (templateId: string) => {
    if (!activeFirm) return;
    setTemplateToDelete(null);

    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/templates/${templateId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (response.ok) {
        toast({ title: "Template deleted" });
        fetchTemplates();
      } else {
        throw new Error("Failed to delete");
      }
    } catch {
      toast({
        title: "Template not deleted",
        description: "We couldn't delete the template. Try again.",
        variant: "destructive",
      });
    }
  };

  const handleDuplicate = async (template: Template) => {
    if (!activeFirm) return;

    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm.id}/templates`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: `${template.name} (Copy)`,
            template_type: template.template_type,
            description: template.description,
            content: template.content,
            is_active: false,
          }),
        }
      );

      if (!response.ok) throw new Error("Failed to duplicate");
      toast({
        title: "Template duplicated",
        description: "A copy of the template has been created.",
      });
      fetchTemplates();
    } catch {
      toast({
        title: "Template not duplicated",
        description: "We couldn't copy the template. Try again.",
        variant: "destructive",
      });
    }
  };

  const openEditDialog = (template: Template) => {
    setSelectedTemplate(template);
    setFormData({
      name: template.name,
      template_type: template.template_type,
      description: template.description || "",
      content: JSON.stringify(template.content, null, 2),
      is_active: template.is_active,
    });
    setShowEditDialog(true);
  };

  const openPreviewDialog = (template: Template) => {
    setSelectedTemplate(template);
    setShowPreviewDialog(true);
  };

  const openVersionsDialog = async (template: Template) => {
    setSelectedTemplate(template);
    setVersions([]);
    setVersionsLoading(true);
    setShowVersionsDialog(true);
    // Fetch version history
    const fallback = [{ version: template.version, created_at: template.updated_at, is_current: true }];
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${activeFirm?.id}/templates/${template.id}/versions`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (response.ok) {
        const data = await response.json();
        setVersions(data);
      } else {
        setVersions(fallback);
      }
    } catch (err) {
      console.error("Error fetching versions:", err);
      setVersions(fallback);
    } finally {
      setVersionsLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      name: "",
      template_type: "intake",
      description: "",
      content: "{}",
      is_active: true,
    });
  };

  const filteredTemplates = templates.filter((template) => {
    if (filterType !== "all" && template.template_type !== filterType) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return (
        template.name.toLowerCase().includes(query) ||
        template.description?.toLowerCase().includes(query)
      );
    }
    return true;
  });

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  };

  const getTypeIcon = (type: string) => {
    const found = TEMPLATE_TYPES.find((t) => t.value === type);
    return found?.icon || FileText;
  };

  if (!activeFirm) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-8 text-center">
            <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            <h2 className="text-lg font-semibold mb-2">No firm selected</h2>
            <p className="text-muted-foreground">Choose a firm from the header to manage its templates.</p>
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
            <FileText className="h-6 w-6" aria-hidden="true" />
            Templates
          </h1>
          <p className="text-muted-foreground mt-1">
            Manage intake forms, agreement templates and document presets.
          </p>
        </div>
        <Button onClick={() => setShowCreateDialog(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New template
        </Button>
      </div>

      {/* Info Banner */}
      <Card className="mb-6 bg-background border-border">
        <CardContent className="p-4">
          <div className="flex items-start gap-3">
            <FileText className="h-5 w-5 text-cg-sage mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-medium text-foreground">How templates work</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Templates customize how ARIA handles intakes and help standardize your firm&apos;s
                documentation. Intake templates define the questions ARIA asks, while agreement
                templates provide default language for custody agreements.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Search and Filters */}
      <Card className="mb-6">
        <CardContent className="py-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <label htmlFor="template-search" className="sr-only">Search templates</label>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                id="template-search"
                placeholder="Search templates"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="w-[200px]" aria-label="Filter by template type">
                <SelectValue placeholder="Filter by type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {TEMPLATE_TYPES.map((type) => (
                  <SelectItem key={type.value} value={type.value}>
                    {type.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Templates Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" role="status" aria-live="polite">
          <span className="sr-only">Loading templates…</span>
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <div className="h-6 w-32 bg-muted animate-pulse rounded mb-3" />
                <div className="h-4 w-full bg-muted animate-pulse rounded mb-2" />
                <div className="h-4 w-2/3 bg-muted animate-pulse rounded" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredTemplates.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            <h2 className="text-lg font-semibold mb-2">
              {searchQuery || filterType !== "all" ? "No matching templates" : "No templates yet"}
            </h2>
            <p className="text-muted-foreground mb-4">
              {searchQuery || filterType !== "all"
                ? "No templates match this search or filter. Clear the search or choose All types."
                : "Templates your firm creates for intakes, agreements and schedules will appear here."}
            </p>
            {!searchQuery && filterType === "all" && (
              <Button onClick={() => setShowCreateDialog(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create a template
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTemplates.map((template) => {
            const TypeIcon = getTypeIcon(template.template_type);
            return (
              <Card key={template.id} className="hover:border-cg-sage/40 transition-colors">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <TypeIcon
                        className={`h-5 w-5 shrink-0 ${TYPE_ICON_COLORS[template.template_type] || "text-muted-foreground"}`}
                        aria-hidden="true"
                      />
                      <div>
                        <h3 className="font-medium">{template.name}</h3>
                        <div className="flex items-center gap-2 mt-1">
                          <Badge variant="outline" className="text-xs">
                            {TEMPLATE_TYPES.find((t) => t.value === template.template_type)?.label || template.template_type}
                          </Badge>
                          {template.is_current && (
                            <Badge className="text-xs bg-cg-sage-subtle text-cg-sage-dark">
                              <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                              Current
                            </Badge>
                          )}
                          {!template.is_active && (
                            <Badge variant="secondary" className="text-xs">
                              Inactive
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button aria-label={`Actions for ${template.name}`} variant="ghost" size="icon">
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openPreviewDialog(template)}>
                          <Eye className="h-4 w-4 mr-2" aria-hidden="true" />
                          Preview template
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                          <Link href={`/professional/firm/templates/${template.id}/edit`} className="flex items-center cursor-pointer">
                            <Sparkles className="h-4 w-4 mr-2 text-cg-sage" aria-hidden="true" />
                            Open in builder
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openEditDialog(template)}>
                          <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                          Quick edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDuplicate(template)}>
                          <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
                          Duplicate template
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openVersionsDialog(template)}>
                          <History className="h-4 w-4 mr-2" aria-hidden="true" />
                          Version history
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setTemplateToDelete(template)}
                          className="text-cg-error"
                        >
                          <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                          Delete template
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {template.description && (
                    <p className="text-sm text-muted-foreground mt-3 line-clamp-2">
                      {template.description}
                    </p>
                  )}

                  <div className="flex items-center justify-between mt-4 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Updated {formatDate(template.updated_at)}
                    </span>
                    <span>Version {template.version}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Template Type Legend */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-sm font-medium text-foreground">Template types</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {TEMPLATE_TYPES.map((type) => {
              const Icon = type.icon;
              return (
                <div key={type.value} className="flex items-start gap-3">
                  <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${TYPE_ICON_COLORS[type.value]}`} aria-hidden="true" />
                  <div>
                    <p className="font-medium text-sm">{type.label}</p>
                    <p className="text-sm text-muted-foreground">{type.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create a template</DialogTitle>
            <DialogDescription>
              Create a reusable template for your firm&apos;s intake sessions or documents.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="create-name">Template name (required)</Label>
                <Input
                  id="create-name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g., High-Conflict Custody Intake"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-type">Type (required)</Label>
                <Select
                  value={formData.template_type}
                  onValueChange={(value) => setFormData({ ...formData, template_type: value })}
                >
                  <SelectTrigger id="create-type">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {TEMPLATE_TYPES.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-description">Description</Label>
              <Input
                id="create-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Brief description of when to use this template"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-content">Template content (JSON)</Label>
              <Textarea
                id="create-content"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                placeholder='{"questions": [], "sections": []}'
                className="font-mono text-sm"
                rows={10}
                aria-describedby="create-content-hint"
              />
              <p id="create-content-hint" className="text-sm text-muted-foreground">
                Define your template structure in JSON format. For intake templates, use
                questions array. For agreements, use sections array.
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="space-y-1">
                <Label htmlFor="create-active">Active</Label>
                <p className="text-sm text-muted-foreground">
                  Make this template available for use immediately
                </p>
              </div>
              <Switch
                id="create-active"
                checked={formData.is_active}
                onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowCreateDialog(false); resetForm(); }}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={isSubmitting || !formData.name}>
              {isSubmitting ? "Creating template…" : "Create template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit template</DialogTitle>
            <DialogDescription>
              Modify the template. A new version will be created automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Template name (required)</Label>
                <Input
                  id="edit-name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium leading-none" id="edit-type-label">Type</p>
                <div
                  className="flex items-center h-11 px-3 border rounded-md bg-muted text-muted-foreground"
                  aria-labelledby="edit-type-label"
                  aria-describedby="edit-type-hint"
                  role="note"
                >
                  {TEMPLATE_TYPES.find((t) => t.value === formData.template_type)?.label || formData.template_type}
                </div>
                <p id="edit-type-hint" className="text-sm text-muted-foreground">Type can&apos;t be changed after creation.</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-description">Description</Label>
              <Input
                id="edit-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-content">Template content (JSON)</Label>
              <Textarea
                id="edit-content"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                className="font-mono text-sm"
                rows={10}
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="space-y-1">
                <Label htmlFor="edit-active">Active</Label>
                <p className="text-sm text-muted-foreground">
                  Inactive templates won&apos;t appear in selection lists.
                </p>
              </div>
              <Switch
                id="edit-active"
                checked={formData.is_active}
                onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowEditDialog(false); setSelectedTemplate(null); resetForm(); }}>
              Cancel
            </Button>
            <Button onClick={handleUpdate} disabled={isSubmitting || !formData.name}>
              {isSubmitting ? "Saving template…" : "Save template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog open={showPreviewDialog} onOpenChange={setShowPreviewDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5" aria-hidden="true" />
              {selectedTemplate?.name}
            </DialogTitle>
            <DialogDescription>
              Template structure and content.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-2">
              <Badge className={TYPE_COLORS[selectedTemplate?.template_type || ""]}>
                {TEMPLATE_TYPES.find((t) => t.value === selectedTemplate?.template_type)?.label}
              </Badge>
              <span className="text-sm text-muted-foreground">Version {selectedTemplate?.version}</span>
              {selectedTemplate?.is_active && (
                <Badge className="bg-cg-sage-subtle text-cg-sage-dark">Active</Badge>
              )}
            </div>

            {selectedTemplate?.description && (
              <p className="text-muted-foreground">{selectedTemplate.description}</p>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-medium leading-none" id="preview-content-label">Template content</h3>
              <div className="bg-muted border rounded-lg p-4 overflow-auto max-h-[40vh]" aria-labelledby="preview-content-label" role="region" tabIndex={0}>
                <pre className="text-sm font-mono text-foreground whitespace-pre-wrap">
                  {JSON.stringify(selectedTemplate?.content, null, 2)}
                </pre>
              </div>
            </div>

            <div className="text-sm text-muted-foreground">
              Created {selectedTemplate ? formatDate(selectedTemplate.created_at) : ""} ·
              Last updated {selectedTemplate ? formatDate(selectedTemplate.updated_at) : ""}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowPreviewDialog(false); setSelectedTemplate(null); }}>
              Close
            </Button>
            <Button onClick={() => { setShowPreviewDialog(false); if (selectedTemplate) openEditDialog(selectedTemplate); }}>
              <Edit className="h-4 w-4" aria-hidden="true" />
              Edit template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Version History Dialog */}
      <Dialog open={showVersionsDialog} onOpenChange={setShowVersionsDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5" aria-hidden="true" />
              Version history
            </DialogTitle>
            <DialogDescription>
              {selectedTemplate?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            {versionsLoading ? (
              <p className="text-center text-muted-foreground py-4" role="status" aria-live="polite">Loading version history…</p>
            ) : versions.length === 0 ? (
              <p className="text-center text-muted-foreground py-4">No earlier versions. Each saved edit adds a version here.</p>
            ) : (
              <ul className="space-y-2">
                {versions.map((version) => (
                  <li
                    key={version.version}
                    className={`flex items-center justify-between p-3 rounded-lg border ${version.is_current ? "bg-cg-sage-subtle border-cg-sage-tint" : "bg-card"
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="text-lg font-medium text-foreground">Version {version.version}</div>
                      <div className="text-sm text-muted-foreground">{formatDate(version.created_at)}</div>
                    </div>
                    {version.is_current && (
                      <Badge className="bg-cg-sage-subtle text-cg-sage-dark">
                        <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                        Current
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowVersionsDialog(false); setSelectedTemplate(null); setVersions([]); }}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation (replaces window.confirm) */}
      <Dialog open={templateToDelete !== null} onOpenChange={(open) => { if (!open) setTemplateToDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {templateToDelete?.name ?? "this template"}?</DialogTitle>
            <DialogDescription>
              This removes the template and its version history. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateToDelete(null)}>
              Keep template
            </Button>
            <Button variant="destructive" onClick={() => templateToDelete && handleDelete(templateToDelete.id)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
