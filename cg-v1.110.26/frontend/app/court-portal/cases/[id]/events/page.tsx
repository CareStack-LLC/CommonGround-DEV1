"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Calendar, Clock, MapPin, Users, Gavel, FileText, ClipboardCheck, Search, Book, UserCheck, ChevronLeft, Plus, X } from "lucide-react";
import { useCourtAuth } from "../../../layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CourtEvent {
  id: string;
  case_id: string;
  event_type: string;
  title: string;
  description?: string;
  event_date: string;
  start_time?: string;
  end_time?: string;
  location?: string;
  virtual_link?: string;
  is_mandatory: boolean;
  status: string;
  internal_notes?: string;
  shared_notes?: string;
  petitioner_attended?: boolean;
  respondent_attended?: boolean;
  // RSVP tracking
  petitioner_rsvp_status?: string;
  respondent_rsvp_status?: string;
  petitioner_rsvp_at?: string;
  respondent_rsvp_at?: string;
  petitioner_rsvp_notes?: string;
  respondent_rsvp_notes?: string;
  created_at: string;
}

interface EventTemplate {
  id: string;
  name: string;
  event_type: string;
  description: string;
  default_duration_minutes: number;
  typical_location?: string;
  petitioner_required: boolean;
  respondent_required: boolean;
  is_mandatory: boolean;
  requires_attorney: boolean;
  notes_template?: string;
  icon: string;
  color: string;
}

const TEMPLATE_ICONS: Record<string, React.ReactNode> = {
  "gavel": <Gavel className="h-5 w-5" aria-hidden="true" />,
  "edit": <FileText className="h-5 w-5" aria-hidden="true" />,
  "users": <Users className="h-5 w-5" aria-hidden="true" />,
  "clipboard": <ClipboardCheck className="h-5 w-5" aria-hidden="true" />,
  "handshake": <Users className="h-5 w-5" aria-hidden="true" />,
  "search": <Search className="h-5 w-5" aria-hidden="true" />,
  "file-text": <FileText className="h-5 w-5" aria-hidden="true" />,
  "clock": <Clock className="h-5 w-5" aria-hidden="true" />,
  "book": <Book className="h-5 w-5" aria-hidden="true" />,
  "user-check": <UserCheck className="h-5 w-5" aria-hidden="true" />,
  "clipboard-check": <ClipboardCheck className="h-5 w-5" aria-hidden="true" />,
  "calendar": <Calendar className="h-5 w-5" aria-hidden="true" />,
};

const TEMPLATE_COLORS: Record<string, string> = {
  "red": "bg-cg-error-subtle text-cg-error-dark border-cg-error-subtle",
  "orange": "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle",
  "green": "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle",
  "blue": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
  "purple": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
  "amber": "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle",
  "gray": "bg-muted text-foreground border-border",
  "teal": "bg-cg-sage-subtle text-cg-sage-dark border-border",
  "indigo": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle",
};

const EVENT_TYPES = [
  { id: "hearing", label: "Court Hearing", icon: "⚖️" },
  { id: "mediation", label: "Mediation", icon: "🤝" },
  { id: "conference", label: "Conference", icon: "📞" },
  { id: "deadline", label: "Deadline", icon: "📅" },
  { id: "review", label: "Review Date", icon: "📋" },
  { id: "other", label: "Other", icon: "📌" },
];

