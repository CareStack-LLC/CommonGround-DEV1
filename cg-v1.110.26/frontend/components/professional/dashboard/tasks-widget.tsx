"use client";

import { useState, useEffect } from "react";
import {
    CheckCircle2,
    Circle,
    Trash2,
    Plus,
    AlertCircle,
    Clock,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Task {
    id: string;
    title: string;
    description?: string;
    case_id?: string;
    due_date?: string;
    priority: "low" | "medium" | "high" | "urgent";
    completed: boolean;
    completed_at?: string;
    created_at: string;
}

const PRIORITY_COLORS: Record<string, string> = {
    urgent: "bg-cg-error-subtle text-cg-error-dark border-cg-error-subtle",
    high: "bg-cg-amber-subtle text-cg-amber-deep border-cg-amber-tint",
    medium: "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
    low: "bg-muted text-muted-foreground border-border",
};

const PRIORITY_LABELS: Record<string, string> = {
    urgent: "Urgent",
    high: "High priority",
    medium: "Medium priority",
    low: "Low priority",
};

/** Parse "YYYY-MM-DD" as a local calendar day (not UTC midnight). */
function parseDueDate(dateStr: string): Date {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return new Date(dateStr);
}

function formatDueDate(dateStr?: string) {
    if (!dateStr) return null;
    const d = parseDueDate(dateStr);
    if (Number.isNaN(d.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(d);
    due.setHours(0, 0, 0, 0);
    const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    const fullDate = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    if (diffDays < 0) return { label: `Overdue · was due ${fullDate}`, color: "text-cg-amber-dark" };
    if (diffDays === 0) return { label: "Due today", color: "text-cg-amber-dark" };
    if (diffDays === 1) return { label: "Due tomorrow", color: "text-cg-amber-dark" };
    return { label: `Due ${fullDate}`, color: "text-muted-foreground" };
}

interface AddTaskModalProps {
    open: boolean;
    onClose: () => void;
    onCreated: (task: Task) => void;
    token: string | null;
}

function AddTaskModal({ open, onClose, onCreated, token }: AddTaskModalProps) {
    const [title, setTitle] = useState("");
    const [priority, setPriority] = useState<string>("medium");
    const [dueDate, setDueDate] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async () => {
        if (!title.trim()) { setError("Enter a task title to continue."); return; }
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/tasks`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    title: title.trim(),
                    priority,
                    due_date: dueDate || undefined,
                }),
            });
            if (!res.ok) {
                setError("We couldn't create this task. Try again in a moment.");
                return;
            }
            const created: Task = await res.json();
            onCreated(created);
            setTitle(""); setPriority("medium"); setDueDate("");
            onClose();
        } catch {
            setError("We couldn't create this task. Check your connection and try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Add task</DialogTitle>
                    <DialogDescription>Tasks are private to you.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    {error && (
                        <div role="alert" className="flex items-center gap-2 text-cg-error text-sm bg-cg-error-subtle p-3 rounded-lg">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {error}
                        </div>
                    )}
                    <div className="space-y-1.5">
                        <Label htmlFor="task-title">Task title (required)</Label>
                        <Input
                            id="task-title"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            required
                            placeholder="e.g. Review compliance report for Smith case"
                            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                            autoFocus
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="task-priority" id="task-priority-label">Priority</Label>
                            <Select value={priority} onValueChange={setPriority}>
                                <SelectTrigger id="task-priority" aria-labelledby="task-priority-label">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="urgent">Urgent</SelectItem>
                                    <SelectItem value="high">High</SelectItem>
                                    <SelectItem value="medium">Medium</SelectItem>
                                    <SelectItem value="low">Low</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="task-due">Due date</Label>
                            <Input
                                id="task-due"
                                type="date"
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                            />
                        </div>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={loading}>
                        Cancel
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={loading || !title.trim()}
                    >
                        {loading ? "Creating task…" : "Create task"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

interface TasksWidgetProps {
    token: string | null;
}

export function TasksWidget({ token }: TasksWidgetProps) {
    const [tasks, setTasks] = useState<Task[]>([]);
    const [hasLoaded, setHasLoaded] = useState(false);
    const [showAddModal, setShowAddModal] = useState(false);
    const [filterCompleted, setFilterCompleted] = useState(false);
    // Bumped to refetch the list (after a toggle or a failed delete).
    const [reloadCount, setReloadCount] = useState(0);
    const loading = !hasLoaded;

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        const params = filterCompleted ? "?completed=true" : "?completed=false";
        fetch(`${API_BASE}/api/v1/professional/tasks${params}`, {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then(async (res) => {
                if (!res.ok) return;
                const data: Task[] = await res.json();
                if (!cancelled) setTasks(data);
            })
            .catch((e) => console.error("Error fetching tasks:", e))
            .finally(() => {
                if (!cancelled) setHasLoaded(true);
            });
        return () => {
            cancelled = true;
        };
    }, [token, filterCompleted, reloadCount]);

    const fetchTasks = () => setReloadCount((c) => c + 1);

    const toggleComplete = async (task: Task) => {
        if (!token) return;
        const optimistic = tasks.map((t) =>
            t.id === task.id ? { ...t, completed: !t.completed } : t
        );
        setTasks(optimistic);
        try {
            await fetch(`${API_BASE}/api/v1/professional/tasks/${task.id}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ completed: !task.completed }),
            });
            // Refetch to sync
            fetchTasks();
        } catch (e) {
            console.error("Error updating task:", e);
            setTasks(tasks); // revert on error
        }
    };

    const deleteTask = async (taskId: string) => {
        if (!token) return;
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
        try {
            await fetch(`${API_BASE}/api/v1/professional/tasks/${taskId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            });
        } catch (e) {
            console.error("Error deleting task:", e);
            fetchTasks();
        }
    };

    const pendingCount = tasks.filter((t) => !t.completed).length;

    return (
        <>
            <AddTaskModal
                open={showAddModal}
                onClose={() => setShowAddModal(false)}
                onCreated={(task) => {
                    setTasks((prev) => [task, ...prev]);
                    setShowAddModal(false);
                }}
                token={token}
            />
            <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <div>
                        <CardTitle className="text-lg flex items-center gap-2">
                            <CheckCircle2 className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
                            My tasks
                        </CardTitle>
                        <CardDescription>
                            {loading ? "Loading your tasks…" : `${pendingCount} open task${pendingCount !== 1 ? "s" : ""}`}
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-11 text-sm text-muted-foreground"
                            aria-pressed={filterCompleted}
                            onClick={() => setFilterCompleted((p) => !p)}
                        >
                            {filterCompleted ? "Show open tasks" : "Show completed tasks"}
                        </Button>
                        <Button
                            size="sm"
                            className="h-11 gap-1.5"
                            onClick={() => setShowAddModal(true)}
                        >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Add task
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    {loading ? (
                        <div className="space-y-3" role="status">
                            <span className="sr-only">Loading your tasks…</span>
                            {[1, 2, 3].map((i) => (
                                <div key={i} className="h-12 bg-muted rounded-lg animate-pulse" aria-hidden="true" />
                            ))}
                        </div>
                    ) : tasks.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">
                            <CheckCircle2 className="h-12 w-12 mx-auto mb-3 opacity-30" aria-hidden="true" />
                            <p className="text-sm">
                                {filterCompleted
                                    ? "No completed tasks. Tasks you mark as done appear here."
                                    : "No open tasks. Tasks you add appear here."}
                            </p>
                            {!filterCompleted && (
                                <Button
                                    variant="link"
                                    size="sm"
                                    className="text-[var(--portal-primary)] mt-1 h-11"
                                    onClick={() => setShowAddModal(true)}
                                >
                                    Add a task
                                </Button>
                            )}
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {tasks.map((task) => {
                                const due = formatDueDate(task.due_date);
                                return (
                                    <li
                                        key={task.id}
                                        className={`group flex items-start gap-3 p-3 rounded-lg border transition-colors
                      ${task.completed
                                                ? "bg-muted border-border"
                                                : "bg-card border-border hover:border-cg-sage/30"
                                            }`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggleComplete(task)}
                                            aria-pressed={task.completed}
                                            aria-label={task.completed ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
                                            className="-m-3 flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-[var(--portal-primary)] transition-colors"
                                        >
                                            {task.completed ? (
                                                <CheckCircle2 className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
                                            ) : (
                                                <Circle className="h-5 w-5" aria-hidden="true" />
                                            )}
                                        </button>
                                        <div className="flex-1 min-w-0">
                                            <p
                                                className={`text-sm font-medium ${task.completed ? "line-through text-muted-foreground" : "text-foreground"
                                                    }`}
                                            >
                                                {task.title}
                                            </p>
                                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                <Badge
                                                    variant="outline"
                                                    className={`text-xs border ${PRIORITY_COLORS[task.priority]}`}
                                                >
                                                    {PRIORITY_LABELS[task.priority] ?? task.priority}
                                                </Badge>
                                                {due && (
                                                    <span className={`text-xs flex items-center gap-0.5 ${due.color}`}>
                                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                                        {due.label}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            aria-label={`Delete task "${task.title}"`}
                                            onClick={() => deleteTask(task.id)}
                                            className="-m-3 flex h-11 w-11 shrink-0 items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-cg-error transition-opacity"
                                        >
                                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </CardContent>
            </Card>
        </>
    );
}
