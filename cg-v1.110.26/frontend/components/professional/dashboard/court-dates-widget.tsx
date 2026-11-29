"use client";

import Link from "next/link";
import { Calendar, ArrowRight, Gavel, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CourtEvent {
    id?: string;
    title: string;
    event_date: string;
    event_type?: string;
    start_time?: string;
    is_mandatory?: boolean;
    family_file_id?: string;
    [key: string]: unknown;
}

interface CourtDatesWidgetProps {
    events: CourtEvent[];
}

/** Parse "YYYY-MM-DD" as a local calendar day (not UTC midnight); fall back to Date parsing. */
function parseEventDate(dateStr: string): Date {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return new Date(dateStr);
}

function getDaysUntil(dateStr: string): number {
    const target = parseEventDate(dateStr);
    target.setHours(0, 0, 0, 0);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function formatDaysLabel(days: number): { label: string; urgent: boolean } {
    if (days < 0) {
        const n = Math.abs(days);
        return { label: `${n} ${n === 1 ? "day" : "days"} ago`, urgent: false };
    }
    if (days === 0) return { label: "Today", urgent: true };
    if (days === 1) return { label: "Tomorrow", urgent: true };
    if (days <= 7) return { label: `In ${days} days`, urgent: true };
    return { label: `In ${days} days`, urgent: false };
}

export function CourtDatesWidget({ events }: CourtDatesWidgetProps) {
    // Filter and sort for court-related events: show all court_event types first, then others
    const courtEvents = [...events]
        .filter((e) => {
            const type = (e.event_type || "").toLowerCase();
            return (
                type.includes("court") ||
                type.includes("hearing") ||
                type.includes("trial") ||
                type.includes("mediation") ||
                type.includes("judgment") ||
                e.is_mandatory
            );
        })
        .sort(
            (a, b) =>
                parseEventDate(a.event_date).getTime() - parseEventDate(b.event_date).getTime()
        )
        .slice(0, 5);

    if (courtEvents.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-10 text-center">
                <Calendar className="h-9 w-9 text-muted-foreground/40 mb-3" aria-hidden="true" />
                <p className="text-sm text-muted-foreground font-medium">
                    No court dates scheduled. Hearings and mediations you add to the calendar
                    appear here.
                </p>
                <Link
                    href="/professional/calendar"
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-3 h-11")}
                >
                    Open calendar
                </Link>
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <ul className="space-y-2">
                {courtEvents.map((event, i) => {
                    const date = parseEventDate(event.event_date);
                    const fullDate = date.toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                    });
                    const daysUntil = getDaysUntil(event.event_date);
                    const { label: daysLabel, urgent } = formatDaysLabel(daysUntil);
                    const href = event.family_file_id
                        ? `/professional/cases/${event.family_file_id}/timeline`
                        : "/professional/calendar";

                    return (
                        <li key={event.id || i}>
                            <Link
                                href={href}
                                className="group flex items-center gap-3 px-3 py-3 rounded-xl border border-transparent hover:bg-muted hover:border-border transition-colors"
                            >
                                {/* Date chip */}
                                <div
                                    className="flex flex-col items-center justify-center w-11 h-11 bg-cg-ink text-white rounded-xl shrink-0 surface-dark"
                                    aria-hidden="true"
                                >
                                    <span className="text-xs font-semibold text-white/80 leading-none">
                                        {date.toLocaleDateString("en-US", { month: "short" })}
                                    </span>
                                    <span className="text-lg font-bold leading-tight">
                                        {date.getDate()}
                                    </span>
                                </div>

                                {/* Content */}
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-foreground truncate group-hover:text-[var(--portal-primary)] transition-colors flex items-center gap-1.5">
                                        <Gavel className="h-3 w-3 text-muted-foreground shrink-0" aria-hidden="true" />
                                        {event.title}
                                    </p>
                                    <p className="sr-only">{fullDate}</p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                        <span
                                            className={`text-xs font-semibold ${urgent ? "text-cg-amber-dark" : "text-muted-foreground"}`}
                                        >
                                            {daysLabel}
                                        </span>
                                        {event.start_time && (
                                            <span className="text-xs text-muted-foreground">
                                                · {event.start_time}
                                            </span>
                                        )}
                                        {event.is_mandatory && (
                                            <Badge className="text-xs px-1.5 py-0 bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle flex items-center gap-0.5">
                                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                                Required
                                            </Badge>
                                        )}
                                    </div>
                                </div>

                                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors shrink-0" aria-hidden="true" />
                            </Link>
                        </li>
                    );
                })}
            </ul>

            <Link
                href="/professional/calendar"
                className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    "w-full h-11 text-sm text-muted-foreground hover:text-foreground"
                )}
            >
                View full calendar
                <ArrowRight className="ml-1 h-3 w-3" aria-hidden="true" />
            </Link>
        </div>
    );
}
