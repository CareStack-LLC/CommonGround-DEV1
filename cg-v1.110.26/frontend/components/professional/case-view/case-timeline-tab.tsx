"use client";

import { useState, useEffect } from "react";
import {
    Clock,
    MessageSquare,
    Calendar,
    FileText,
    Scale,
    Bot,
    RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface TimelineEvent {
    id: string;
    event_type: string;
    title: string;
    description?: string;
    timestamp: string;
    metadata?: Record<string, unknown>;
    severity?: string;
    status?: string;
}

const EVENT_TYPES = [
    { value: "message", label: "Messages", icon: MessageSquare },
    { value: "exchange", label: "Handoffs", icon: Calendar },
    { value: "agreement", label: "Agreement", icon: FileText },
    { value: "court", label: "Court events", icon: Scale },
    { value: "aria", label: "ARIA flags", icon: Bot },
];

async function loadTimeline(familyFileId: string, token: string, types: string[]): Promise<TimelineEvent[]> {
    const queryParams = new URLSearchParams();
    types.forEach((t) => queryParams.append("event_types", t));
    queryParams.append("limit", "50");
    try {
        const response = await fetch(
            `${API_BASE}/api/v1/professional/cases/${familyFileId}/timeline?${queryParams.toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        if (response.ok) {
            const data = await response.json();
            return data.events || [];
        }
    } catch (error) {
        console.error("Error fetching timeline:", error);
    }
    return [];
}

export function CaseTimelineTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [events, setEvents] = useState<TimelineEvent[]>([]);
    const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${selectedTypes.join(",")}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadTimeline(familyFileId, token, selectedTypes).then((result) => {
            if (cancelled) return;
            setEvents(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, selectedTypes, requestKey]);

    const toggleEventType = (type: string) => {
        setSelectedTypes((prev) =>
            prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
        );
    };

    const groupEventsByDate = (events: TimelineEvent[]) => {
        const groups: Record<string, TimelineEvent[]> = {};
        events.forEach((event) => {
            const date = new Date(event.timestamp).toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
            });
            if (!groups[date]) groups[date] = [];
            groups[date].push(event);
        });
        return groups;
    };

    const groupedEvents = groupEventsByDate(events);

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter timeline by event type">
                    {EVENT_TYPES.map((type) => {
                        const active = selectedTypes.includes(type.value);
                        return (
                            <Button
                                key={type.value}
                                type="button"
                                variant={active ? "default" : "outline"}
                                size="sm"
                                aria-pressed={active}
                                onClick={() => toggleEventType(type.value)}
                            >
                                <type.icon className="h-3.5 w-3.5" aria-hidden="true" />
                                {type.label}
                            </Button>
                        );
                    })}
                </div>
                <Button
                    type="button"
                    aria-label="Refresh timeline"
                    variant="outline"
                    size="icon"
                    onClick={() => setReloadCount((n) => n + 1)}
                >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </Button>
            </div>

            {isLoading ? (
                <div className="flex items-center justify-center gap-3 py-12" role="status">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-muted-foreground">Loading the case timeline…</span>
                </div>
            ) : events.length > 0 ? (
                <div className="space-y-6 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-border">
                    <p className="sr-only">{events.length} {events.length === 1 ? "event" : "events"} shown.</p>
                    {Object.entries(groupedEvents).map(([date, dateEvents]) => (
                        <section key={date} className="relative" aria-label={date}>
                            <div className="md:flex md:items-center md:justify-center mb-4">
                                <h3 className="inline-block bg-muted text-muted-foreground text-xs font-bold px-3 py-1 rounded-full border border-border relative z-10">
                                    {date} · {dateEvents.length} {dateEvents.length === 1 ? "event" : "events"}
                                </h3>
                            </div>
                            <ul className="space-y-4">
                                {dateEvents.map((event) => (
                                    <TimelineItem key={event.id} event={event} />
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            ) : (
                <div className="text-center py-12 bg-muted rounded-xl border border-dashed border-border">
                    <Clock className="h-12 w-12 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                    {selectedTypes.length > 0 ? (
                        <>
                            <p className="text-foreground font-medium mb-4">No events match these filters.</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedTypes([])}>
                                Clear filters
                            </Button>
                        </>
                    ) : (
                        <p className="text-foreground font-medium">
                            No events recorded yet. Messages, handoffs, agreement changes and court events will appear here.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

const EVENT_TYPE_LABELS: Record<string, string> = {
    message: "Message",
    exchange: "Handoff",
    agreement: "Agreement",
    court: "Court event",
    aria: "ARIA flag",
};

function TimelineItem({ event }: { event: TimelineEvent }) {
    const getEventIcon = (type: string) => {
        const iconMap: Record<string, React.ReactNode> = {
            message: <MessageSquare className="h-4 w-4" aria-hidden="true" />,
            exchange: <Calendar className="h-4 w-4" aria-hidden="true" />,
            agreement: <FileText className="h-4 w-4" aria-hidden="true" />,
            court: <Scale className="h-4 w-4" aria-hidden="true" />,
            aria: <Bot className="h-4 w-4" aria-hidden="true" />,
        };
        return iconMap[type] || <Clock className="h-4 w-4" aria-hidden="true" />;
    };

    const getEventColor = (type: string) => {
        const colorMap: Record<string, string> = {
            message: "bg-cg-slate-subtle text-cg-slate border-border",
            exchange: "bg-cg-amber-subtle text-cg-amber border-border",
            agreement: "bg-muted text-muted-foreground border-border",
            court: "bg-cg-slate-subtle text-cg-slate border-border",
            aria: "bg-cg-sage-subtle text-cg-sage-dark border-border",
        };
        return colorMap[type] || "bg-muted text-muted-foreground border-border";
    };

    const when = new Date(event.timestamp);
    const label = EVENT_TYPE_LABELS[event.event_type] ?? event.event_type.replace(/_/g, " ");

    return (
        <li className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group">
            <div className="flex items-center justify-center w-10 h-10 rounded-full border border-card bg-muted text-foreground shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 z-10">
                {getEventIcon(event.event_type)}
            </div>

            <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between gap-2 mb-1">
                    <time
                        dateTime={event.timestamp}
                        className="text-xs font-bold text-cg-slate"
                        title={when.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })}
                    >
                        {when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                    </time>
                    <Badge variant="outline" className={`text-xs ${getEventColor(event.event_type)}`}>
                        {label}
                    </Badge>
                </div>
                <h4 className="text-sm font-bold text-foreground mb-1">{event.title}</h4>
                {event.description && (
                    <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2">
                        {event.description}
                    </p>
                )}
            </div>
        </li>
    );
}