export default function EventsPage() {
  const params = useParams();
  const router = useRouter();
  const { professional, activeGrant, token, isLoading } = useCourtAuth();
  const [events, setEvents] = useState<CourtEvent[]>([]);
  const [templates, setTemplates] = useState<EventTemplate[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showTemplateSelector, setShowTemplateSelector] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<EventTemplate | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [eventType, setEventType] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [isMandatory, setIsMandatory] = useState(true);

  const caseId = params.id as string;

  useEffect(() => {
    if (!isLoading && !professional) {
      router.push("/court-portal/login");
    }
  }, [professional, isLoading, router]);

  const loadTemplates = async () => {
    try {
      const response = await fetch(`${API_BASE}/court/templates/events`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) {
        const data = await response.json();
        setTemplates(data.templates || []);
      }
    } catch (err) {
      console.error("Failed to load templates:", err);
    }
  };

  const applyTemplate = (template: EventTemplate) => {
    setSelectedTemplate(template);
    setEventType(template.event_type);
    setTitle(template.name);
    setDescription(template.description);
    setLocation(template.typical_location || "");
    setNotes(template.notes_template || "");
    setIsMandatory(template.is_mandatory);
    setShowTemplateSelector(false);
    setShowCreateForm(true);
  };

  const loadEvents = async () => {
    try {
      // MVP Demo mode: grant params are optional
      let queryParams = "include_past=true";
      if (activeGrant?.professional_id && activeGrant?.id) {
        queryParams += `&professional_id=${activeGrant.professional_id}&grant_id=${activeGrant.id}`;
      }
      const response = await fetch(`${API_BASE}/court/events/case/${caseId}?${queryParams}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) {
        const data = await response.json();
        setEvents(data);
      } else {
        setError("We couldn't load events. Try again.");
      }
    } catch (err) {
      setError("We couldn't load events. Try again.");
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    if (professional && caseId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader only sets state after its first await
      loadEvents();
      loadTemplates();
    }
  }, [professional, caseId]);

  if (isLoading || !professional) {
    return (
      <div className="flex items-center justify-center h-64">
        <div role="status" className="text-muted-foreground">Loading court events…</div>
      </div>
    );
  }

  const handleCreate = async () => {
    if (!eventType || !title || !eventDate) return;

    setIsCreating(true);
    setError(null);

    try {
      // Build query params - optional for MVP demo mode
      const queryParams = activeGrant?.professional_id && activeGrant?.id
        ? `professional_id=${activeGrant.professional_id}&grant_id=${activeGrant.id}`
        : "";
      const url = queryParams
        ? `${API_BASE}/court/events?${queryParams}`
        : `${API_BASE}/court/events`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          case_id: caseId,
          event_type: eventType,
          title,
          description: description || undefined,
          event_date: eventDate,
          start_time: startTime || undefined,
          location: location || undefined,
          is_mandatory: isMandatory,
          shared_notes: notes || undefined,
          petitioner_required: true,
          respondent_required: true,
        }),
      });

      if (response.ok) {
        const newEvent = await response.json();
        setEvents([newEvent, ...events]);
        resetForm();
      } else {
        const errorData = await response.json();
        // Handle validation errors (422) which return an array of error objects
        if (Array.isArray(errorData.detail)) {
          const messages = errorData.detail.map((err: { msg?: string; message?: string }) => err.msg || err.message).join(", ");
          setError(messages || "Some event details aren't valid. Check the fields and try again.");
        } else {
          setError(typeof errorData.detail === "string" ? errorData.detail : "We couldn't create event. Try again.");
        }
      }
    } catch (err) {
      setError("We couldn't create event. Try again.");
    } finally {
      setIsCreating(false);
    }
  };

  const resetForm = () => {
    setShowCreateForm(false);
    setShowTemplateSelector(false);
    setSelectedTemplate(null);
    setEventType("");
    setTitle("");
    setDescription("");
    setEventDate("");
    setStartTime("");
    setLocation("");
    setNotes("");
    setIsMandatory(true);
  };

  const getEventIcon = (type: string) => {
    return EVENT_TYPES.find((t) => t.id === type)?.icon || "📌";
  };

  const getAttendanceBadge = (attended: boolean | undefined) => {
    if (attended === true) {
      return <span className="px-2 py-0.5 bg-cg-sage-subtle text-cg-sage-dark rounded text-xs">Attended</span>;
    } else if (attended === false) {
      return <span className="px-2 py-0.5 bg-cg-error-subtle text-cg-error-dark rounded text-xs">Missed</span>;
    }
    return <span className="px-2 py-0.5 bg-cg-amber-subtle text-cg-amber-dark rounded text-xs">Pending</span>;
  };

  const getRsvpBadge = (status: string | undefined) => {
    switch (status) {
      case "attending":
        return <span className="px-2 py-0.5 bg-cg-sage-subtle text-cg-sage-dark rounded text-xs">✓ Attending</span>;
      case "not_attending":
        return <span className="px-2 py-0.5 bg-cg-error-subtle text-cg-error-dark rounded text-xs">✗ Declined</span>;
      case "maybe":
        return <span className="px-2 py-0.5 bg-cg-amber-subtle text-cg-amber-dark rounded text-xs">? Maybe</span>;
      default:
        return <span className="px-2 py-0.5 bg-muted text-muted-foreground rounded text-xs">No Response</span>;
    }
  };

  const upcomingEvents = events
    .filter((e) => new Date(e.event_date) >= new Date(new Date().toDateString()))
    .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime());

  const pastEvents = events
    .filter((e) => new Date(e.event_date) < new Date(new Date().toDateString()))
    .sort((a, b) => new Date(b.event_date).getTime() - new Date(a.event_date).getTime());

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center space-x-3">
            <Link
              href={`/court-portal/cases/${params.id}`}
              className="text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Back to Case
            </Link>
          </div>
          <h1 className="text-2xl font-bold text-foreground mt-2">Court Events</h1>
          <p className="text-muted-foreground">
            Hearings, deadlines, and court-scheduled events
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowTemplateSelector(true)}>
            <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
            Use Template
          </Button>
          <Button onClick={() => setShowCreateForm(true)}>
            <Calendar className="h-4 w-4 mr-2" aria-hidden="true" />
            Custom Event
          </Button>
        </div>
      </div>

      {/* Template Selector */}
      {showTemplateSelector && (
        <Card className="border-2 border-cg-slate-subtle bg-cg-slate-subtle/50">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                  Quick Event Templates
                </CardTitle>
                <CardDescription>
                  Select a template to pre-fill event details
                </CardDescription>
              </div>
              <Button aria-label="Close" variant="ghost" size="sm" onClick={() => setShowTemplateSelector(false)}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {templates.map((template) => (
                <button
                  key={template.id}
                  onClick={() => applyTemplate(template)}
                  className={`p-4 rounded-xl border-2 text-left transition-all hover:scale-[1.02] hover:border-cg-slate ${TEMPLATE_COLORS[template.color] || TEMPLATE_COLORS.indigo}`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    {TEMPLATE_ICONS[template.icon] || <Calendar className="h-5 w-5" aria-hidden="true" />}
                    <span className="font-medium text-sm">{template.name}</span>
                  </div>
                  <p className="text-xs opacity-75 line-clamp-2">{template.description}</p>
                  <div className="flex items-center gap-2 mt-2">
                    {template.default_duration_minutes > 0 && (
                      <Badge variant="secondary" className="text-xs">
                        {template.default_duration_minutes} min
                      </Badge>
                    )}
                    {template.requires_attorney && (
                      <Badge variant="secondary" className="text-xs">
                        Attorney
                      </Badge>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Error Display */}
      {error && (
        <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle text-cg-error-dark px-4 py-3 rounded">
          {error}
        </div>
      )}

      {/* Loading State */}
      {isLoadingEvents && (
        <div className="text-center py-8 text-muted-foreground">
          Loading events...
        </div>
      )}

      {/* Create Event Form */}
      {showCreateForm && (
        <Card className="border-2 border-cg-slate-subtle bg-cg-slate-subtle">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  Schedule New Event
                  {selectedTemplate && (
                    <Badge className={TEMPLATE_COLORS[selectedTemplate.color] || TEMPLATE_COLORS.indigo}>
                      {selectedTemplate.name}
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription>
                  {selectedTemplate
                    ? `Using "${selectedTemplate.name}" template - customize details below`
                    : "Create a court event that both parents will be notified about"
                  }
                </CardDescription>
              </div>
              {selectedTemplate && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedTemplate(null);
                    setShowTemplateSelector(true);
                    setShowCreateForm(false);
                  }}
                >
                  Change Template
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Event Type */}
            <div className="space-y-2">
              <Label>Event Type</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {EVENT_TYPES.map((type) => (
                  <button
                    key={type.id}
                    onClick={() => setEventType(type.id)}
                    className={`p-2 border rounded-lg text-sm flex items-center space-x-2 ${
                      eventType === type.id
                        ? "border-cg-slate bg-cg-slate-subtle"
                        : "border-slate-200 bg-white hover:border-cg-slate-light"
                    }`}
                  >
                    <span>{type.icon}</span>
                    <span>{type.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Title & Description */}
            <div className="grid md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="cp-cases-events-title">Title</Label>
                <Input id="cp-cases-events-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Status Hearing"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cp-cases-events-date">Date</Label>
                <Input id="cp-cases-events-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cp-cases-events-time">Time</Label>
                <Input id="cp-cases-events-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cp-cases-events-description">Description (optional)</Label>
              <Input id="cp-cases-events-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of the event"
              />
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="cp-cases-events-location">Location (optional)</Label>
                <Input id="cp-cases-events-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Family Court Room 4B"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cp-cases-events-notes">Notes (optional)</Label>
                <Input id="cp-cases-events-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any additional notes"
                />
              </div>
            </div>

            {/* Mandatory checkbox */}
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="is-mandatory"
                checked={isMandatory}
                onChange={(e) => setIsMandatory(e.target.checked)}
                className="rounded border-border"
              />
              <Label htmlFor="is-mandatory">This is a mandatory court event</Label>
            </div>

            {/* Actions */}
            <div className="flex space-x-3">
              <Button variant="outline" onClick={resetForm} disabled={isCreating}>
                Cancel
              </Button>
              <Button
                onClick={handleCreate}
                disabled={!eventType || !title || !eventDate || isCreating}
              >
                {isCreating ? "Creating..." : "Create Event"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Upcoming Events */}
      <Card>
        <CardHeader>
          <CardTitle>Upcoming Events</CardTitle>
          <CardDescription>
            Events scheduled for the future
          </CardDescription>
        </CardHeader>
        <CardContent>
          {upcomingEvents.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <span className="text-4xl">📅</span>
              <p className="mt-4">No upcoming events</p>
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingEvents.map((event) => (
                <div
                  key={event.id}
                  className={`border rounded-lg p-4 hover:bg-slate-50 transition ${event.is_mandatory ? 'border-l-4 border-l-cg-error' : ''}`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start space-x-3">
                      <span className="text-2xl">{getEventIcon(event.event_type)}</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold text-slate-900">{event.title}</h3>
                          {event.is_mandatory && (
                            <span className="px-2 py-0.5 bg-cg-error-subtle text-cg-error-dark text-xs rounded">Mandatory</span>
                          )}
                        </div>
                        {event.description && (
                          <p className="text-sm text-muted-foreground">{event.description}</p>
                        )}
                        <div className="flex items-center space-x-4 mt-2 text-sm">
                          <span className="text-slate-600">
                            {new Date(event.event_date).toLocaleDateString()}
                            {event.start_time && ` at ${event.start_time.substring(0, 5)}`}
                          </span>
                          {event.location && (
                            <span className="text-muted-foreground">
                              📍 {event.location}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right space-y-2">
                      <div className="text-xs text-muted-foreground">Parent RSVP</div>
                      <div className="flex flex-col space-y-1">
                        <div className="flex items-center justify-end space-x-2">
                          <span className="text-xs text-muted-foreground">Petitioner:</span>
                          {getRsvpBadge(event.petitioner_rsvp_status)}
                        </div>
                        <div className="flex items-center justify-end space-x-2">
                          <span className="text-xs text-muted-foreground">Respondent:</span>
                          {getRsvpBadge(event.respondent_rsvp_status)}
                        </div>
                      </div>
                      {(event.petitioner_rsvp_notes || event.respondent_rsvp_notes) && (
                        <div className="text-xs text-muted-foreground mt-1 space-y-1">
                          {event.petitioner_rsvp_notes && (
                            <div className="text-left">
                              <span className="font-medium">P Note:</span> {event.petitioner_rsvp_notes}
                            </div>
                          )}
                          {event.respondent_rsvp_notes && (
                            <div className="text-left">
                              <span className="font-medium">R Note:</span> {event.respondent_rsvp_notes}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {event.shared_notes && (
                    <div className="mt-3 p-2 bg-cg-amber-subtle rounded text-sm text-cg-amber-dark">
                      <span className="font-medium">Note:</span> {event.shared_notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Past Events */}
      <Card>
        <CardHeader>
          <CardTitle>Past Events</CardTitle>
          <CardDescription>
            Historical record of court events
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pastEvents.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <span className="text-4xl">📋</span>
              <p className="mt-4">No past events</p>
            </div>
          ) : (
            <div className="space-y-3">
              {pastEvents.map((event) => (
                <div
                  key={event.id}
                  className="border rounded-lg p-4 bg-slate-50"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start space-x-3">
                      <span className="text-2xl opacity-50">{getEventIcon(event.event_type)}</span>
                      <div>
                        <h3 className="font-medium text-slate-700">{event.title}</h3>
                        <div className="text-sm text-muted-foreground">
                          {new Date(event.event_date).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex flex-col space-y-1">
                        <div className="flex items-center justify-end space-x-2">
                          <span className="text-xs text-muted-foreground">P:</span>
                          {getAttendanceBadge(event.petitioner_attended)}
                        </div>
                        <div className="flex items-center justify-end space-x-2">
                          <span className="text-xs text-muted-foreground">R:</span>
                          {getAttendanceBadge(event.respondent_attended)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Info */}
      <Card className="bg-slate-50">
        <CardContent className="p-4">
          <div className="flex items-start space-x-3">
            <span className="text-xl">ℹ️</span>
            <div className="text-sm text-slate-600">
              <p className="font-medium text-slate-700">About Court Events</p>
              <p className="mt-1">
                Events scheduled here automatically notify both parents. RSVP status is tracked
                and included in compliance reports. Parents can confirm, decline, or request
                rescheduling through the app.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
