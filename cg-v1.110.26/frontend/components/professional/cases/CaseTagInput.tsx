"use client";

import { useState, useEffect, useRef, useMemo, useId } from "react";
import { Tag, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Predefined tag color palette cycling
const TAG_COLORS = [
    "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
    "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-tint",
    "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-tint",
    "bg-cg-amber-subtle text-cg-amber-deep border-cg-amber-tint",
    "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle",
    "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-tint",
];

function tagColor(tag: string) {
    let hash = 0;
    for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + (hash << 5) - hash;
    return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

interface CaseTagInputProps {
    caseId: string;
    token: string;
    /** Optionally pass a list of all existing tags for autocomplete */
    allTags?: string[];
    /** Called when tags change so parent can update filter state */
    onChange?: (tags: string[]) => void;
    compact?: boolean;
}

export function CaseTagInput({ caseId, token, allTags = [], onChange, compact = false }: CaseTagInputProps) {
    const { toast } = useToast();
    const [tags, setTags] = useState<string[]>([]);
    const [inputValue, setInputValue] = useState("");
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [isAdding, setIsAdding] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const inputId = useId();
    const onChangeRef = useRef(onChange);
    useEffect(() => {
        onChangeRef.current = onChange;
    });

    // Load existing tags for this case
    useEffect(() => {
        if (!token || !caseId) return;
        const load = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/v1/professional/cases/${caseId}/tags`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (res.ok) {
                    const data = await res.json();
                    const loadedTags: string[] = Array.isArray(data)
                        ? data.map((t: string | { tag: string }) => typeof t === "string" ? t : t.tag)
                        : [];
                    setTags(loadedTags);
                    onChangeRef.current?.(loadedTags);
                }
            } catch { /* ignore load errors */ }
        };
        load();
    }, [caseId, token]);

    // Filter suggestions (derived, not stored)
    const suggestions = useMemo(() => {
        if (!inputValue.trim()) return [];
        return allTags
            .filter(t => t.toLowerCase().includes(inputValue.toLowerCase()) && !tags.includes(t))
            .slice(0, 6);
    }, [inputValue, allTags, tags]);

    const addTag = async (tag: string) => {
        const trimmed = tag.trim().toLowerCase();
        if (!trimmed || tags.includes(trimmed)) return;
        setIsAdding(true);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/cases/${caseId}/tags`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ tag: trimmed }),
            });
            if (res.ok || res.status === 409) {
                // 409 = already exists (unique constraint) — treat as success
                const newTags = [...tags, trimmed];
                setTags(newTags);
                onChange?.(newTags);
            } else {
                toast({ title: "We couldn't add this tag.", description: "Try again in a moment.", variant: "destructive" });
            }
        } catch {
            toast({ title: "We couldn't add this tag.", description: "Check your connection and try again.", variant: "destructive" });
        } finally {
            setIsAdding(false);
            setInputValue("");
            setShowSuggestions(false);
        }
    };

    const removeTag = async (tag: string) => {
        try {
            const res = await fetch(
                `${API_BASE}/api/v1/professional/cases/${caseId}/tags/${encodeURIComponent(tag)}`,
                { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
            );
            if (!res.ok && res.status !== 404) {
                toast({ title: "We couldn't remove this tag.", description: "Try again in a moment.", variant: "destructive" });
                return;
            }
            const newTags = tags.filter(t => t !== tag);
            setTags(newTags);
            onChange?.(newTags);
        } catch {
            toast({ title: "We couldn't remove this tag.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            addTag(inputValue);
        } else if (e.key === "Backspace" && !inputValue && tags.length > 0) {
            removeTag(tags[tags.length - 1]);
        } else if (e.key === "Escape") {
            setShowSuggestions(false);
        }
    };

    if (compact && tags.length === 0) {
        // In compact mode don't show if no tags
        return null;
    }

    return (
        <div className="relative">
            {!compact && (
                <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-foreground">
                    Case tags
                </label>
            )}
            <div
                className={`flex flex-wrap items-center gap-1.5 ${compact ? "" : "min-h-[44px] border border-border rounded-xl px-3 py-2 bg-card focus-within:border-cg-sage transition-colors"}`}
            >
                <Tag className={`shrink-0 text-muted-foreground ${compact ? "h-3 w-3" : "h-3.5 w-3.5"}`} aria-hidden="true" />

                {/* Existing tags */}
                {tags.map(tag => (
                    <Badge
                        key={tag}
                        variant="outline"
                        className={`text-xs gap-1 border ${tagColor(tag)} pr-1`}
                    >
                        {tag}
                        {!compact && (
                            <button
                                type="button"
                                aria-label={`Remove tag ${tag}`}
                                onClick={(e) => { e.stopPropagation(); removeTag(tag); }}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-muted transition-colors"
                            >
                                <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                        )}
                    </Badge>
                ))}

                {/* Input */}
                {!compact && (
                    <input
                        ref={inputRef}
                        id={inputId}
                        value={inputValue}
                        onChange={(e) => { setInputValue(e.target.value); setShowSuggestions(true); }}
                        onKeyDown={handleKeyDown}
                        onFocus={() => setShowSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                        placeholder={tags.length === 0 ? "Type a tag and press Enter" : ""}
                        disabled={isAdding}
                        className="flex-1 min-w-[80px] text-sm outline-none bg-transparent placeholder:text-muted-foreground"
                    />
                )}
            </div>

            {/* Autocomplete dropdown */}
            {showSuggestions && (suggestions.length > 0 || inputValue.trim()) && (
                <div className="absolute top-full left-0 mt-1 z-50 w-full max-w-xs bg-card border border-border rounded-xl shadow-[var(--portal-shadow-md)] py-1">
                    {suggestions.map(s => (
                        <button
                            key={s}
                            type="button"
                            className="w-full text-left px-3 py-2 min-h-[44px] text-sm hover:bg-muted flex items-center gap-2"
                            onMouseDown={() => addTag(s)}
                        >
                            <Badge variant="outline" className={`text-xs border ${tagColor(s)}`}>{s}</Badge>
                        </button>
                    ))}
                    {inputValue.trim() && !tags.includes(inputValue.trim().toLowerCase()) && (
                        <button
                            type="button"
                            className="w-full text-left px-3 py-2 min-h-[44px] text-sm text-muted-foreground hover:bg-muted flex items-center gap-2 border-t border-border"
                            onMouseDown={() => addTag(inputValue)}
                        >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Create tag &ldquo;{inputValue.trim()}&rdquo;
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
