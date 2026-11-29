"use client";

import { useState, useEffect } from "react";
import {
  MapPin,
  Video,
  FileText,
  Users,
  AlertTriangle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { ConflictWarning } from "./conflict-warning";

export interface EventFormData {
  title: string;
  description: string;
  event_type: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  timezone: string;
  location: string;
  virtual_meeting_url: string;
  family_file_id: string;
  parent_visibility: string;
  reminder_minutes: number;
  notes: string;
  color: string;
  attendee_ids: string[];
  attendee_emails: string[];
}

interface EventConflict {
  event_id: string;
  title: string;
  event_type: string;
  start_time: string;
  end_time: string;
  overlap_minutes: number;
}

interface CaseOption {
  id: string;
  title: string;
}

interface EventFormProps {
  onSubmit: (data: EventFormData) => Promise<void>;
  onCancel: () => void;
  initialData?: Partial<EventFormData>;
  cases?: CaseOption[];
  isEdit?: boolean;
  onCheckConflicts?: (startTime: string, endTime: string) => Promise<EventConflict[]>;
}

const EVENT_TYPES = [
  { value: "meeting", label: "Meeting" },
  { value: "court_hearing", label: "Court hearing" },
  { value: "video_call", label: "Video call" },
  { value: "document_deadline", label: "Document deadline" },
  { value: "consultation", label: "Consultation" },
  { value: "deposition", label: "Deposition" },
  { value: "mediation", label: "Mediation" },
  { value: "other", label: "Other" },
];

const VISIBILITY_OPTIONS = [
  { value: "none", label: "Only me" },
  { value: "required_parent", label: "Required parent(s)" },
  { value: "both_parents", label: "Both parents" },
];

const REMINDER_OPTIONS = [
  { value: 0, label: "No reminder" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

// Each value must be unique: it is both the Select value and the React key.
// (Blue/Purple and Amber/Pink used to share a value, so they could not be told apart.)
const COLOR_OPTIONS = [
  { value: "var(--cg-slate)", label: "Blue" },
  { value: "var(--cg-error)", label: "Red" },
  { value: "var(--cg-sage)", label: "Green" },
  { value: "var(--cg-amber)", label: "Amber" },
  { value: "var(--cg-slate-dark)", label: "Dark blue" },
  { value: "var(--cg-amber-dark)", label: "Dark amber" },
  { value: "var(--muted-foreground)", label: "Gray" },
];

const defaultFormData: EventFormData = {
  title: "",
  description: "",
  event_type: "meeting",
  start_time: "",
  end_time: "",
  all_day: false,
  timezone: "America/Los_Angeles",
  location: "",
  virtual_meeting_url: "",
  family_file_id: "",
  parent_visibility: "none",
  reminder_minutes: 30,
  notes: "",
  color: "var(--cg-slate)",
  attendee_ids: [],
  attendee_emails: [],
};

export function EventForm({
  onSubmit,
  onCancel,
  initialData,
  cases = [],
  isEdit = false,
  onCheckConflicts,
}: EventFormProps) {
  const [formData, setFormData] = useState<EventFormData>({
    ...defaultFormData,
    ...initialData,
  });
  const [conflicts, setConflicts] = useState<EventConflict[]>([]);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Parents of the linked case, tagged with the case they were fetched for so a
  // stale list is never shown after the case changes.
  const [parentsFor, setParentsFor] = useState<{
    caseId: string;
    parents: { id: string; name: string }[];
  }>({ caseId: "", parents: [] });
  const caseParents =
    formData.family_file_id && parentsFor.caseId === formData.family_file_id
      ? parentsFor.parents
      : [];

  // Check for conflicts when times change
  useEffect(() => {
    const doCheckConflicts = async () => {
      if (!formData.start_time || !formData.end_time || !onCheckConflicts) return;

      const startDate = new Date(formData.start_time);
      const endDate = new Date(formData.end_time);

      if (endDate <= startDate) return;

      setCheckingConflicts(true);
      try {
        const foundConflicts = await onCheckConflicts(
          startDate.toISOString(),
          endDate.toISOString()
        );
        setConflicts(foundConflicts || []);
      } catch (err) {
        console.error("Failed to check conflicts:", err);
      } finally {
        setCheckingConflicts(false);
      }
    };

    const debounce = setTimeout(doCheckConflicts, 500);
    return () => clearTimeout(debounce);
  }, [formData.start_time, formData.end_time, onCheckConflicts]);

  const handleChange = (field: keyof EventFormData, value: string | number | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const toggleAttendee = (id: string) => {
    setFormData(prev => {
      const ids = prev.attendee_ids.includes(id)
        ? prev.attendee_ids.filter(i => i !== id)
        : [...prev.attendee_ids, id];
      return { ...prev, attendee_ids: ids };
    });
  };

  // Fetch parents when case changes
  useEffect(() => {
    const caseId = formData.family_file_id;
    if (!caseId) return;
    let cancelled = false;
    const fetchCaseParents = async () => {
      // Note: In real app, we'd use a dedicated endpoint or get this from cases metadata
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/family-files/${caseId}`);
        if (res.ok) {
          const data: {
            parent_a_info?: { id: string; first_name: string; last_name?: string } | null;
            parent_b_info?: { id: string; first_name: string; last_name?: string } | null;
          } = await res.json();
          const parents: { id: string; name: string }[] = [];
          if (data.parent_a_info) parents.push({ id: data.parent_a_info.id, name: `${data.parent_a_info.first_name} ${data.parent_a_info.last_name ?? ""}`.trim() });
          if (data.parent_b_info) parents.push({ id: data.parent_b_info.id, name: `${data.parent_b_info.first_name} ${data.parent_b_info.last_name ?? ""}`.trim() });
          if (!cancelled) setParentsFor({ caseId, parents });
        }
      } catch (err) {
        console.error("Failed to fetch case parents:", err);
      }
    };
    fetchCaseParents();
    return () => {
      cancelled = true;
    };
  }, [formData.family_file_id]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The shared Switch renders a <button> without type="button", so toggling
    // "All day" would otherwise submit this form. Ignore submits it triggers.
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    if (submitter?.getAttribute("role") === "switch") return;
    setError(null);

    // Validation
    if (!formData.title.trim()) {
      setError("Enter a title for this event.");
      return;
    }

    if (!formData.start_time || !formData.end_time) {
      setError("Choose a start and an end time.");
      return;
    }

    const startDate = new Date(formData.start_time);
    const endDate = new Date(formData.end_time);

    if (endDate <= startDate) {
      setError("The end time is before the start time. Choose a later end time.");
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't save this event. Check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };



  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div role="alert" className="flex items-center gap-2 text-cg-error bg-cg-error-subtle p-3 rounded-lg">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="text-sm">{error}</span>
        </div>
      )}

      {/* Title */}
      <div className="space-y-2">
        <Label htmlFor="title">Title (required)</Label>
        <Input
          id="title"
          value={formData.title}
          onChange={(e) => handleChange("title", e.target.value)}
          placeholder="Event title"
          required
        />
      </div>

      {/* Event Type and Color */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="event_type" id="event_type-label">Event type</Label>
          <Select
            value={formData.event_type}
            onValueChange={(v) => handleChange("event_type", v)}
          >
            <SelectTrigger id="event_type" aria-labelledby="event_type-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EVENT_TYPES.map((type) => (
                <SelectItem key={type.value} value={type.value}>
                  {type.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="event_color" id="event_color-label">Color</Label>
          <Select value={formData.color} onValueChange={(v) => handleChange("color", v)}>
            <SelectTrigger id="event_color" aria-labelledby="event_color-label">
              <SelectValue>
                <div className="flex items-center gap-2">
                  <div
                    className="w-4 h-4 rounded-full"
                    style={{ backgroundColor: formData.color }}
                    aria-hidden="true"
                  />
                  {COLOR_OPTIONS.find((c) => c.value === formData.color)?.label ?? "Custom"}
                </div>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {COLOR_OPTIONS.map((color) => (
                <SelectItem key={color.value} value={color.value}>
                  <div className="flex items-center gap-2">
                    <div
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: color.value }}
                      aria-hidden="true"
                    />
                    {color.label}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* All Day Toggle */}
      <div className="flex items-center justify-between">
        <Label htmlFor="all_day">All day event</Label>
        <Switch
          id="all_day"
          checked={formData.all_day}
          onCheckedChange={(v) => handleChange("all_day", v)}
        />
      </div>

      {/* Date/Time */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <DateTimePicker
          label="Start"
          value={formData.start_time}
          onChange={(v) => handleChange("start_time", v)}
          dateOnly={formData.all_day}
          required
        />

        <DateTimePicker
          label="End"
          value={formData.end_time}
          onChange={(v) => handleChange("end_time", v)}
          min={formData.start_time}
          dateOnly={formData.all_day}
          required
        />
      </div>

      {/* Conflict Warning */}
      {(conflicts.length > 0 || checkingConflicts) && (
        <ConflictWarning conflicts={conflicts} isLoading={checkingConflicts} />
      )}

      {/* Location */}
      <div className="space-y-2">
        <Label htmlFor="location">
          <MapPin className="h-4 w-4 inline mr-1" aria-hidden="true" />
          Location
        </Label>
        <Input
          id="location"
          value={formData.location}
          onChange={(e) => handleChange("location", e.target.value)}
          placeholder="Physical location or address"
        />
      </div>

      {/* Video Meeting URL */}
      <div className="space-y-2">
        <Label htmlFor="virtual_meeting_url">
          <Video className="h-4 w-4 inline mr-1" aria-hidden="true" />
          Video meeting link
        </Label>
        <Input
          id="virtual_meeting_url"
          type="url"
          value={formData.virtual_meeting_url}
          onChange={(e) => handleChange("virtual_meeting_url", e.target.value)}
          placeholder="https://zoom.us/j/... or https://meet.google.com/..."
        />
      </div>

      {/* Case Link */}
      {cases.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="family_file_id" id="family_file_id-label">
            <FileText className="h-4 w-4 inline mr-1" aria-hidden="true" />
            Link to case
          </Label>
          <Select
            value={formData.family_file_id || "none"}
            onValueChange={(v) => handleChange("family_file_id", v === "none" ? "" : v)}
          >
            <SelectTrigger id="family_file_id" aria-labelledby="family_file_id-label">
              <SelectValue placeholder="Choose a case (optional)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No case</SelectItem>
              {cases.map((caseItem) => (
                <SelectItem key={caseItem.id} value={caseItem.id}>
                  {caseItem.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Parent Visibility */}
      <div className="space-y-2">
        <Label htmlFor="parent_visibility" id="parent_visibility-label">
          <Users className="h-4 w-4 inline mr-1" aria-hidden="true" />
          Who can see this event
        </Label>
        <Select
          value={formData.parent_visibility}
          onValueChange={(v) => handleChange("parent_visibility", v)}
        >
          <SelectTrigger
            id="parent_visibility"
            aria-labelledby="parent_visibility-label"
            aria-describedby="parent_visibility-help"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VISIBILITY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id="parent_visibility-help" className="text-sm text-muted-foreground">
          Controls whether parents see this event on their calendar.
        </p>
      </div>

      {/* Attendees */}
      {caseParents.length > 0 && (
        <div className="space-y-3" role="group" aria-labelledby="attendees-label">
          <p id="attendees-label" className="flex items-center gap-2 text-base font-medium text-foreground">
            <Users className="h-4 w-4" aria-hidden="true" />
            Invite attendees
          </p>
          <div className="flex flex-wrap gap-2">
            {caseParents.map(parent => (
              <button
                key={parent.id}
                type="button"
                onClick={() => toggleAttendee(parent.id)}
                aria-pressed={formData.attendee_ids.includes(parent.id)}
                className={`flex min-h-11 items-center gap-2 px-3 py-1.5 rounded-full border text-sm transition-colors ${formData.attendee_ids.includes(parent.id)
                  ? "bg-cg-slate-tint border-cg-slate text-cg-slate-dark font-bold"
                  : "bg-card border-border text-foreground hover:border-cg-slate/40"
                  }`}
              >
                <span className="h-5 w-5 rounded-full bg-cg-slate-subtle flex items-center justify-center text-xs" aria-hidden="true">
                  {parent.name[0]}
                </span>
                {parent.name}
                {formData.attendee_ids.includes(parent.id) && (
                  <CheckCircle2 className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Invitees get a notification and can reply to say whether they will attend.
          </p>
        </div>
      )}

      {/* Reminder */}
      <div className="space-y-2">
        <Label htmlFor="reminder_minutes" id="reminder_minutes-label">Reminder</Label>
        <Select
          value={String(formData.reminder_minutes)}
          onValueChange={(v) => handleChange("reminder_minutes", parseInt(v))}
        >
          <SelectTrigger id="reminder_minutes" aria-labelledby="reminder_minutes-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REMINDER_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={String(option.value)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Description */}
      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          value={formData.description}
          onChange={(e) => handleChange("description", e.target.value)}
          placeholder="What this event is about"
          rows={3}
        />
      </div>

      {/* Notes */}
      <div className="space-y-2">
        <Label htmlFor="notes">Private notes (only you can see these)</Label>
        <Textarea
          id="notes"
          value={formData.notes}
          onChange={(e) => handleChange("notes", e.target.value)}

          rows={2}
        />
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-3 pt-4 border-t">
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
              {isEdit ? "Saving event…" : "Creating event…"}
            </>
          ) : isEdit ? (
            "Save event"
          ) : (
            "Create event"
          )}
        </Button>
      </div>
    </form>
  );
}
