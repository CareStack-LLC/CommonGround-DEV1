"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
    AlertCircle,
    ArrowLeft,
    Plus,
    Trash2,
    Eye,
    Save,
    Sparkles,
    MessageSquare,
    FileText,
    ChevronDown,
    ChevronUp,
    Lock,
    Loader2,
    Settings2,
    Pencil,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useProfessionalAuth } from "../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─── Types ───────────────────────────────────────────────────────
interface QuestionField {
    id: string;
    label: string;
    type: "text" | "textarea" | "select" | "multi_select" | "yes_no" | "scale";
    required: boolean;
    placeholder?: string;
    options?: string[]; // for select / multi_select
    scaleMin?: number;
    scaleMax?: number;
}

interface QuestionSection {
    id: string;
    title: string;
    description: string;
    fields: QuestionField[];
    collapsed?: boolean;
}

interface Questionnaire {
    id: string;
    name: string;
    description: string | null;
    template_type: string;
    content: { sections: QuestionSection[] };
    is_active: boolean;
    version: number;
    created_at: string;
    updated_at: string;
}

const QUESTION_TYPES: { value: QuestionField["type"]; label: string; description: string }[] = [
    { value: "text", label: "Short text", description: "Single-line text input" },
    { value: "textarea", label: "Long text", description: "Multi-line text area" },
    { value: "select", label: "Dropdown", description: "Choose one from a list" },
    { value: "multi_select", label: "Multi-select", description: "Choose multiple from a list" },
    { value: "yes_no", label: "Yes / no", description: "Simple binary choice" },
    { value: "scale", label: "Rating scale", description: "Numeric scale (e.g. 1–10)" },
];

const STANDARD_SECTIONS = [
    "Basic Information",
    "Family Background",
    "Custody History",
    "Safety Concerns",
    "Children's Needs",
    "Communication Patterns",
    "Financial Overview",
    "Schedule Preferences",
    "Support Systems",
    "Goals & Expectations",
];

const SAVE_ERROR = "We couldn't save this questionnaire. Check your connection and try again.";

function generateId(): string {
    return Math.random().toString(36).substring(2, 10);
}

function formatFullDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/** Returns the firm's intake questionnaires, or null when the request failed. */
async function requestQuestionnaires(token: string): Promise<Questionnaire[] | null> {
    try {
        const res = await fetch(
            `${API_BASE}/api/v1/professional/firms/templates?template_type=intake`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return null;
        const data = await res.json();
        return Array.isArray(data) ? data : data.templates || [];
    } catch (err) {
        console.error("Error fetching questionnaires:", err);
        return null;
    }
}

function AriaAvatar() {
    return (
        <div aria-hidden="true" className="h-8 w-8 rounded-full bg-cg-slate flex items-center justify-center flex-shrink-0">
            <Sparkles className="h-4 w-4 text-white" />
        </div>
    );
}

// ─── Page Component ──────────────────────────────────────────────
export default function QuestionnaireBuilderPage() {
    const { token, profile, isLoading: authLoading } = useProfessionalAuth();

    const [questionnaires, setQuestionnaires] = useState<Questionnaire[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeView, setActiveView] = useState<"list" | "editor" | "preview">("list");

    // Editor state
    const [editingId, setEditingId] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [sections, setSections] = useState<QuestionSection[]>([]);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [isPublished, setIsPublished] = useState(false);

    // Tier check
    const isFreeUser = profile?.subscription_tier === "starter" || !profile?.subscription_tier;

    // State is only set in the promise callback, so this can run from an effect.
    const fetchQuestionnaires = useCallback(() => {
        if (!token) return Promise.resolve();
        return requestQuestionnaires(token).then((items) => {
            if (items) setQuestionnaires(items);
            setLoading(false);
        });
    }, [token]);

    useEffect(() => {
        fetchQuestionnaires();
    }, [fetchQuestionnaires]);

    // ─── Editor helpers ──────────────────────────────────────────
    const startNew = () => {
        setEditingId(null);
        setName("");
        setDescription("");
        setSections([
            {
                id: generateId(),
                title: "Getting Started",
                description: "Initial questions for the intake session",
                fields: [
                    {
                        id: generateId(),
                        label: "What brings you in today?",
                        type: "textarea",
                        required: true,
                        placeholder: "Please describe your situation...",
                    },
                ],
            },
        ]);
        setIsPublished(false);
        setSaveError(null);
        setActiveView("editor");
    };

    const startEdit = (q: Questionnaire) => {
        setEditingId(q.id);
        setName(q.name);
        setDescription(q.description || "");
        setSections(q.content?.sections || []);
        setIsPublished(q.is_active);
        setSaveError(null);
        setActiveView("editor");
    };

    const addSection = () => {
        setSections((prev) => [
            ...prev,
            {
                id: generateId(),
                title: "",
                description: "",
                fields: [],
            },
        ]);
    };

    const removeSection = (sectionId: string) => {
        setSections((prev) => prev.filter((s) => s.id !== sectionId));
    };

    const updateSection = (sectionId: string, updates: Partial<QuestionSection>) => {
        setSections((prev) =>
            prev.map((s) => (s.id === sectionId ? { ...s, ...updates } : s))
        );
    };

    const moveSection = (index: number, direction: "up" | "down") => {
        const newSections = [...sections];
        const targetIndex = direction === "up" ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= newSections.length) return;
        [newSections[index], newSections[targetIndex]] = [newSections[targetIndex], newSections[index]];
        setSections(newSections);
    };

    const addField = (sectionId: string) => {
        setSections((prev) =>
            prev.map((s) =>
                s.id === sectionId
                    ? {
                        ...s,
                        fields: [
                            ...s.fields,
                            {
                                id: generateId(),
                                label: "",
                                type: "text" as const,
                                required: false,
                            },
                        ],
                    }
                    : s
            )
        );
    };

    const removeField = (sectionId: string, fieldId: string) => {
        setSections((prev) =>
            prev.map((s) =>
                s.id === sectionId
                    ? { ...s, fields: s.fields.filter((f) => f.id !== fieldId) }
                    : s
            )
        );
    };

    const updateField = (sectionId: string, fieldId: string, updates: Partial<QuestionField>) => {
        setSections((prev) =>
            prev.map((s) =>
                s.id === sectionId
                    ? {
                        ...s,
                        fields: s.fields.map((f) => (f.id === fieldId ? { ...f, ...updates } : f)),
                    }
                    : s
            )
        );
    };

    // ─── Save ────────────────────────────────────────────────────
    const handleSave = async () => {
        if (!token || !name.trim()) return;
        setSaving(true);
        setSaveError(null);
        try {
            const payload = {
                name: name.trim(),
                description: description.trim() || null,
                template_type: "intake",
                content: { sections },
                is_active: isPublished,
            };

            const url = editingId
                ? `${API_BASE}/api/v1/professional/firms/templates/${editingId}`
                : `${API_BASE}/api/v1/professional/firms/templates`;

            const res = await fetch(url, {
                method: editingId ? "PUT" : "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (res.ok) {
                await fetchQuestionnaires();
                setActiveView("list");
            } else {
                setSaveError(SAVE_ERROR);
            }
        } catch (err) {
            console.error("Error saving questionnaire:", err);
            setSaveError(SAVE_ERROR);
        } finally {
            setSaving(false);
        }
    };

    // ─── Template from standard sections ─────────────────────────
    const addStandardSection = (sectionName: string) => {
        setSections((prev) => [
            ...prev,
            {
                id: generateId(),
                title: sectionName,
                description: `Questions about ${sectionName.toLowerCase()}`,
                fields: [
                    {
                        id: generateId(),
                        label: "",
                        type: "text" as const,
                        required: false,
                        placeholder: `Enter a question about ${sectionName.toLowerCase()}...`,
                    },
                ],
            },
        ]);
    };

    if (authLoading) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 min-h-[60vh]" role="status">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Loading questionnaires…</p>
            </div>
        );
    }

    // ─── Tier Gate ───────────────────────────────────────────────
    if (isFreeUser) {
        return (
            <div className="p-6 max-w-4xl mx-auto">

                <div className="flex items-center gap-3 mb-6">
                    <Link
                        href="/professional/intake"
                        aria-label="Back to intake center"
                        className={buttonVariants({ variant: "ghost", size: "icon", className: "hover:bg-background" })}
                    >
                        <ArrowLeft className="h-5 w-5" strokeWidth={2} />
                    </Link>
                    <div>
                        <h1 className="font-serif text-2xl font-bold text-foreground">Custom questionnaires</h1>
                        <p className="font-sans text-muted-foreground">Build custom ARIA intake questionnaires.</p>
                    </div>
                </div>

                <Card className="border border-border bg-background">
                    <CardContent className="py-12 text-center">
                        <Lock className="h-12 w-12 mx-auto text-foreground mb-4" />
                        <h2 className="font-serif text-lg font-bold text-foreground mb-2">Solo tier required</h2>
                        <p className="font-sans text-muted-foreground mb-4 max-w-md mx-auto">
                            Custom intake questionnaires are available on the Solo tier ($99/month) and above.
                            The standard 17-section ARIA intake is available on all tiers.
                        </p>
                        <Link href="/professional/settings/subscription" className={buttonVariants({ variant: "default" })}>
                            Upgrade to Solo
                        </Link>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // ─── List View ───────────────────────────────────────────────
    if (activeView === "list") {
        return (
            <div className="p-6 max-w-5xl mx-auto">

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                    <div className="flex items-center gap-3">
                        <Link
                            href="/professional/intake"
                            aria-label="Back to intake center"
                            className={buttonVariants({ variant: "ghost", size: "icon", className: "hover:bg-background" })}
                        >
                            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
                        </Link>
                        <div>
                            <h1 className="font-serif text-2xl font-bold text-foreground">Custom questionnaires</h1>
                            <p className="font-sans text-muted-foreground">
                                Build custom ARIA intake questionnaires for your practice.
                            </p>
                        </div>
                    </div>
                    <Button onClick={startNew} className="font-sans self-start sm:self-auto">
                        <Plus className="h-4 w-4 mr-2" />
                        Create questionnaire
                    </Button>
                </div>

                {/* Standard intake callout */}
                <Card className="mb-6 border border-border bg-background">
                    <CardContent className="py-4">
                        <div className="flex items-center gap-3">
                            <Sparkles className="h-5 w-5 text-foreground shrink-0" strokeWidth={2} />
                            <div className="flex-1">
                                <p className="font-sans text-sm font-bold text-foreground">
                                    Standard 17-section custody intake
                                </p>
                                <p className="font-sans text-sm text-muted-foreground">
                                    The standard ARIA intake is always available alongside your custom questionnaires.
                                </p>
                            </div>
                            <Badge variant="outline" className="border border-border text-foreground bg-white font-sans">
                                Always active
                            </Badge>
                        </div>
                    </CardContent>
                </Card>

                {loading ? (
                    <div className="flex flex-col items-center justify-center gap-3 py-12" role="status">
                        <Loader2 className="h-6 w-6 animate-spin text-foreground" />
                        <p className="text-sm text-muted-foreground">Loading questionnaires…</p>
                    </div>
                ) : questionnaires.length === 0 ? (
                    <Card className="border border-border bg-white">
                        <CardContent className="py-12 text-center">
                            <MessageSquare className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                            <h2 className="font-serif text-lg font-bold text-foreground mb-2">No custom questionnaires yet</h2>
                            <p className="font-sans text-muted-foreground mb-4">
                                Questionnaires you create appear here. Use one to gather practice-specific information from clients.
                            </p>
                            <Button onClick={startNew} variant="outline" className="font-sans">
                                <Plus className="h-4 w-4 mr-2" />
                                Create a questionnaire
                            </Button>
                        </CardContent>
                    </Card>
                ) : (
                    <ul className="space-y-3">
                        {questionnaires.map((q) => {
                            const sectionCount = q.content?.sections?.length || 0;
                            return (
                                <li key={q.id}>
                                    <Card className="border border-border hover:border-foreground/30 transition-colors bg-white">
                                        <CardContent className="py-4">
                                            <div className="flex items-center justify-between gap-3">
                                                <button
                                                    type="button"
                                                    onClick={() => startEdit(q)}
                                                    className="flex flex-1 items-center gap-3 text-left rounded-lg min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
                                                >
                                                    <FileText className="h-5 w-5 text-cg-slate shrink-0" strokeWidth={1.5} />
                                                    <span className="block">
                                                        <span className="block font-serif font-bold text-foreground">{q.name}</span>
                                                        {q.description && (
                                                            <span className="block font-sans text-sm text-muted-foreground">{q.description}</span>
                                                        )}
                                                        <span className="block font-sans text-xs text-muted-foreground mt-0.5">
                                                            {sectionCount} section{sectionCount !== 1 ? "s" : ""} · Version {q.version} ·
                                                            Updated {formatFullDate(q.updated_at)}
                                                        </span>
                                                    </span>
                                                </button>
                                                <div className="flex items-center gap-2">
                                                    <Badge
                                                        variant={q.is_active ? "default" : "outline"}
                                                        className={
                                                            q.is_active
                                                                ? "bg-cg-sage-subtle text-cg-sage-deep border border-cg-sage-tint font-sans"
                                                                : "border border-border text-muted-foreground font-sans"
                                                        }
                                                    >
                                                        {q.is_active ? "Published" : "Draft"}
                                                    </Badge>
                                                    <Button
                                                        aria-label={`Edit ${q.name}`}
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => startEdit(q)}
                                                        className="hover:bg-background"
                                                    >
                                                        <Pencil className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </div>
                                        </CardContent>
                                    </Card>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        );
    }

    // ─── Preview View ────────────────────────────────────────────
    if (activeView === "preview") {
        return (
            <div className="p-6 max-w-3xl mx-auto">

                <div className="flex items-center justify-between gap-3 mb-6">
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Back to editor"
                            onClick={() => setActiveView("editor")}
                            className="hover:bg-background"
                        >
                            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
                        </Button>
                        <div>
                            <h1 className="font-serif text-xl font-bold text-foreground">Preview: {name || "Untitled"}</h1>
                            <p className="font-sans text-sm text-muted-foreground">
                                How ARIA presents these questions to clients.
                            </p>
                        </div>
                    </div>
                    <Badge variant="outline" className="border border-border text-foreground bg-white font-sans">Preview</Badge>
                </div>

                {/* ARIA conversation preview */}
                <Card className="border border-border bg-white">
                    <CardContent className="py-6">
                        <div className="space-y-6">
                            {/* ARIA greeting */}
                            <div className="flex gap-3">
                                <AriaAvatar />
                                <div className="bg-cg-slate-tint rounded-2xl rounded-tl-sm px-4 py-3 max-w-[85%]">
                                    <p className="text-sm">
                                        Hi, I&apos;m ARIA, your intake assistant. I&apos;ll ask you some
                                        questions to help your attorney understand your situation.
                                        Let&apos;s get started.
                                    </p>
                                </div>
                            </div>

                            {sections.map((section) => (
                                <div key={section.id} className="space-y-4">
                                    {/* Section header */}
                                    <div className="flex gap-3">
                                        <AriaAvatar />
                                        <div className="bg-cg-slate-tint rounded-2xl rounded-tl-sm px-4 py-3 max-w-[85%]">
                                            <p className="text-sm font-medium">{section.title || "Untitled section"}</p>
                                            {section.description && (
                                                <p className="text-sm text-cg-slate-dark mt-1">{section.description}</p>
                                            )}
                                        </div>
                                    </div>

                                    {/* Questions */}
                                    {section.fields.map((field) => (
                                        <div key={field.id} className="space-y-2">
                                            <div className="flex gap-3">
                                                <AriaAvatar />
                                                <div className="bg-cg-slate-tint rounded-2xl rounded-tl-sm px-4 py-3 max-w-[85%]">
                                                    <p className="text-sm">
                                                        {field.label || "Untitled question"}
                                                        {field.required && (
                                                            <>
                                                                <span aria-hidden="true" className="text-cg-error ml-1">*</span>
                                                                <span className="sr-only"> (required)</span>
                                                            </>
                                                        )}
                                                    </p>
                                                    {field.type === "select" || field.type === "multi_select" ? (
                                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                                            {(field.options || []).map((opt, i) => (
                                                                <Badge key={i} variant="outline" className="text-xs">
                                                                    {opt}
                                                                </Badge>
                                                            ))}
                                                        </div>
                                                    ) : field.type === "yes_no" ? (
                                                        <div className="mt-2 flex gap-2">
                                                            <Badge variant="outline">Yes</Badge>
                                                            <Badge variant="outline">No</Badge>
                                                        </div>
                                                    ) : field.type === "scale" ? (
                                                        <div className="mt-2 flex flex-wrap gap-1">
                                                            {Array.from(
                                                                { length: Math.max(0, (field.scaleMax || 10) - (field.scaleMin || 1) + 1) },
                                                                (_, i) => (
                                                                    <Badge
                                                                        key={i}
                                                                        variant="outline"
                                                                        className="text-xs w-7 justify-center"
                                                                    >
                                                                        {(field.scaleMin || 1) + i}
                                                                    </Badge>
                                                                )
                                                            )}
                                                        </div>
                                                    ) : null}
                                                </div>
                                            </div>

                                            {/* Simulated user response */}
                                            <div className="flex gap-3 justify-end">
                                                <div className="bg-muted rounded-2xl rounded-tr-sm px-4 py-3 max-w-[70%]">
                                                    <p className="text-sm text-muted-foreground italic">
                                                        {field.placeholder || "The client's answer appears here."}
                                                    </p>
                                                </div>
                                                <div aria-hidden="true" className="h-8 w-8 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                                                    <span className="text-xs font-medium text-muted-foreground">CL</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // ─── Editor View ─────────────────────────────────────────────
    const totalQuestions = sections.reduce((sum, s) => sum + s.fields.length, 0);
    const requiredQuestions = sections.reduce(
        (sum, s) => sum + s.fields.filter((f) => f.required).length,
        0
    );

    return (
        <div className="p-6 max-w-5xl mx-auto">

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-3">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Back to questionnaires"
                        onClick={() => setActiveView("list")}
                        className="hover:bg-background"
                    >
                        <ArrowLeft className="h-5 w-5" strokeWidth={2} />
                    </Button>
                    <div>
                        <h1 className="font-serif text-2xl font-bold text-foreground">
                            {editingId ? "Edit questionnaire" : "New questionnaire"}
                        </h1>
                        <p className="font-sans text-muted-foreground">
                            Design custom questions for ARIA intake sessions.
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto">
                    <Button variant="outline" onClick={() => setActiveView("preview")} className="font-sans">
                        <Eye className="h-4 w-4 mr-2" />
                        Preview questionnaire
                    </Button>
                    <Button
                        onClick={handleSave}
                        disabled={saving || !name.trim()}
                        className="font-sans"
                    >
                        {saving ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                            <Save className="h-4 w-4 mr-2" />
                        )}
                        {saving ? "Saving questionnaire…" : "Save questionnaire"}
                    </Button>
                </div>
            </div>

            {saveError && (
                <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg bg-cg-error-subtle p-3 text-sm text-cg-error">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    {saveError}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
                {/* Main Editor */}
                <div className="space-y-6">
                    {/* Metadata */}
                    <Card className="border border-border bg-white">
                        <CardContent className="py-4 space-y-4">
                            <div>
                                <Label htmlFor="q-name" className="text-sm font-medium">
                                    Questionnaire name
                                </Label>
                                <Input
                                    id="q-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g., High-Conflict Case Screening"
                                    className="mt-1.5"
                                />
                            </div>
                            <div>
                                <Label htmlFor="q-desc" className="text-sm font-medium">
                                    Description (optional)
                                </Label>
                                <Textarea
                                    id="q-desc"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="When to use this questionnaire"
                                    className="mt-1.5"
                                    rows={2}
                                />
                            </div>
                            <div className="flex items-center justify-between gap-4 pt-2 border-t">
                                <div>
                                    <Label htmlFor="q-published" className="text-sm font-medium">Published</Label>
                                    <p className="text-sm text-muted-foreground">
                                        Published questionnaires can be used in intake sessions. Status: {isPublished ? "published" : "draft"}.
                                    </p>
                                </div>
                                <Switch
                                    id="q-published"
                                    checked={isPublished}
                                    onCheckedChange={setIsPublished}
                                />
                            </div>
                        </CardContent>
                    </Card>

                    {/* Sections */}
                    {sections.map((section, sectionIndex) => {
                        const sectionLabel = section.title || `section ${sectionIndex + 1}`;
                        return (
                            <Card
                                key={section.id}
                                className="border border-l-4 border-border border-l-foreground bg-white"
                            >
                                <CardHeader className="pb-3 space-y-3">
                                    <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-3">
                                        <div className="flex-1 w-full space-y-1">
                                            <Label htmlFor={`section-title-${section.id}`} className="text-xs text-muted-foreground">
                                                Section {sectionIndex + 1} title
                                            </Label>
                                            <Input
                                                id={`section-title-${section.id}`}
                                                value={section.title}
                                                onChange={(e) =>
                                                    updateSection(section.id, { title: e.target.value })
                                                }
                                                placeholder="Section title"
                                                className="font-medium text-base"
                                            />
                                        </div>
                                        <div className="flex items-center gap-1 self-end">
                                            <Button
                                                aria-label={`Move ${sectionLabel} up`}
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => moveSection(sectionIndex, "up")}
                                                disabled={sectionIndex === 0}
                                            >
                                                <ChevronUp className="h-4 w-4" />
                                            </Button>
                                            <Button
                                                aria-label={`Move ${sectionLabel} down`}
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => moveSection(sectionIndex, "down")}
                                                disabled={sectionIndex === sections.length - 1}
                                            >
                                                <ChevronDown className="h-4 w-4" />
                                            </Button>
                                            <Button
                                                aria-label={`Delete ${sectionLabel}`}
                                                variant="ghost"
                                                size="icon"
                                                className="text-muted-foreground hover:text-cg-error"
                                                onClick={() => removeSection(section.id)}
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <Label htmlFor={`section-desc-${section.id}`} className="text-xs text-muted-foreground">
                                            Section description (shown to ARIA)
                                        </Label>
                                        <Input
                                            id={`section-desc-${section.id}`}
                                            value={section.description}
                                            onChange={(e) =>
                                                updateSection(section.id, { description: e.target.value })
                                            }
                                            placeholder="What this section covers"
                                            className="text-sm"
                                        />
                                    </div>
                                </CardHeader>

                                <CardContent className="space-y-3">
                                    {section.fields.map((field, fieldIndex) => {
                                        const fid = `${section.id}-${field.id}`;
                                        const qNumber = `Q${fieldIndex + 1}`;
                                        return (
                                            <div
                                                key={field.id}
                                                className="p-3 bg-muted rounded-lg border border-border space-y-3"
                                            >
                                                <div className="flex items-start gap-2">
                                                    <div className="flex-1 space-y-2">
                                                        <Label htmlFor={`q-label-${fid}`} className="text-xs text-muted-foreground">
                                                            Question {fieldIndex + 1}
                                                        </Label>
                                                        <Input
                                                            id={`q-label-${fid}`}
                                                            value={field.label}
                                                            onChange={(e) =>
                                                                updateField(section.id, field.id, { label: e.target.value })
                                                            }
                                                            placeholder="Enter your question"
                                                            className="bg-white"
                                                        />
                                                        <div className="flex flex-wrap items-end gap-3">
                                                            <div className="space-y-1">
                                                                <Label htmlFor={`q-type-${fid}`} className="text-xs text-muted-foreground">
                                                                    Answer type
                                                                </Label>
                                                                <Select
                                                                    value={field.type}
                                                                    onValueChange={(val) =>
                                                                        updateField(section.id, field.id, {
                                                                            type: val as QuestionField["type"],
                                                                        })
                                                                    }
                                                                >
                                                                    <SelectTrigger id={`q-type-${fid}`} className="w-[160px] text-sm bg-white">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        {QUESTION_TYPES.map((qt) => (
                                                                            <SelectItem key={qt.value} value={qt.value}>
                                                                                {qt.label}
                                                                            </SelectItem>
                                                                        ))}
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                            <label
                                                                htmlFor={`q-required-${fid}`}
                                                                className="inline-flex items-center gap-2 min-h-11 text-sm text-foreground cursor-pointer"
                                                            >
                                                                <input
                                                                    id={`q-required-${fid}`}
                                                                    type="checkbox"
                                                                    className="h-4 w-4 accent-cg-sage"
                                                                    checked={field.required}
                                                                    onChange={(e) =>
                                                                        updateField(section.id, field.id, {
                                                                            required: e.target.checked,
                                                                        })
                                                                    }
                                                                />
                                                                Required
                                                            </label>
                                                        </div>

                                                        {/* Options for select types */}
                                                        {(field.type === "select" || field.type === "multi_select") && (
                                                            <div>
                                                                <Label htmlFor={`q-options-${fid}`} className="text-xs text-muted-foreground">
                                                                    Options (comma-separated)
                                                                </Label>
                                                                <Input
                                                                    id={`q-options-${fid}`}
                                                                    value={(field.options || []).join(", ")}
                                                                    onChange={(e) =>
                                                                        updateField(section.id, field.id, {
                                                                            options: e.target.value
                                                                                .split(",")
                                                                                .map((o) => o.trim())
                                                                                .filter(Boolean),
                                                                        })
                                                                    }
                                                                    placeholder="Option 1, Option 2, Option 3"
                                                                    className="mt-1 bg-white text-sm"
                                                                />
                                                            </div>
                                                        )}

                                                        {/* Scale range */}
                                                        {field.type === "scale" && (
                                                            <div className="flex gap-2 items-center">
                                                                <Label htmlFor={`q-min-${fid}`} className="text-xs text-muted-foreground">Scale from</Label>
                                                                <Input
                                                                    id={`q-min-${fid}`}
                                                                    type="number"
                                                                    value={field.scaleMin || 1}
                                                                    onChange={(e) =>
                                                                        updateField(section.id, field.id, {
                                                                            scaleMin: parseInt(e.target.value) || 1,
                                                                        })
                                                                    }
                                                                    className="w-20 bg-white text-sm"
                                                                />
                                                                <Label htmlFor={`q-max-${fid}`} className="text-xs text-muted-foreground">to</Label>
                                                                <Input
                                                                    id={`q-max-${fid}`}
                                                                    type="number"
                                                                    value={field.scaleMax || 10}
                                                                    onChange={(e) =>
                                                                        updateField(section.id, field.id, {
                                                                            scaleMax: parseInt(e.target.value) || 10,
                                                                        })
                                                                    }
                                                                    className="w-20 bg-white text-sm"
                                                                />
                                                            </div>
                                                        )}

                                                        {/* Placeholder */}
                                                        <div className="space-y-1">
                                                            <Label htmlFor={`q-placeholder-${fid}`} className="text-xs text-muted-foreground">
                                                                Placeholder text (optional)
                                                            </Label>
                                                            <Input
                                                                id={`q-placeholder-${fid}`}
                                                                value={field.placeholder || ""}
                                                                onChange={(e) =>
                                                                    updateField(section.id, field.id, {
                                                                        placeholder: e.target.value,
                                                                    })
                                                                }
                                                                className="bg-white text-sm"
                                                            />
                                                        </div>
                                                    </div>
                                                    <Button
                                                        aria-label={`Delete question ${fieldIndex + 1}${field.label ? `: ${field.label}` : ""}`}
                                                        title={`Delete ${qNumber}`}
                                                        variant="ghost"
                                                        size="icon"
                                                        className="text-muted-foreground hover:text-cg-error mt-5"
                                                        onClick={() => removeField(section.id, field.id)}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}

                                    <Button
                                        variant="outline"
                                        onClick={() => addField(section.id)}
                                        className="w-full border-dashed"
                                    >
                                        <Plus className="h-4 w-4 mr-1.5" />
                                        Add question
                                    </Button>
                                </CardContent>
                            </Card>
                        );
                    })}

                    <Button variant="outline" onClick={addSection} className="w-full border-dashed h-12">
                        <Plus className="h-4 w-4 mr-2" />
                        Add section
                    </Button>
                </div>

                {/* Sidebar */}
                <div className="space-y-4">
                    <Card className="border border-border bg-white">
                        <CardHeader className="pb-2">
                            <CardTitle className="font-serif text-sm font-bold text-foreground flex items-center gap-2">
                                <Settings2 className="h-4 w-4" strokeWidth={2} />
                                Quick-add sections
                            </CardTitle>
                            <CardDescription className="font-sans text-sm text-muted-foreground">
                                Add a section with a standard title.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-1">
                            {STANDARD_SECTIONS.filter(
                                (s) => !sections.some((sec) => sec.title === s)
                            ).map((sectionName) => (
                                <Button
                                    key={sectionName}
                                    variant="ghost"
                                    size="sm"
                                    className="w-full justify-start text-sm"
                                    onClick={() => addStandardSection(sectionName)}
                                >
                                    <Plus className="h-3 w-3 mr-1.5 text-muted-foreground" />
                                    <span className="sr-only">Add section: </span>
                                    {sectionName}
                                </Button>
                            ))}
                        </CardContent>
                    </Card>

                    <Card className="border border-border bg-white">
                        <CardHeader className="pb-2">
                            <CardTitle className="font-serif text-sm font-bold text-foreground flex items-center gap-2">
                                <FileText className="h-4 w-4" strokeWidth={2} />
                                Summary
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="font-sans text-sm text-muted-foreground space-y-1">
                            <p>{sections.length} section{sections.length !== 1 ? "s" : ""}</p>
                            <p>
                                {totalQuestions} total question{totalQuestions !== 1 ? "s" : ""}
                            </p>
                            <p>{requiredQuestions} required</p>
                        </CardContent>
                    </Card>

                    <Card className="border border-border bg-background">
                        <CardContent className="py-3">
                            <div className="flex items-start gap-2">
                                <Sparkles className="h-4 w-4 text-foreground mt-0.5 shrink-0" strokeWidth={2} />
                                <div>
                                    <p className="font-sans text-sm font-bold text-foreground">How ARIA uses this</p>
                                    <p className="font-sans text-sm text-muted-foreground mt-0.5">
                                        ARIA uses your sections and questions as a guide. It adapts the conversation
                                        and makes sure every required question is covered.
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}
