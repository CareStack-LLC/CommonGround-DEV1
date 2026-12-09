'use client';

import { useState, useEffect } from 'react';
import { MapPin, Users, Calendar, Check, X as XIcon, HelpCircle, Stethoscope, GraduationCap, Trophy, RefreshCw, Smartphone, Gavel, Pencil, Trash2 } from 'lucide-react';
import { eventsAPI, scheduleAPI, EventV2, EventAttendance, UpdateRSVPRequest, MedicalCategoryData, SchoolCategoryData, SportsCategoryData, ExchangeCategoryData, SwapResponseAction, ExchangeCheckIn } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth-context';
import EventSilentHandoffCheckIn from './event-silent-handoff-checkin';

interface EventDetailsProps {
  event: EventV2;
  onClose: () => void;
  onRsvpUpdate?: () => void;
  /** Called after the creator edits or cancels the event (reload the calendar). */
  onChanged?: () => void;
}

/** ISO (UTC) -> value for <input type="datetime-local"> in the browser's zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function showsOnKidSpace(event: EventV2): boolean {
  const data = event.category_data as Record<string, unknown> | undefined;
  return data?.show_in_kidspace !== false;
}

export default function EventDetails({
  event,
  onClose,
  onRsvpUpdate,
  onChanged,
}: EventDetailsProps) {
  const { user } = useAuth();
  const [attendance, setAttendance] = useState<EventAttendance[]>([]);
  const [currentRsvpStatus, setCurrentRsvpStatus] = useState<string>(
    event.my_attendance?.rsvp_status || 'no_response'
  );
  const [checkIns, setCheckIns] = useState<ExchangeCheckIn[]>([]);
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rsvpNote, setRsvpNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [draft, setDraft] = useState(() => ({
    title: event.title,
    start: toLocalInput(event.start_time),
    end: toLocalInput(event.end_time),
    location: event.location || '',
    description: event.description || '',
    kidspace: showsOnKidSpace(event),
  }));
  const canManage = event.is_owner && event.status !== 'cancelled' && !event.professional_id;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) {
      setError('Add a title for the event.');
      return;
    }
    if (new Date(draft.end) <= new Date(draft.start)) {
      setError('The end time must be after the start time.');
      return;
    }
    try {
      setIsUpdating(true);
      setError(null);
      await eventsAPI.update(event.id, {
        title: draft.title.trim(),
        start_time: new Date(draft.start).toISOString(),
        end_time: new Date(draft.end).toISOString(),
        location: draft.location,
        description: draft.description,
        ...(event.child_ids?.length ? { sync_to_kidspace: draft.kidspace } : {}),
      });
      onChanged?.();
      onClose();
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't save your changes. Try again."));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCancelEvent = async () => {
    try {
      setIsUpdating(true);
      setError(null);
      await eventsAPI.delete(event.id);
      onChanged?.();
      onClose();
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't cancel this event. Try again."));
    } finally {
      setIsUpdating(false);
    }
  };

  // Determine if user has already checked in
  const myCheckIn = checkIns.find(ci => ci.user_id === user?.id);

  const loadCheckIns = async () => {
    try {
      const data = await scheduleAPI.getCheckIns(event.id);
      setCheckIns(data);
    } catch (err) {
      console.error('Error loading check-ins:', err);
    }
  };

  const loadAttendance = async () => {
    try {
      const data = await eventsAPI.getAttendance(event.id);
      setAttendance(data);
    } catch (err: unknown) {
      console.error('Error loading attendance:', err);
    }
  };

  useEffect(() => {
    let alive = true;
    eventsAPI
      .getAttendance(event.id)
      .then((data) => {
        if (alive) setAttendance(data);
      })
      .catch((err: unknown) => console.error('Error loading attendance:', err));
    if (event.silent_handoff_enabled) {
      scheduleAPI
        .getCheckIns(event.id)
        .then((data) => {
          if (alive) setCheckIns(data);
        })
        .catch((err: unknown) => console.error('Error loading check-ins:', err));
    }
    return () => {
      alive = false;
    };
  }, [event.id, event.silent_handoff_enabled]);

  const handleRsvp = async (status: 'going' | 'not_going' | 'maybe') => {
    try {
      setIsUpdating(true);
      setError(null);

      const data: UpdateRSVPRequest = {
        rsvp_status: status,
        rsvp_note: rsvpNote || undefined,
      };

      await eventsAPI.updateRSVP(event.id, data);
      setCurrentRsvpStatus(status); // Update local state immediately
      await loadAttendance();
      onRsvpUpdate?.();
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't save your response. Try again."));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleSwapResponse = async (approved: boolean) => {
    try {
      setIsUpdating(true);
      setError(null);

      const action: SwapResponseAction = {
        approved,
        response_note: rsvpNote || undefined,
      };

      await eventsAPI.respondToSwap(event.id, action);
      onRsvpUpdate?.();
      onClose();
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't send your answer to this swap request. Try again."));
    } finally {
      setIsUpdating(false);
    }
  };

  const formatDateTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  // Use local state for current RSVP (updated after API call)
  const currentRsvp = currentRsvpStatus;

  const getRsvpBadgeColor = (status: string) => {
    switch (status) {
      case 'going':
        return 'bg-cg-sage-subtle text-foreground dark:bg-foreground/30 dark:text-cg-sage-light';
      case 'not_going':
        return 'bg-muted text-foreground';
      case 'maybe':
        return 'bg-cg-amber-subtle text-cg-amber-dark dark:bg-foreground/30 dark:text-cg-amber';
      default:
        return 'bg-muted text-muted-foreground';
    }
  };

  const getRsvpLabel = (status: string) => {
    switch (status) {
      case 'going':
        return 'Going';
      case 'not_going':
        return 'Not going';
      case 'maybe':
        return 'Maybe';
      default:
        return 'No response yet';
    }
  };

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-1rem)] max-w-lg max-h-[95vh] overflow-y-auto">
        <div>
          {/* Header */}
          <DialogHeader className="mb-4 pr-8 text-left">
            <DialogTitle className="text-xl font-bold text-foreground">{event.title}</DialogTitle>
            <DialogDescription className="sr-only">Event details and your response</DialogDescription>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {event.is_owner && (
                <span className="text-sm bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] px-2 py-0.5 rounded-full font-medium">
                  Your event
                </span>
              )}
              {(event.is_professional_event || event.professional_id) && (
                <span className="text-sm bg-[var(--portal-secondary)]/10 text-[var(--portal-secondary)] px-2 py-0.5 rounded-full font-medium">
                  Professional event
                </span>
              )}
            </div>
          </DialogHeader>

          {/* Professional Event Info */}
          {(event.is_professional_event || event.professional_id) && (
            <div className="mb-4 p-3 bg-[var(--portal-secondary)]/5 border border-[var(--portal-secondary)]/20 rounded-lg">
              <div className="flex items-center gap-2 mb-1">
                <Gavel className="h-4 w-4 text-[var(--portal-secondary)]" aria-hidden="true" />
                <span className="text-sm font-semibold text-foreground">
                  {event.professional_event_type
                    ? event.professional_event_type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
                    : 'Professional event'}
                </span>
              </div>
              {event.professional_name && (
                <p className="text-sm text-muted-foreground ml-6">
                  Added by: {event.professional_name}
                  {event.professional_role && ` (${event.professional_role})`}
                </p>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {/* Event Details */}
          <div className="space-y-4 mb-6">
            {/* Date & Time */}
            <div className="flex items-start gap-3">
              <Calendar className="h-5 w-5 text-muted-foreground mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-medium text-foreground">{formatDateTime(event.start_time)}</div>
                <div className="text-sm text-muted-foreground">
                  to {formatTime(event.end_time)}
                </div>
              </div>
            </div>

            {/* Location */}
            {event.location && (
              <div className="flex items-start gap-3">
                <MapPin className="h-5 w-5 text-muted-foreground mt-0.5" aria-hidden="true" />
                <div className="text-foreground">{event.location}</div>
              </div>
            )}

            {/* Description */}
            {event.description && (
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-foreground">{event.description}</p>
              </div>
            )}

            {/* Children */}
            {event.child_ids && event.child_ids.length > 0 && (
              <div className="flex items-start gap-3">
                <Users className="h-5 w-5 text-muted-foreground mt-0.5" aria-hidden="true" />
                <div className="text-sm text-muted-foreground">
                  {event.child_ids.length} child{event.child_ids.length !== 1 ? 'ren' : ''} involved
                </div>
              </div>
            )}

            {/* Visibility */}
            <div className="flex items-center gap-2">
              <span className={`text-sm px-2 py-1 rounded-full ${event.visibility === 'private'
                ? 'bg-muted text-muted-foreground'
                : 'bg-cg-sage-subtle text-cg-sage-dark dark:bg-foreground/30 dark:text-cg-sage-light'
                }`}>
                {event.visibility === 'private' ? 'Private' : 'Shared with the other parent'}
              </span>
            </div>

            {/* Category-specific details */}
            {event.event_category && event.event_category !== 'general' && event.category_data && (
              <div className={`p-3 rounded-lg border ${event.event_category === 'medical' ? 'bg-cg-slate-subtle border-cg-slate-subtle dark:bg-foreground/20 dark:border-foreground/40' :
                event.event_category === 'school' ? 'bg-cg-sage-subtle border-cg-sage-subtle dark:bg-foreground/20 dark:border-foreground/40' :
                  event.event_category === 'sports' ? 'bg-cg-amber-subtle border-cg-amber-subtle dark:bg-foreground/20 dark:border-foreground/40' :
                    'bg-cg-slate-subtle border-cg-slate-subtle dark:bg-foreground/20 dark:border-foreground/40'
                }`}>
                <div className="flex items-center gap-2 mb-2">
                  {event.event_category === 'medical' && <Stethoscope className="h-4 w-4" aria-hidden="true" />}
                  {event.event_category === 'school' && <GraduationCap className="h-4 w-4" aria-hidden="true" />}
                  {event.event_category === 'sports' && <Trophy className="h-4 w-4" aria-hidden="true" />}
                  {event.event_category === 'exchange' && <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  <span className="font-medium text-sm">
                    {event.event_category === 'medical' ? 'Medical appointment' :
                      event.event_category === 'school' ? 'School activity' :
                        event.event_category === 'sports' ? 'Sports and activities' :
                          'Handoff'}
                  </span>
                </div>
                <div className="text-sm space-y-1">
                  {event.event_category === 'medical' && (() => {
                    const data = event.category_data as MedicalCategoryData;
                    return (
                      <>
                        {data.provider_name && <p><span className="text-muted-foreground">Provider:</span> {data.provider_name}</p>}
                        {data.provider_specialty && <p><span className="text-muted-foreground">Specialty:</span> {data.provider_specialty}</p>}
                        {data.appointment_reason && <p><span className="text-muted-foreground">Reason:</span> {data.appointment_reason}</p>}
                        {data.address && <p><span className="text-muted-foreground">Address:</span> {data.address}</p>}
                        {data.phone && <p><span className="text-muted-foreground">Phone:</span> {data.phone}</p>}
                        {data.follow_up_needed && <p className="text-cg-slate-dark dark:text-cg-slate-light">Follow-up needed</p>}
                      </>
                    );
                  })()}
                  {event.event_category === 'school' && (() => {
                    const data = event.category_data as SchoolCategoryData;
                    return (
                      <>
                        {data.school_name && <p><span className="text-muted-foreground">School:</span> {data.school_name}</p>}
                        {data.activity_type && <p><span className="text-muted-foreground">Activity:</span> {data.activity_type}</p>}
                        {data.teacher_name && <p><span className="text-muted-foreground">Teacher:</span> {data.teacher_name}</p>}
                        {data.teacher_contact && <p><span className="text-muted-foreground">Contact:</span> {data.teacher_contact}</p>}
                        {data.is_required && <p className="text-cg-sage-dark dark:text-cg-sage-light">Required attendance</p>}
                      </>
                    );
                  })()}
                  {event.event_category === 'sports' && (() => {
                    const data = event.category_data as SportsCategoryData;
                    return (
                      <>
                        {data.activity_name && <p><span className="text-muted-foreground">Activity:</span> {data.activity_name}</p>}
                        {data.organization && <p><span className="text-muted-foreground">Organization:</span> {data.organization}</p>}
                        {data.coach_name && <p><span className="text-muted-foreground">Coach:</span> {data.coach_name}</p>}
                        {data.venue && <p><span className="text-muted-foreground">Venue:</span> {data.venue}</p>}
                        {data.equipment_needed && <p><span className="text-muted-foreground">Equipment:</span> {data.equipment_needed}</p>}
                        {data.cost ? <p><span className="text-muted-foreground">Cost:</span> ${Number(data.cost).toFixed(2)}</p> : null}
                      </>
                    );
                  })()}
                  {event.event_category === 'exchange' && (() => {
                    const data = event.category_data as ExchangeCategoryData;
                    return (
                      <>
                        {data.exchange_type && <p><span className="text-muted-foreground">Type:</span> {data.exchange_type}</p>}
                        {data.exchange_location && <p><span className="text-muted-foreground">Location:</span> {data.exchange_location}</p>}
                        {data.transition_from && <p><span className="text-muted-foreground">From:</span> {data.transition_from}</p>}
                        {data.transition_to && <p><span className="text-muted-foreground">To:</span> {data.transition_to}</p>}
                        {data.items_to_bring && <p><span className="text-muted-foreground">Items:</span> {data.items_to_bring}</p>}
                        {data.special_instructions && <p><span className="text-muted-foreground">Instructions:</span> {data.special_instructions}</p>}
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Silent Handoff Check-In */}
            {event.silent_handoff_enabled && (
              <div className="mt-4 p-3 bg-muted border border-border rounded-lg">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                    <h3 className="font-semibold text-sm text-foreground">Check-in needed</h3>
                  </div>
                  {myCheckIn && (
                    <span className="text-sm bg-cg-sage-subtle text-foreground px-2 py-0.5 rounded-full flex items-center">
                      <Check className="h-3 w-3 mr-1" aria-hidden="true" />
                      Checked in
                    </span>
                  )}
                </div>

                {myCheckIn ? (
                  <div className="text-sm text-muted-foreground">
                    <p>Checked in at {new Date(myCheckIn.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                    {myCheckIn.location_lat
                      ? <p className="text-sm text-muted-foreground mt-1">Location confirmed by GPS</p>
                      : <p className="text-sm text-muted-foreground mt-1">Checked in without location</p>}
                  </div>
                ) : (
                  <div>
                    <p className="text-sm text-muted-foreground mb-3">
                      Check in when you arrive at the location.
                    </p>
                    <Button
                      type="button"
                      className="w-full"
                      onClick={() => setShowCheckInModal(true)}
                    >
                      <MapPin className="h-4 w-4 mr-2" aria-hidden="true" />
                      Check in now
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="border-t border-border pt-6">
            {/* Current RSVP Status */}
            <div className="mb-4">
              <h3 className="font-semibold text-foreground mb-2">Your response</h3>
              <div className={`inline-flex items-center px-3 py-1.5 rounded-full ${getRsvpBadgeColor(currentRsvp)}`}>
                {currentRsvp === 'going' && <Check className="h-4 w-4 mr-1" aria-hidden="true" />}
                {currentRsvp === 'not_going' && <XIcon className="h-4 w-4 mr-1" aria-hidden="true" />}
                {currentRsvp === 'maybe' && <HelpCircle className="h-4 w-4 mr-1" aria-hidden="true" />}
                {getRsvpLabel(currentRsvp)}
              </div>
            </div>

            {/* RSVP Buttons / Swap Actions */}
            {!event.is_owner && (
              <div className="space-y-4">
                <h3 className="font-semibold text-foreground">
                  {event.event_type === 'swap_request' ? 'Respond to this request' : 'Update your response'}
                </h3>

                {/* Response Note */}
                <div>
                  <label htmlFor="event-response-note" className="block text-sm text-muted-foreground mb-1">
                    Note (optional)
                  </label>
                  <input
                    id="event-response-note"
                    type="text"
                    value={rsvpNote}
                    onChange={(e) => setRsvpNote(e.target.value)}
                    placeholder="Add a note…"
                    className="w-full min-h-11 px-3 py-2 border border-input rounded-md text-sm bg-background text-foreground placeholder:text-muted-foreground"
                  />
                </div>

                {event.event_type === 'swap_request' ? (
                  /* Swap Actions */
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button
                      type="button"
                      onClick={() => handleSwapResponse(true)}
                      disabled={isUpdating || event.status !== 'pending'}
                      className="flex-1"
                    >
                      <Check className="h-4 w-4 mr-1" aria-hidden="true" />
                      Approve swap
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleSwapResponse(false)}
                      disabled={isUpdating || event.status !== 'pending'}
                      className="flex-1"
                    >
                      <XIcon className="h-4 w-4 mr-1" aria-hidden="true" />
                      Decline swap
                    </Button>
                  </div>
                ) : (
                  /* RSVP Buttons */
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button
                      type="button"
                      onClick={() => handleRsvp('going')}
                      disabled={isUpdating}
                      aria-pressed={currentRsvp === 'going'}
                      className="flex-1"
                      variant={currentRsvp === 'going' ? 'default' : 'outline'}
                    >
                      <Check className="h-4 w-4 mr-1" aria-hidden="true" />
                      Going
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleRsvp('maybe')}
                      disabled={isUpdating}
                      aria-pressed={currentRsvp === 'maybe'}
                      className="flex-1"
                      variant={currentRsvp === 'maybe' ? 'warning' : 'outline'}
                    >
                      <HelpCircle className="h-4 w-4 mr-1" aria-hidden="true" />
                      Maybe
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleRsvp('not_going')}
                      disabled={isUpdating}
                      aria-pressed={currentRsvp === 'not_going'}
                      className="flex-1"
                      variant={currentRsvp === 'not_going' ? 'secondary' : 'outline'}
                    >
                      <XIcon className="h-4 w-4 mr-1" aria-hidden="true" />
                      Not going
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Attendance List (for event owner) */}
            {event.is_owner && attendance.length > 0 && (
              <div className="mt-4">
                <h3 className="font-semibold text-foreground mb-2">Responses</h3>
                <div className="space-y-2">
                  {attendance.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between p-2 bg-muted rounded"
                    >
                      <span className="text-sm text-foreground">The other parent</span>
                      <span className={`text-sm px-2 py-1 rounded-full ${getRsvpBadgeColor(att.rsvp_status)}`}>
                        {getRsvpLabel(att.rsvp_status)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Edit / cancel (the person who made the event) */}
          {canManage && !editing && (
            <div className="mt-6 border-t border-border pt-4 space-y-3">
              {!confirmCancel ? (
                <div className="flex flex-col sm:flex-row gap-2">
                  <Button type="button" variant="outline" className="flex-1" onClick={() => setEditing(true)}>
                    <Pencil className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit event
                  </Button>
                  <Button type="button" variant="outline" className="flex-1 text-cg-error" onClick={() => setConfirmCancel(true)}>
                    <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                    Cancel event
                  </Button>
                </div>
              ) : (
                <div role="alertdialog" aria-labelledby="cancel-event-q" className="rounded-lg border border-border p-3">
                  <p id="cancel-event-q" className="text-sm text-foreground mb-3">
                    Cancel &ldquo;{event.title}&rdquo;? It comes off both calendars{event.child_ids?.length ? ' and KidSpace' : ''}.
                  </p>
                  <div className="flex gap-2">
                    <Button type="button" className="flex-1" disabled={isUpdating} onClick={handleCancelEvent}>
                      Yes, cancel it
                    </Button>
                    <Button type="button" variant="outline" className="flex-1" onClick={() => setConfirmCancel(false)}>
                      Keep it
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {canManage && editing && (
            <form onSubmit={handleSaveEdit} className="mt-6 border-t border-border pt-4 space-y-3" aria-label="Edit event">
              <div>
                <label htmlFor="edit-event-title" className="text-sm font-medium">Title</label>
                <input id="edit-event-title" value={draft.title} required
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-event-start" className="text-sm font-medium">Starts</label>
                  <input id="edit-event-start" type="datetime-local" value={draft.start} required
                    onChange={(e) => setDraft({ ...draft, start: e.target.value })}
                    className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm" />
                </div>
                <div>
                  <label htmlFor="edit-event-end" className="text-sm font-medium">Ends</label>
                  <input id="edit-event-end" type="datetime-local" value={draft.end} required
                    onChange={(e) => setDraft({ ...draft, end: e.target.value })}
                    className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label htmlFor="edit-event-location" className="text-sm font-medium">Location (optional)</label>
                <input id="edit-event-location" value={draft.location}
                  onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="edit-event-notes" className="text-sm font-medium">Details (optional)</label>
                <textarea id="edit-event-notes" value={draft.description} rows={2}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm" />
              </div>
              {event.child_ids?.length > 0 && (
                <label className="flex items-center gap-2 text-sm min-h-11">
                  <input type="checkbox" checked={draft.kidspace}
                    onChange={(e) => setDraft({ ...draft, kidspace: e.target.checked })} />
                  Show on KidSpace calendar
                </label>
              )}
              <div className="flex gap-2">
                <Button type="submit" className="flex-1" disabled={isUpdating}>Save changes</Button>
                <Button type="button" variant="outline" className="flex-1" onClick={() => { setEditing(false); setError(null); }}>
                  Don&apos;t save
                </Button>
              </div>
            </form>
          )}

          {/* Close Button */}
          <div className="mt-6">
            <Button type="button" onClick={onClose} variant="outline" className="w-full">
              Close
            </Button>
          </div>
        </div>

        {/* Check-in Modal (rendered inside the dialog so focus stays trapped here) */}
        {showCheckInModal && (
          <EventSilentHandoffCheckIn
            event={event}
            onClose={() => setShowCheckInModal(false)}
            onCheckInComplete={() => {
              loadCheckIns();
              // Optional: close modal automatically or let user close it
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}
