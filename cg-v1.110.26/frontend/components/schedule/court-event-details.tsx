'use client';

import { useState } from 'react';
import { Gavel, MapPin, Video, Calendar, Clock, AlertTriangle, Check, XCircle, HelpCircle, User } from 'lucide-react';
import { CourtEventForCalendar, CourtEventWithRSVP, courtEventsAPI } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface CourtEventDetailsProps {
  event: CourtEventForCalendar | CourtEventWithRSVP;
  onClose: () => void;
  onRsvpUpdate?: () => void;
}

export default function CourtEventDetails({
  event,
  onClose,
  onRsvpUpdate,
}: CourtEventDetailsProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNotesInput, setShowNotesInput] = useState(false);
  const [notes, setNotes] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<'attending' | 'not_attending' | 'maybe' | null>(null);

  const handleRsvp = async (status: 'attending' | 'not_attending' | 'maybe') => {
    // If declining a mandatory event, require notes
    if (event.is_mandatory && status === 'not_attending' && !notes) {
      setSelectedStatus(status);
      setShowNotesInput(true);
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      await courtEventsAPI.rsvp(event.id, {
        status,
        notes: notes || undefined,
      });

      onRsvpUpdate?.();
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't save your response. Check your connection and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitNotesAndRsvp = async () => {
    if (selectedStatus) {
      await handleRsvp(selectedStatus);
    }
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const formatTime = (timeStr: string) => {
    const [hours, minutes] = timeStr.split(':');
    const hour = parseInt(hours, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 || 12;
    return `${hour12}:${minutes} ${ampm}`;
  };

  const getEventTypeLabel = (type: string) => {
    const types: Record<string, string> = {
      hearing: 'Court hearing',
      mediation: 'Mediation session',
      deadline: 'Deadline',
      review: 'Case review',
      conference: 'Conference',
      other: 'Court event',
    };
    return types[type] || type;
  };

  const getRsvpStatusDisplay = (status?: string) => {
    switch (status) {
      case 'attending':
        return { label: 'Attending', color: 'bg-cg-sage-subtle text-foreground', icon: Check };
      case 'not_attending':
        return { label: 'Not attending', color: 'bg-cg-slate-subtle text-cg-slate-dark', icon: XCircle };
      case 'maybe':
        return { label: 'Maybe', color: 'bg-cg-amber-subtle text-cg-amber-dark', icon: HelpCircle };
      default:
        return { label: 'No response yet', color: 'bg-muted text-muted-foreground', icon: User };
    }
  };

  const currentRsvp = getRsvpStatusDisplay(event.my_rsvp_status);
  const otherParentRsvp = getRsvpStatusDisplay(event.other_parent_rsvp_status);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pb-2">
          <div className="flex items-start gap-3 pr-8">
            <Gavel className="h-6 w-6 text-cg-slate flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <DialogTitle className="text-xl">{event.title}</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground mt-1">
                {getEventTypeLabel(event.event_type)}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Mandatory Badge */}
          {event.is_mandatory && (
            <Alert className="border-cg-amber bg-cg-amber-subtle">
              <AlertTriangle className="h-4 w-4 text-cg-amber-dark" aria-hidden="true" />
              <AlertDescription className="text-cg-amber-dark">
                This court event is mandatory. You need to attend.
              </AlertDescription>
            </Alert>
          )}

          {/* Date & Time */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Calendar className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{formatDate(event.event_date)}</span>
            </div>
            {event.start_time && (
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <span>
                  {formatTime(event.start_time)}
                  {event.end_time && ` - ${formatTime(event.end_time)}`}
                </span>
              </div>
            )}
          </div>

          {/* Location */}
          {(event.location || event.virtual_link) && (
            <div className="space-y-2">
              {event.location && (
                <div className="flex items-start gap-3">
                  <MapPin className="h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{event.location}</span>
                </div>
              )}
              {event.virtual_link && (
                <div className="flex items-center gap-3">
                  <Video className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <a
                    href={event.virtual_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cg-slate underline-offset-4 hover:underline inline-flex items-center min-h-11"
                  >
                    Join the virtual meeting
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Description */}
          {event.description && (
            <div>
              <h4 className="font-medium mb-2">Details</h4>
              <p className="text-muted-foreground">{event.description}</p>
            </div>
          )}

          {/* Shared Notes from Court */}
          {event.shared_notes && (
            <div className="p-3 bg-cg-slate-subtle rounded-lg">
              <h4 className="font-medium text-foreground mb-1">Notes from the court</h4>
              <p className="text-cg-slate-dark text-sm">{event.shared_notes}</p>
            </div>
          )}

          {/* RSVP Status */}
          <div className="border-t pt-4">
            <h4 className="font-medium mb-3">Responses</h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground mb-1">Your response</p>
                <Badge className={`text-sm ${currentRsvp.color}`}>
                  <currentRsvp.icon className="h-3 w-3 mr-1" aria-hidden="true" />
                  {currentRsvp.label}
                </Badge>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">The other parent</p>
                <Badge className={`text-sm ${otherParentRsvp.color}`}>
                  <otherParentRsvp.icon className="h-3 w-3 mr-1" aria-hidden="true" />
                  {otherParentRsvp.label}
                </Badge>
              </div>
            </div>
          </div>

          {/* Error */}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {/* Notes Input for declining mandatory events */}
          {showNotesInput && (
            <div className="space-y-3">
              <label htmlFor="court-rsvp-reason" className="block text-sm font-medium text-foreground">
                Why can&apos;t you attend? (required for mandatory events)
              </label>
              <textarea
                id="court-rsvp-reason"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 focus:border-cg-slate focus:ring-cg-slate"
                rows={3}
                placeholder="Your reason"
              />
              <div className="flex gap-2">
                <Button
                  onClick={submitNotesAndRsvp}
                  disabled={!notes || isSubmitting}
                >
                  {isSubmitting ? 'Sending response…' : 'Send response'}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setShowNotesInput(false);
                    setSelectedStatus(null);
                    setNotes('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* RSVP Buttons */}
          {!showNotesInput && (
            <div className="space-y-3">
              <h4 className="font-medium">Update your response</h4>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => handleRsvp('attending')}
                  disabled={isSubmitting}
                  className={`flex items-center gap-2 ${
                    event.my_rsvp_status === 'attending'
                      ? 'bg-cg-sage-dark hover:bg-cg-sage-dark'
                      : 'bg-cg-sage-subtle text-foreground hover:bg-cg-sage-subtle'
                  }`}
                  variant={event.my_rsvp_status === 'attending' ? 'default' : 'outline'}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  I&apos;ll attend
                </Button>
                <Button
                  onClick={() => handleRsvp('maybe')}
                  disabled={isSubmitting}
                  className={`flex items-center gap-2 ${
                    event.my_rsvp_status === 'maybe'
                      ? 'bg-cg-amber-dark hover:bg-cg-amber-dark'
                      : 'bg-cg-amber-subtle text-cg-amber-dark hover:bg-cg-amber-subtle'
                  }`}
                  variant={event.my_rsvp_status === 'maybe' ? 'default' : 'outline'}
                >
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  Maybe
                </Button>
                <Button
                  onClick={() => handleRsvp('not_attending')}
                  disabled={isSubmitting}
                  className={`flex items-center gap-2 ${
                    event.my_rsvp_status === 'not_attending'
                      ? 'bg-cg-slate hover:bg-cg-slate-dark'
                      : 'bg-cg-slate-subtle text-cg-slate-dark hover:bg-cg-slate-subtle'
                  }`}
                  variant={event.my_rsvp_status === 'not_attending' ? 'default' : 'outline'}
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  I can&apos;t attend
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
