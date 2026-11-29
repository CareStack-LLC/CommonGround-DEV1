"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  MessageSquare,
  Calendar,
  FileText,
  Scale,
  Filter,
  Bot,
  Download,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface TimelineEventMetadata {
  sender?: string;
  location?: string;
  intervention_type?: string;
  [key: string]: unknown;
}

interface TimelineEvent {
  id: string;
  event_type: string;
  title: string;
  description?: string;
  timestamp: string;
  metadata?: TimelineEventMetadata;
  severity?: string;
  status?: string;
}

interface TimelineSummary {
  total_events: number;
  messages: number;
  exchanges: number;
  agreements: number;
  court_events: number;
  aria_interventions: number;
}

const EVENT_TYPES = [
  { value: "message", label: "Messages", icon: MessageSquare },
  { value: "exchange", label: "Handoffs", icon: Calendar },
  { value: "agreement", label: "Agreement", icon: FileText },
  { value: "court", label: "Court events", icon: Scale },
  { value: "aria", label: "ARIA flags", icon: Bot },
];

export default function CaseTimelinePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [summary, setSummary] = useState<TimelineSummary | null>(null);
  const [selectedTypes, setSelectedTypes] = useState<string[]>(
    searchParams.get("types")?.split(",") || []
  );

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}|${selectedTypes.join(",")}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchTimeline = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}|${selectedTypes.join(",")}`;
    const headers = { Authorization: `Bearer ${token}` };

    return (async () => {
      // Build query params
      const queryParams = new URLSearchParams();
      selectedTypes.forEach((t) => queryParams.append("event_types", t));
      queryParams.append("limit", "100");

      // Fetch timeline events
      const response = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/timeline?${queryParams.toString()}`,
        { headers }
      );
      if (response.ok) {
        const data = await response.json();
        setEvents(data.events || []);
      }

      // Fetch summary
      const summaryResponse = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/timeline/summary`,
        { headers }
      );
      if (summaryResponse.ok) {
        setSummary(await summaryResponse.json());
      }
    })()
      .catch((error) => {
        console.error("Error fetching timeline:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token, selectedTypes]);

  useEffect(() => {
    fetchTimeline();
  }, [fetchTimeline]);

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
      {/* Back link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm font-sans text-foreground hover:text-cg-slate font-semibold"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case file
      </Link>

      {/* Header */}
      <div className="rounded-[var(--portal-radius-md)] bg-card border border-slate-200 border-t-[3px] border-t-foreground px-8 py-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-5">
            <Clock className="h-8 w-8 text-foreground shrink-0 mt-1" strokeWidth={1.5} aria-hidden="true" />
            <div>
              <h1 className="font-serif text-3xl lg:text-4xl font-bold text-foreground leading-tight tracking-tight">
                Case timeline
              </h1>
              <p className="font-sans text-sm text-muted-foreground mt-2">
                Every recorded case event, newest first, grouped by date.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={fetchTimeline} className="font-sans">
              <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
              Refresh timeline
            </Button>
            <Link
              href={`/professional/cases/${familyFileId}/exports`}
              className={buttonVariants({ variant: "outline", className: "font-sans" })}
            >
              <Download className="h-4 w-4 mr-2" aria-hidden="true" />
              Export court package
            </Link>
          </div>
        </div>
      </div>

      {/* Summary stats (each one filters the timeline) */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3" role="group" aria-label="Event counts. Select one to filter the timeline.">
          <SummaryCard
            label="Total events"
            value={summary.total_events}
            icon={<Clock className="h-4 w-4" aria-hidden="true" />}
            active={selectedTypes.length === 0}
            onClick={() => setSelectedTypes([])}
          />
          <SummaryCard
            label="Messages"
            value={summary.messages}
            icon={<MessageSquare className="h-4 w-4" aria-hidden="true" />}
            active={selectedTypes.includes("message")}
            onClick={() => toggleEventType("message")}
          />
          <SummaryCard
            label="Handoffs"
            value={summary.exchanges}
            icon={<Calendar className="h-4 w-4" aria-hidden="true" />}
            active={selectedTypes.includes("exchange")}
            onClick={() => toggleEventType("exchange")}
          />
          <SummaryCard
            label="Court events"
            value={summary.court_events}
            icon={<Scale className="h-4 w-4" aria-hidden="true" />}
            active={selectedTypes.includes("court")}
            onClick={() => toggleEventType("court")}
          />
          <SummaryCard
            label="ARIA flags"
            value={summary.aria_interventions}
            icon={<Bot className="h-4 w-4" aria-hidden="true" />}
            active={selectedTypes.includes("aria")}
            onClick={() => toggleEventType("aria")}
          />
        </div>
      )}

      {/* Filters */}
      <Card className="border border-slate-200 bg-card">
        <CardContent className="py-3">
          <div className="flex flex-wrap items-center gap-4" role="group" aria-labelledby="timeline-filter-label">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span id="timeline-filter-label" className="font-sans text-sm font-semibold text-slate-900">Filter by type:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {EVENT_TYPES.map((type) => {
                const isActive = selectedTypes.includes(type.value);
                return (
                  <Button
                    key={type.value}
                    variant={isActive ? "default" : "outline"}
                    onClick={() => toggleEventType(type.value)}
                    aria-pressed={isActive}
                    className={isActive ? "bg-foreground hover:bg-cg-slate text-white font-sans font-semibold" : "font-sans"}
                  >
                    <type.icon className="h-4 w-4 mr-1.5" aria-hidden="true" />
                    {type.label}
                  </Button>
                );
              })}
              {selectedTypes.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => setSelectedTypes([])}
                  className="font-sans text-slate-600 hover:text-foreground"
                >
                  Clear filters
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Timeline */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-3 py-12" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
          <span className="font-sans text-sm text-muted-foreground">Loading the case timeline…</span>
        </div>
      ) : events.length > 0 ? (
        <div className="space-y-6">
          {Object.entries(groupedEvents).map(([date, dateEvents]) => (
            <section key={date} aria-label={date}>
              <div className="sticky top-0 z-10 bg-background py-2 mb-3 border-b-2 border-foreground/20">
                <h2 className="font-serif text-sm font-bold text-foreground">
                  {date} · {dateEvents.length} event{dateEvents.length === 1 ? "" : "s"}
                </h2>
              </div>
              <div className="space-y-3">
                {dateEvents.map((event) => (
                  <TimelineEventCard key={event.id} event={event} />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <Card className="border border-slate-200 bg-card">
          <CardContent className="py-12 text-center">
            <Clock className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            {selectedTypes.length > 0 ? (
              <>
                <h2 className="font-serif text-lg font-bold text-slate-900 mb-2">No events match these filters</h2>
                <p className="font-sans text-slate-600 mb-5">
                  Events of the selected types appear here once they are recorded.
                </p>
                <Button variant="outline" onClick={() => setSelectedTypes([])}>
                  Clear filters
                </Button>
              </>
            ) : (
              <>
                <h2 className="font-serif text-lg font-bold text-slate-900 mb-2">No events recorded yet</h2>
                <p className="font-sans text-slate-600">
                  Messages, handoffs, agreement changes and court events appear here as the family records them.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Summary card: shows a count and toggles the matching filter
function SummaryCard({
  label,
  value,
  icon,
  active,
  onClick,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`p-3 min-h-11 rounded-[var(--portal-radius-sm)] border-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2 ${
        active
          ? "bg-cg-sage-subtle border-foreground/40"
          : "bg-card border-slate-200 hover:border-foreground/40"
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <span className={active ? "text-foreground" : "text-slate-600"}>
          {icon}
        </span>
        <span className="font-serif text-xl font-bold text-slate-900">{value}</span>
      </div>
      <p className={`font-sans text-xs ${active ? "text-foreground" : "text-slate-600"}`}>{label}</p>
    </button>
  );
}

