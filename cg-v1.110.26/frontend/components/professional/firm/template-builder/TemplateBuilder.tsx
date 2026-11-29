"use client";

import { useState } from "react";
import {
    ArrowDown, ArrowUp, GripVertical, Plus, Trash2, Eye, EyeOff, AlertTriangle, Bot,
    MessageSquare, ChevronDown, ChevronRight, Save, Rocket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
export type QuestionType = "text" | "textarea" | "select" | "date" | "yes_no" | "multiple_choice";

export interface Question {
    id: string;
    text: string;
    type: QuestionType;
    required: boolean;
    placeholder?: string;
    options?: string[];  // for select / multiple_choice
}

export interface Section {
    id: string;
    title: string;
    description?: string;
    questions: Question[];
}

export interface TemplateData {
    name: string;
    description?: string;
    estimated_minutes: number;
    sections: Section[];
}

// ─────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2, 9);

const blankSection = (): Section => ({
    id: uid(),
    title: "New section",
    description: "",
    questions: [],
});

const blankQuestion = (): Question => ({
    id: uid(),
    text: "",
    type: "text",
    required: true,
    placeholder: "",
    options: [],
});

/** Move the item at `from` to `to`, returning a new array. */
function moveItem<T>(list: T[], from: number, to: number): T[] {
    if (to < 0 || to >= list.length || from === to) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
}

const ICON_BUTTON =
    "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-slate disabled:pointer-events-none disabled:opacity-40";

// ─────────────────────────────────────────────
// ValidationErrors component
// ─────────────────────────────────────────────
function ValidationErrors({ errors }: { errors: string[] }) {
    if (!errors.length) return null;
    return (
        <div role="alert" className="flex items-start gap-3 p-4 bg-cg-error-subtle border border-cg-error-subtle rounded-xl text-sm text-cg-error-dark">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-cg-error" aria-hidden="true" />
            <div>
                <p className="font-medium mb-1">The template can&apos;t be published yet. Fix these items, then publish again:</p>
                <ul className="space-y-1 list-disc list-inside">
                    {errors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// LivePreview component
// ─────────────────────────────────────────────
function LivePreview({ template }: { template: TemplateData }) {
    const [activeSection, setActiveSection] = useState(0);

    const section = template.sections[activeSection];

    return (
        <div className="h-full flex flex-col bg-muted rounded-xl border border-border overflow-hidden" aria-label="Intake preview" role="region">
            {/* Preview header */}
            <div className="flex items-center gap-2 px-4 py-3 bg-card border-b border-border">
                <Bot className="h-4 w-4 text-cg-slate shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">ARIA: {template.name || "Untitled template"}</p>
                    <p className="text-xs text-muted-foreground">About {template.estimated_minutes} minutes</p>
                </div>
                <Badge variant="outline" className="text-xs text-cg-slate-dark border-cg-slate-tint bg-cg-slate-tint">Preview</Badge>
            </div>

            {/* Section picker */}
            {template.sections.length > 1 && (
                <div className="flex gap-1 px-3 py-2 bg-card border-b border-border overflow-x-auto" role="group" aria-label="Preview section">
                    {template.sections.map((s, i) => (
                        <button
                            key={s.id}
                            type="button"
                            aria-pressed={i === activeSection}
                            onClick={() => setActiveSection(i)}
                            className={`min-h-9 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${i === activeSection
                                    ? "bg-cg-slate text-white"
                                    : "bg-muted text-muted-foreground hover:bg-border"
                                }`}
                        >
                            {s.title || `Section ${i + 1}`}
                        </button>
                    ))}
                </div>
            )}

            {/* Chat preview */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* ARIA greeting */}
                <div className="flex items-start gap-2">
                    <Bot className="h-4 w-4 text-cg-slate shrink-0 mt-1" aria-hidden="true" />
                    <div className="bg-card rounded-xl rounded-tl-sm px-3 py-2 border border-border max-w-[85%]">
                        <p className="text-sm text-foreground">
                            {section
                                ? `Let's go through ${section.title}. ${section.description || "I'll guide you through each question."}`
                                : "Hi, I'm ARIA, your intake assistant. Let's get started."}
                        </p>
                    </div>
                </div>

                {/* Questions */}
                {section?.questions.map((q, qi) => (
                    <div key={q.id} className="space-y-2">
                        {/* ARIA asks */}
                        <div className="flex items-start gap-2">
                            <Bot className="h-4 w-4 text-cg-slate shrink-0 mt-1" aria-hidden="true" />
                            <div className="bg-card rounded-xl rounded-tl-sm px-3 py-2 border border-border max-w-[85%]">
                                <p className="text-sm text-foreground">
                                    {q.text || `Question ${qi + 1}`}
                                    {q.required && (
                                        <span className="text-cg-error ml-1">
                                            <span aria-hidden="true">*</span>
                                            <span className="sr-only">(required)</span>
                                        </span>
                                    )}
                                </p>
                            </div>
                        </div>
                        {/* Client response placeholder */}
                        <div className="flex justify-end">
                            <div className="bg-cg-slate text-white rounded-xl rounded-tr-sm px-3 py-2 max-w-[70%]">
                                {q.type === "yes_no" ? (
                                    <div className="flex gap-2">
                                        <span className="text-xs px-2 py-0.5 bg-white/20 rounded-full">Yes</span>
                                        <span className="text-xs px-2 py-0.5 bg-white/20 rounded-full">No</span>
                                    </div>
                                ) : q.type === "select" && q.options?.length ? (
                                    <p className="text-sm text-white italic">{q.options[0]}</p>
                                ) : (
                                    <p className="text-sm text-white italic">{q.placeholder || "Client's response"}</p>
                                )}
                            </div>
                        </div>
                    </div>
                ))}

                {!section && (
                    <div className="text-center py-8">
                        <MessageSquare className="h-8 w-8 mx-auto text-muted-foreground mb-2" aria-hidden="true" />
                        <p className="text-sm text-muted-foreground">Add a section and a question to see the preview.</p>
                    </div>
                )}

                {section?.questions.length === 0 && (
                    <div className="text-center py-4">
                        <p className="text-sm text-muted-foreground">No questions in this section yet. Questions you add will appear here.</p>
                    </div>
                )}
            </div>

            {/* Input bar (illustrative only) */}
            <div className="border-t border-border p-3 bg-card" aria-hidden="true">
                <div className="flex gap-2 bg-muted rounded-lg px-3 py-2 border border-border">
                    <span className="flex-1 text-sm text-muted-foreground">Client types a response here</span>
                    <div className="p-1 bg-cg-slate rounded-md opacity-50">
                        <ChevronRight className="h-3 w-3 text-white" />
                    </div>
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// QuestionEditor component
// ─────────────────────────────────────────────
function QuestionEditor({
    question,
    index,
    total,
    onUpdate,
    onDelete,
    onMove,
    onDragStart,
    onDragOver,
    onDrop,
    dragId,
}: {
    question: Question;
    index: number;
    total: number;
    onUpdate: (q: Question) => void;
    onDelete: () => void;
    onMove: (to: number) => void;
    onDragStart: (id: string) => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: (id: string) => void;
    dragId: string | null;
}) {
    const isDragging = dragId === question.id;
    const n = index + 1;

    const update = (patch: Partial<Question>) => onUpdate({ ...question, ...patch });

    return (
        <li
            draggable
            onDragStart={() => onDragStart(question.id)}
            onDragOver={(e) => { e.preventDefault(); onDragOver(e); }}
            onDrop={() => onDrop(question.id)}
            className={`group flex items-start gap-2 p-3 bg-card rounded-lg border transition-colors ${isDragging ? "opacity-40 border-cg-slate-light" : "border-border hover:border-cg-slate-light"
                }`}
        >
            {/* Drag handle (mouse) + move buttons (keyboard) */}
            <div className="flex flex-col items-center">
                <GripVertical className="h-4 w-4 mt-1 cursor-grab active:cursor-grabbing text-muted-foreground" aria-hidden="true" />
                <button type="button" className={ICON_BUTTON} onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move question ${n} up`}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={ICON_BUTTON} onClick={() => onMove(index + 1)} disabled={index === total - 1} aria-label={`Move question ${n} down`}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>

            <div className="flex-1 space-y-2">
                {/* Question text + type */}
                <div className="flex gap-2">
                    <div className="flex-1">
                        <Label htmlFor={`qtext-${question.id}`} className="sr-only">Question {n} text</Label>
                        <Input
                            id={`qtext-${question.id}`}
                            placeholder={`Question ${n}`}
                            value={question.text}
                            onChange={(e) => update({ text: e.target.value })}
                            className="text-sm border-border"
                        />
                    </div>
                    <Select value={question.type} onValueChange={(v) => update({ type: v as QuestionType })}>
                        <SelectTrigger className="w-40 text-sm border-border" aria-label={`Question ${n} answer type`}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="text">Short text</SelectItem>
                            <SelectItem value="textarea">Long text</SelectItem>
                            <SelectItem value="yes_no">Yes / no</SelectItem>
                            <SelectItem value="select">Dropdown</SelectItem>
                            <SelectItem value="multiple_choice">Multiple choice</SelectItem>
                            <SelectItem value="date">Date</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                {/* Placeholder */}
                {(question.type === "text" || question.type === "textarea") && (
                    <div>
                        <Label htmlFor={`qph-${question.id}`} className="text-xs text-muted-foreground">Placeholder hint (optional)</Label>
                        <Input
                            id={`qph-${question.id}`}
                            value={question.placeholder || ""}
                            onChange={(e) => update({ placeholder: e.target.value })}
                            className="text-sm border-border"
                        />
                    </div>
                )}

                {/* Options for select/multiple_choice */}
                {(question.type === "select" || question.type === "multiple_choice") && (
                    <div className="space-y-1">
                        <Label htmlFor={`qopt-${question.id}`} className="text-xs text-muted-foreground font-medium">Options (one per line)</Label>
                        <Textarea
                            id={`qopt-${question.id}`}
                            rows={3}
                            placeholder="Option A&#10;Option B&#10;Option C"
                            value={(question.options || []).join("\n")}
                            onChange={(e) => update({ options: e.target.value.split("\n").filter(Boolean) })}
                            className="text-sm border-border resize-none"
                        />
                    </div>
                )}

                {/* Required toggle */}
                <div className="flex items-center gap-2 min-h-11">
                    <input
                        type="checkbox"
                        id={`req-${question.id}`}
                        checked={question.required}
                        onChange={(e) => update({ required: e.target.checked })}
                        className="w-4 h-4 accent-cg-slate"
                    />
                    <label htmlFor={`req-${question.id}`} className="text-sm text-muted-foreground cursor-pointer">Required</label>
                </div>
            </div>

            {/* Delete */}
            <button
                type="button"
                aria-label={`Delete question ${n}`}
                onClick={onDelete}
                className={`${ICON_BUTTON} hover:text-cg-error opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
            >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
        </li>
    );
}

// ─────────────────────────────────────────────
// SectionEditor component
// ─────────────────────────────────────────────
function SectionEditor({
    section,
    index,
    total,
    onUpdate,
    onDelete,
    onMove,
    onDragStart,
    onDragOver,
    onDrop,
    dragSectionId,
}: {
    section: Section;
    index: number;
    total: number;
    onUpdate: (s: Section) => void;
    onDelete: () => void;
    onMove: (to: number) => void;
    onDragStart: (id: string) => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: (id: string) => void;
    dragSectionId: string | null;
}) {
    const [collapsed, setCollapsed] = useState(false);
    const [dragQId, setDragQId] = useState<string | null>(null);
    const n = index + 1;
    const sectionName = section.title || `Section ${n}`;

    const updateSection = (patch: Partial<Section>) => onUpdate({ ...section, ...patch });

    const addQuestion = () => {
        updateSection({ questions: [...section.questions, blankQuestion()] });
    };

    const updateQuestion = (qi: number, q: Question) => {
        const questions = [...section.questions];
        questions[qi] = q;
        updateSection({ questions });
    };

    const deleteQuestion = (qi: number) => {
        updateSection({ questions: section.questions.filter((_, i) => i !== qi) });
    };

    const moveQuestion = (from: number, to: number) => {
        updateSection({ questions: moveItem(section.questions, from, to) });
    };

    // DnD for questions within this section
    const handleQDragOver = (e: React.DragEvent) => { e.preventDefault(); };

    const handleQDrop = (targetId: string) => {
        if (!dragQId || dragQId === targetId) return;
        const fromIdx = section.questions.findIndex(q => q.id === dragQId);
        const toIdx = section.questions.findIndex(q => q.id === targetId);
        if (fromIdx === -1 || toIdx === -1) return;
        moveQuestion(fromIdx, toIdx);
        setDragQId(null);
    };

    const isDragging = dragSectionId === section.id;
    const qCount = section.questions.length;

    return (
        <li
            draggable
            onDragStart={() => onDragStart(section.id)}
            onDragOver={(e) => { e.preventDefault(); onDragOver(e); }}
            onDrop={() => onDrop(section.id)}
            className={`list-none border rounded-xl transition-colors ${isDragging ? "opacity-40 border-cg-slate-light bg-cg-slate-tint/20" : "border-border bg-card"
                }`}
        >
            {/* Section header */}
            <div className="flex items-center gap-1 p-3 border-b border-border">
                <GripVertical className="h-5 w-5 cursor-grab active:cursor-grabbing text-muted-foreground shrink-0" aria-hidden="true" />
                <button type="button" className={ICON_BUTTON} onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move ${sectionName} up`}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={ICON_BUTTON} onClick={() => onMove(index + 1)} disabled={index === total - 1} aria-label={`Move ${sectionName} down`}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>

                <div className="w-6 h-6 rounded-full bg-muted text-muted-foreground text-xs font-bold flex items-center justify-center shrink-0" aria-hidden="true">
                    {n}
                </div>

                <Label htmlFor={`stitle-${section.id}`} className="sr-only">Section {n} title</Label>
                <Input
                    id={`stitle-${section.id}`}
                    placeholder="Section title"
                    value={section.title}
                    onChange={(e) => updateSection({ title: e.target.value })}
                    className="flex-1 text-sm font-medium border-0 shadow-none px-1 bg-transparent"
                />

                <Badge variant="outline" className="text-xs shrink-0 border-border text-muted-foreground">
                    {qCount} {qCount === 1 ? "question" : "questions"}
                </Badge>

                <button
                    type="button"
                    aria-label={collapsed ? `Expand ${sectionName}` : `Collapse ${sectionName}`}
                    aria-expanded={!collapsed}
                    onClick={() => setCollapsed(!collapsed)}
                    className={ICON_BUTTON}
                >
                    {collapsed ? <ChevronRight className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                </button>

                {total > 1 && (
                    <button type="button" aria-label={`Delete ${sectionName}`} onClick={onDelete} className={`${ICON_BUTTON} hover:text-cg-error`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                )}
            </div>

            {!collapsed && (
                <div className="p-3 space-y-3">
                    {/* Section description */}
                    <div>
                        <Label htmlFor={`sdesc-${section.id}`} className="text-xs text-muted-foreground">Section description (optional)</Label>
                        <Input
                            id={`sdesc-${section.id}`}
                            value={section.description || ""}
                            onChange={(e) => updateSection({ description: e.target.value })}
                            className="text-sm border-border"
                        />
                    </div>

                    {/* Questions */}
                    <ul className="space-y-2" aria-label={`Questions in ${sectionName}`}>
                        {section.questions.map((q, qi) => (
                            <QuestionEditor
                                key={q.id}
                                question={q}
                                index={qi}
                                total={qCount}
                                onUpdate={(updated) => updateQuestion(qi, updated)}
                                onDelete={() => deleteQuestion(qi)}
                                onMove={(to) => moveQuestion(qi, to)}
                                onDragStart={setDragQId}
                                onDragOver={handleQDragOver}
                                onDrop={handleQDrop}
                                dragId={dragQId}
                            />
                        ))}
                    </ul>

                    {/* Add question */}
                    <button
                        type="button"
                        onClick={addQuestion}
                        className="w-full flex items-center justify-center gap-2 min-h-11 py-2.5 text-sm text-muted-foreground hover:text-cg-slate border border-dashed border-border hover:border-cg-slate-light rounded-lg transition-colors hover:bg-cg-slate-tint/30"
                    >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add question
                    </button>
                </div>
            )}
        </li>
    );
}

// ─────────────────────────────────────────────
// Main TemplateBuilder component
// ─────────────────────────────────────────────
export function TemplateBuilder({
    initialTemplate,
    onSaveDraft,
    onPublish,
    isSaving,
}: {
    initialTemplate: TemplateData;
    onSaveDraft: (t: TemplateData) => Promise<void>;
    onPublish: (t: TemplateData) => Promise<void>;
    isSaving: boolean;
}) {
    const [template, setTemplate] = useState<TemplateData>(initialTemplate);
    const [showPreview, setShowPreview] = useState(true);
    const [errors, setErrors] = useState<string[]>([]);
    const [dragSectionId, setDragSectionId] = useState<string | null>(null);

    const updateMeta = (patch: Partial<TemplateData>) => setTemplate(t => ({ ...t, ...patch }));

    const addSection = () => {
        setTemplate(t => ({ ...t, sections: [...t.sections, blankSection()] }));
    };

    const updateSection = (si: number, s: Section) => {
        setTemplate(t => {
            const sections = [...t.sections];
            sections[si] = s;
            return { ...t, sections };
        });
    };

    const deleteSection = (si: number) => {
        setTemplate(t => ({ ...t, sections: t.sections.filter((_, i) => i !== si) }));
    };

    const moveSection = (from: number, to: number) => {
        setTemplate(t => ({ ...t, sections: moveItem(t.sections, from, to) }));
    };

    // Section drag-and-drop
    const handleSectionDrop = (targetId: string) => {
        if (!dragSectionId || dragSectionId === targetId) return;
        setTemplate(t => {
            const fromIdx = t.sections.findIndex(s => s.id === dragSectionId);
            const toIdx = t.sections.findIndex(s => s.id === targetId);
            if (fromIdx === -1 || toIdx === -1) return t;
            return { ...t, sections: moveItem(t.sections, fromIdx, toIdx) };
        });
        setDragSectionId(null);
    };

    const validate = (): boolean => {
        const errs: string[] = [];
        if (!template.name.trim()) errs.push("Enter a template name.");
        if (template.sections.length === 0) errs.push("Add at least one section.");
        template.sections.forEach((s, si) => {
            if (!s.title.trim()) errs.push(`Give section ${si + 1} a title.`);
            if (s.questions.length === 0) errs.push(`Add at least one question to section "${s.title || si + 1}".`);
            s.questions.forEach((q, qi) => {
                if (!q.text.trim()) errs.push(`Enter the text for question ${qi + 1} in section "${s.title || si + 1}".`);
            });
        });
        setErrors(errs);
        return errs.length === 0;
    };

    const handleSaveDraft = async () => {
        setErrors([]);
        await onSaveDraft(template);
    };

    const handlePublish = async () => {
        if (!validate()) return;
        await onPublish(template);
    };

    const totalQuestions = template.sections.reduce((acc, s) => acc + s.questions.length, 0);

    return (
        <div className="flex flex-col h-[calc(100vh-8rem)]">
            {/* Top bar */}
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-border mb-4">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Label htmlFor="template-name" className="sr-only">Template name</Label>
                    <Input
                        id="template-name"
                        placeholder="Template name"
                        value={template.name}
                        onChange={(e) => updateMeta({ name: e.target.value })}
                        className="max-w-xs font-semibold text-foreground border-border focus:border-cg-slate-light"
                    />
                    <div className="hidden sm:flex items-center gap-1 text-sm text-muted-foreground">
                        <span>{template.sections.length} {template.sections.length === 1 ? "section" : "sections"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{totalQuestions} {totalQuestions === 1 ? "question" : "questions"}</span>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {/* Estimated time */}
                    <div className="flex items-center gap-1.5 border border-border rounded-lg px-2.5 min-h-11">
                        <label htmlFor="template-minutes" className="text-sm text-muted-foreground">Estimated</label>
                        <input
                            id="template-minutes"
                            type="number"
                            min={1}
                            max={120}
                            value={template.estimated_minutes}
                            onChange={(e) => updateMeta({ estimated_minutes: parseInt(e.target.value) || 5 })}
                            className="w-10 text-sm font-medium text-center bg-transparent text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-slate rounded"
                        />
                        <span className="text-sm text-muted-foreground">min</span>
                    </div>

                    {/* Preview toggle */}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowPreview(!showPreview)}
                        aria-pressed={showPreview}
                        className="gap-1.5 text-sm border-border min-h-11"
                    >
                        {showPreview ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                        {showPreview ? "Hide preview" : "Show preview"}
                    </Button>

                    {/* Save Draft */}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSaveDraft}
                        disabled={isSaving}
                        className="gap-1.5 text-sm border-border min-h-11"
                    >
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        Save draft
                    </Button>

                    {/* Publish */}
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={handlePublish}
                        disabled={isSaving}
                        className="gap-1.5 text-sm min-h-11"
                    >
                        <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                        Publish template
                    </Button>
                </div>
            </div>

            {/* Validation errors */}
            {errors.length > 0 && (
                <div className="mb-4">
                    <ValidationErrors errors={errors} />
                </div>
            )}

            {/* Body: sections list + live preview */}
            <div className={`flex gap-6 flex-1 min-h-0 ${showPreview ? "grid grid-cols-[1fr_380px]" : ""}`}>
                {/* Left: Sections */}
                <div className="flex flex-col min-h-0 overflow-y-auto space-y-3 pr-1">
                    {/* Template description */}
                    <div className="space-y-1">
                        <Label htmlFor="template-description" className="text-sm text-muted-foreground">Template description (optional)</Label>
                        <Input
                            id="template-description"
                            placeholder="Shown to professionals choosing this template"
                            value={template.description || ""}
                            onChange={(e) => updateMeta({ description: e.target.value })}
                            className="text-sm border-border"
                        />
                    </div>

                    {/* Sections */}
                    <ul className="space-y-3" aria-label="Template sections">
                        {template.sections.map((section, si) => (
                            <SectionEditor
                                key={section.id}
                                section={section}
                                index={si}
                                total={template.sections.length}
                                onUpdate={(s) => updateSection(si, s)}
                                onDelete={() => deleteSection(si)}
                                onMove={(to) => moveSection(si, to)}
                                onDragStart={setDragSectionId}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={handleSectionDrop}
                                dragSectionId={dragSectionId}
                            />
                        ))}
                    </ul>

                    {/* Add section */}
                    <button
                        type="button"
                        onClick={addSection}
                        className="w-full flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground hover:text-cg-slate border-2 border-dashed border-border hover:border-cg-slate-light rounded-xl transition-colors hover:bg-cg-slate-tint/20"
                    >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add section
                    </button>
                </div>

                {/* Right: Live Preview */}
                {showPreview && (
                    <div className="min-h-0">
                        <LivePreview template={template} />
                    </div>
                )}
            </div>
        </div>
    );
}
