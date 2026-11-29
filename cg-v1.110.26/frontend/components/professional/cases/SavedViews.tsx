"use client";

import { useState, useEffect } from "react";
import { LayoutList, Plus, Star, Trash2, Check, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem,
    DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
export interface SavedView {
    id: string;
    name: string;
    view_type: string;
    filters: Record<string, string>;
    is_default: boolean;
}

interface SavedViewsProps {
    token: string;
    activeFilters: Record<string, string>;   // current filter state from parent
    onApplyView: (filters: Record<string, string>, viewId: string) => void;
    activeViewId: string | null;
}

// Static system views (always present)
const SYSTEM_VIEWS: SavedView[] = [
    { id: "sys_my_cases", name: "My cases", view_type: "cases", filters: { status: "active" }, is_default: true },
    { id: "sys_urgent", name: "Urgent", view_type: "cases", filters: { urgency: "urgent" }, is_default: false },
    { id: "sys_dv", name: "DV flagged", view_type: "cases", filters: { aria_risk: "high" }, is_default: false },
    { id: "sys_court", name: "Court this week", view_type: "cases", filters: { court_date: "7" }, is_default: false },
];

async function fetchSavedViews(token: string): Promise<SavedView[]> {
    try {
        const res = await fetch(`${API_BASE}/api/v1/professional/saved-views?view_type=cases`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
            const data = await res.json();
            return Array.isArray(data) ? data : data.items || [];
        }
    } catch { /* use empty user views */ }
    return [];
}

// ─────────────────────────────────────────────
// SavedViews component
// ─────────────────────────────────────────────
export function SavedViews({ token, activeFilters, onApplyView, activeViewId }: SavedViewsProps) {
    const { toast } = useToast();
    const [userViews, setUserViews] = useState<SavedView[]>([]);
    const [showSaveDialog, setShowSaveDialog] = useState(false);
    const [saveName, setSaveName] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    const allViews = [...SYSTEM_VIEWS, ...userViews];

    // Load saved views
    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        fetchSavedViews(token).then((views) => {
            if (!cancelled) setUserViews(views);
        });
        return () => {
            cancelled = true;
        };
    }, [token]);

    const handleSave = async () => {
        if (!saveName.trim()) return;
        setIsSaving(true);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/saved-views`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    name: saveName.trim(),
                    view_type: "cases",
                    filters: activeFilters,
                    is_default: false,
                }),
            });
            if (res.ok) {
                const created = await res.json();
                setUserViews(vs => [...vs, created]);
                toast({ title: "View saved.", description: `"${saveName.trim()}" is now in your saved views.` });
                setShowSaveDialog(false);
                setSaveName("");
            } else {
                toast({ title: "We couldn't save this view.", description: "Try again in a moment.", variant: "destructive" });
            }
        } catch {
            toast({ title: "We couldn't save this view.", description: "Check your connection and try again.", variant: "destructive" });
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (viewId: string) => {
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/saved-views/${viewId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok && res.status !== 404) {
                toast({ title: "We couldn't delete this view.", description: "Try again in a moment.", variant: "destructive" });
                return;
            }
            setUserViews(vs => vs.filter(v => v.id !== viewId));
            toast({ title: "View deleted." });
        } catch {
            toast({ title: "We couldn't delete this view.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    const handleSetDefault = async (viewId: string) => {
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/saved-views/${viewId}/default`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) {
                toast({ title: "We couldn't change the default view.", description: "Try again in a moment.", variant: "destructive" });
                return;
            }
            setUserViews(vs => vs.map(v => ({ ...v, is_default: v.id === viewId })));
            toast({ title: "Default view updated." });
        } catch {
            toast({ title: "We couldn't change the default view.", description: "Check your connection and try again.", variant: "destructive" });
        }
    };

    return (
        <>
            <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Saved views">
                <LayoutList className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />

                {/* View pills */}
                {allViews.map(view => (
                    <div key={view.id} className="flex items-center group relative">
                        <button
                            type="button"
                            aria-pressed={activeViewId === view.id}
                            onClick={() => onApplyView(view.filters, view.id)}
                            className={`flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${activeViewId === view.id
                                    ? "bg-[var(--portal-primary)] text-white border-[var(--portal-primary)]"
                                    : "bg-card text-foreground border-border hover:bg-muted"
                                }`}
                        >
                            {view.is_default && (
                                <>
                                    <Star className="h-3 w-3" aria-hidden="true" />
                                    <span className="sr-only">Default view:</span>
                                </>
                            )}
                            {view.name}
                        </button>

                        {/* Actions for user views only */}
                        {!view.id.startsWith("sys_") && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label={`Options for view ${view.name}`}
                                        className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center bg-card border border-border rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
                                    >
                                        <MoreHorizontal className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="text-sm">
                                    <DropdownMenuItem onClick={() => handleSetDefault(view.id)}>
                                        <Star className="h-3.5 w-3.5 mr-2" aria-hidden="true" />
                                        Set as default view
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-cg-error" onClick={() => handleDelete(view.id)}>
                                        <Trash2 className="h-3.5 w-3.5 mr-2" aria-hidden="true" />
                                        Delete view
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                ))}

                {/* Save current filters as view */}
                <button
                    type="button"
                    onClick={() => setShowSaveDialog(true)}
                    className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 text-sm text-muted-foreground hover:text-[var(--portal-primary)] border border-dashed border-border hover:border-[var(--portal-primary)] rounded-full transition-colors"
                >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Save current filters
                </button>
            </div>

            {/* Save dialog */}
            <Dialog open={showSaveDialog} onOpenChange={setShowSaveDialog}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Save current filters</DialogTitle>
                        <DialogDescription>Name this view so you can apply these filters again later.</DialogDescription>
                    </DialogHeader>
                    <div className="py-2 space-y-2">
                        <Label htmlFor="saved-view-name">View name</Label>
                        <Input
                            id="saved-view-name"
                            placeholder="For example, urgent cases"
                            value={saveName}
                            onChange={(e) => setSaveName(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleSave()}
                            autoFocus
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setShowSaveDialog(false)}>Cancel</Button>
                        <Button type="button" onClick={handleSave} disabled={!saveName.trim() || isSaving}>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            {isSaving ? "Saving view…" : "Save view"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