// Timeline event card
function TimelineEventCard({ event }: { event: TimelineEvent }) {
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

  const getEventColorClasses = (type: string) => {
    const colorMap: Record<string, string> = {
      message: "text-cg-slate",
      exchange: "text-foreground",
      agreement: "text-slate-700",
      court: "text-cg-slate-dark",
      aria: "text-cg-sage-deep",
    };
    return colorMap[type] || "text-slate-700";
  };

  const getStatusBadge = (status?: string) => {
    if (!status) return null;
    const statusConfig: Record<string, { variant: "success" | "secondary" | "error" | "outline"; label: string }> = {
      completed: { variant: "success", label: "Completed" },
      pending: { variant: "secondary", label: "Pending" },
      missed: { variant: "error", label: "Missed" },
      cancelled: { variant: "outline", label: "Cancelled" },
    };
    const config = statusConfig[status] || { variant: "secondary", label: status };
    return <Badge variant={config.variant}>{config.label}</Badge>;
  };

  const formatTime = (timestamp: string) => {
    return new Date(timestamp).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  };

  const meta = event.metadata;

  return (
    <Card className="border border-slate-200 bg-card">
      <CardContent className="py-4">
        <div className="flex items-start gap-4">
          {/* Icon */}
          <div className={`pt-0.5 shrink-0 ${getEventColorClasses(event.event_type)}`}>
            {getEventIcon(event.event_type)}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-serif font-bold text-slate-900">{event.title}</h3>
                {event.description && (
                  <p className="font-sans text-sm text-slate-600 mt-0.5 line-clamp-2">
                    {event.description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {getStatusBadge(event.status)}
                <time dateTime={event.timestamp} className="font-sans text-xs text-slate-600">
                  {formatTime(event.timestamp)}
                </time>
              </div>
            </div>

            {/* Metadata */}
            {meta && Object.keys(meta).length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {meta.sender && (
                  <Badge className="font-sans text-xs bg-background text-foreground border border-foreground/30">
                    From: {meta.sender}
                  </Badge>
                )}
                {meta.location && (
                  <Badge className="font-sans text-xs bg-slate-50 text-slate-900 border border-slate-900/30">
                    {meta.location}
                  </Badge>
                )}
                {meta.intervention_type && (
                  <Badge className="font-sans text-xs bg-cg-sage-subtle text-cg-sage-deep border border-cg-sage-deep/30">
                    {meta.intervention_type.replace(/_/g, " ")}
                  </Badge>
                )}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
