'use client';

import { useState, useEffect } from 'react';
import { MapPin, Clock, CheckCircle, Loader2, Navigation, FlaskConical } from 'lucide-react';
import { useGeolocation } from '@/hooks/use-geolocation';
import {
    scheduleAPI,
    familyFilesAPI,
    EventV2,
    FamilyFileChild,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

function errorMessage(err: unknown, fallback: string): string {
    return err instanceof Error && err.message ? err.message : fallback;
}

interface EventSilentHandoffCheckInProps {
    event: EventV2;
    onCheckInComplete?: () => void;
    onClose: () => void;
}

export default function EventSilentHandoffCheckIn({
    event,
    onCheckInComplete,
    onClose,
}: EventSilentHandoffCheckInProps) {
    const { error: geoError, isLoading: geoLoading, getCurrentPosition, isSupported } = useGeolocation();
    const [isCheckingIn, setIsCheckingIn] = useState(false);
    const [checkInError, setCheckInError] = useState<string | null>(null);
    const [checkInSuccess, setCheckInSuccess] = useState<boolean>(false);
    const [notes, setNotes] = useState('');
    // Children are loaded for parity with the exchange check-in; not rendered yet.
    const [, setChildren] = useState<FamilyFileChild[]>([]);

    // Current time, ticked every minute so the window status below stays fresh.
    const [now, setNow] = useState(() => Date.now());

    // Determine user role (custodial vs non-custodial)
    // We use is_owner as a proxy since custodial_parent_id is not available on EventV2
    const isCustodial = event.is_owner;
    // For standard events, we assume:
    // - Owner/Creator is "dropping off" (Host)
    // - Non-owner is "picking up" (Guest)
    // But for simple check-in, we just need to send a role.
    // The backend `create_check_in` expects `parent_role`.
    // Let's infer it or just use a generic one if not strictly an exchange.
    // However, `ScheduleService` doesn't strictly validate role against specific transition logic for generic events.
    const parentRole = isCustodial ? 'dropping_off' : 'picking_up';

    // Update window status every minute
    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 60000);
        return () => clearInterval(interval);
    }, [event.id]);

    const familyFileId = event.family_file_id;
    useEffect(() => {
        // Children load from the family file; older case-only events have none to load.
        if (!familyFileId) return;
        let cancelled = false;
        familyFilesAPI
            .getChildren(familyFileId)
            .then((result) => {
                if (!cancelled) setChildren(result.items || []);
            })
            .catch((err) => console.log('Could not load children:', err));
        return () => {
            cancelled = true;
        };
    }, [familyFileId]);

    // Calculate window status client-side
    const windowStatus = (() => {
        if (!event.start_time) return null;

        const scheduledTime = new Date(event.start_time).getTime();
        const beforeMinutes = event.check_in_window_before_minutes || 30;
        const afterMinutes = event.check_in_window_after_minutes || 30;

        const windowStart = scheduledTime - beforeMinutes * 60000;
        const windowEnd = scheduledTime + afterMinutes * 60000;

        return {
            is_within_window: now >= windowStart && now <= windowEnd,
            is_before_window: now < windowStart,
            minutes_until_window: Math.max(0, Math.ceil((windowStart - now) / 60000)),
            minutes_remaining: Math.max(0, Math.ceil((windowEnd - now) / 60000)),
        };
    })();

    const handleCheckIn = async () => {
        setIsCheckingIn(true);
        setCheckInError(null);

        try {
            // Get fresh GPS position
            const pos = await getCurrentPosition();

            // Call Check-in endpoint
            await scheduleAPI.checkIn({
                event_id: event.id,
                parent_role: parentRole,
                check_in_method: 'gps',
                location_lat: pos.latitude,
                location_lng: pos.longitude,
                notes: notes || undefined,
                children_present: event.child_ids || [], // Assume all children linked to event are present for now
            });

            setCheckInSuccess(true);
            onCheckInComplete?.();
        } catch (err: unknown) {
            setCheckInError(errorMessage(err, "We couldn't check you in. Check your connection and try again."));
        } finally {
            setIsCheckingIn(false);
        }
    };

    const formatTime = (dateStr: string) => {
        return new Date(dateStr).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
        });
    };

    const formatMinutesHumanReadable = (totalMinutes: number) => {
        const mins = Math.round(totalMinutes);
        if (mins < 60) {
            return `${mins} minute${mins !== 1 ? 's' : ''}`;
        }
        const hours = Math.floor(mins / 60);
        const remainingMins = mins % 60;
        const hourStr = `${hours} hour${hours !== 1 ? 's' : ''}`;
        if (remainingMins === 0) {
            return hourStr;
        }
        return `${hourStr} ${remainingMins} minute${remainingMins !== 1 ? 's' : ''}`;
    };

    // Success state
    if (checkInSuccess) {
        return (
            <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
                <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto bg-background">
                        <div className="text-center">
                            <div className="mx-auto w-16 h-16 rounded-full bg-cg-sage-subtle flex items-center justify-center mb-4">
                                <CheckCircle className="h-8 w-8 text-cg-sage-dark" aria-hidden="true" />
                            </div>

                            <DialogHeader className="sm:text-center">
                                <DialogTitle className="text-xl font-semibold text-foreground mb-2 text-center">You&apos;re checked in</DialogTitle>
                                <DialogDescription className="text-muted-foreground mb-4 text-center">
                                    Your check-in for this event was recorded.
                                </DialogDescription>
                            </DialogHeader>

                            <Button onClick={onClose} variant="outline" className="w-full">
                                Close
                            </Button>
                        </div>
                </DialogContent>
            </Dialog>
        );
    }

    return (
        <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto bg-background">
                    {/* Header */}
                    <DialogHeader className="mb-2">
                        <div className="flex items-center gap-2 pr-8">
                            <Navigation className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                            <DialogTitle className="text-xl font-semibold text-foreground">Silent handoff: one-tap GPS check-in</DialogTitle>
                        </div>
                        <DialogDescription className="text-muted-foreground">
                            Check in when you arrive so there&apos;s a record you were there.
                        </DialogDescription>
                    </DialogHeader>

                    {/* Event Info */}
                    <div className="bg-cg-slate-subtle rounded-xl p-4 mb-6 space-y-3 border border-border">
                        <p className="font-semibold text-foreground text-lg">{event.title}</p>
                        {event.location && (
                            <p className="text-sm text-foreground flex items-center gap-2">
                                <MapPin className="h-4 w-4 flex-shrink-0 text-cg-slate" aria-hidden="true" />
                                {event.location}
                            </p>
                        )}
                        <p className="text-sm text-foreground flex items-center gap-2">
                            <Clock className="h-4 w-4 flex-shrink-0 text-cg-slate" aria-hidden="true" />
                            {formatTime(event.start_time)}
                        </p>
                    </div>

                    {/* Window Status */}
                    {windowStatus && (
                        <div className="mb-6">
                            {windowStatus.is_within_window ? (
                                <div className="bg-cg-sage-subtle border border-cg-sage-light rounded-lg p-3">
                                    <p className="text-foreground font-medium">
                                        Check-in window is open
                                    </p>
                                    <p className="text-sm text-cg-sage-dark">
                                        {formatMinutesHumanReadable(windowStatus.minutes_remaining)} remaining
                                    </p>
                                </div>
                            ) : windowStatus.is_before_window ? (
                                <div className="bg-cg-amber-subtle border border-cg-amber rounded-lg p-3">
                                    <p className="text-cg-amber-dark font-medium">
                                        Check-in window opens soon
                                    </p>
                                    <p className="text-sm text-cg-amber-dark">
                                        In {formatMinutesHumanReadable(windowStatus.minutes_until_window)}
                                    </p>
                                </div>
                            ) : (
                                <div className="bg-cg-amber-subtle border border-cg-amber rounded-lg p-3">
                                    <p className="text-cg-amber-dark font-medium">
                                        Check-in window has closed
                                    </p>
                                    <p className="text-sm text-cg-amber-dark">
                                        GPS check-in is no longer available for this event.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Geolocation Support */}
                    {!isSupported && (
                        <div role="alert" className="bg-cg-error-subtle border border-cg-error-light rounded-lg p-3 mb-6">
                            <p className="text-cg-error-dark">
                                This browser can&apos;t share your location. Try another browser or device to check in.
                            </p>
                        </div>
                    )}

                    {/* GPS Error */}
                    {geoError && (
                        <div role="alert" className="bg-cg-error-subtle border border-cg-error-light rounded-lg p-3 mb-6">
                            <p className="text-cg-error-dark">{geoError.message}</p>
                        </div>
                    )}

                    {/* Check-in Error */}
                    {checkInError && (
                        <div role="alert" className="bg-cg-error-subtle border border-cg-error-light rounded-lg p-3 mb-6">
                            <p className="text-cg-error-dark">{checkInError}</p>
                        </div>
                    )}

                    {/* Notes */}
                    <div className="mb-6">
                        <label htmlFor="event-handoff-notes" className="block text-sm font-medium text-foreground mb-1">
                            Notes (optional)
                        </label>
                        <textarea
                            id="event-handoff-notes"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Anything to note about this check-in"
                            rows={2}
                            className="w-full px-3 py-2 border border-input rounded-md bg-background text-foreground placeholder:text-muted-foreground"
                        />
                    </div>

                    {/* Privacy Notice */}
                    <div className="bg-cg-slate-subtle border border-border rounded-lg p-3 mb-6">
                        <p className="text-sm text-muted-foreground">
                            <strong>Privacy:</strong> Your location is captured only at the moment you check in.
                            No continuous tracking or location history is recorded.
                        </p>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col gap-3">
                        <div className="flex gap-3">
                            <Button
                                onClick={onClose}
                                variant="outline"
                                className="flex-1"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={handleCheckIn}
                                disabled={!isSupported || isCheckingIn || geoLoading || (windowStatus !== null && !windowStatus.is_within_window)}
                                variant="secondary"
                                className="flex-1"
                            >
                                {isCheckingIn || geoLoading ? (
                                    <>
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                                        Getting your location…
                                    </>
                                ) : (
                                    <>
                                        <MapPin className="h-4 w-4 mr-2" aria-hidden="true" />
                                        Check in with GPS
                                    </>
                                )}
                            </Button>
                        </div>

                        {/* Dev/Test Mode: Use event location for testing */}
                        {process.env.NODE_ENV === 'development' && event.location_lat && event.location_lng && (
                            <Button
                                onClick={async () => {
                                    setIsCheckingIn(true);
                                    setCheckInError(null);
                                    try {
                                        await scheduleAPI.checkIn({
                                            event_id: event.id,
                                            parent_role: parentRole,
                                            check_in_method: 'gps',
                                            location_lat: event.location_lat! + (Math.random() * 0.0001 - 0.00005),
                                            location_lng: event.location_lng! + (Math.random() * 0.0001 - 0.00005),
                                            children_present: [],
                                            notes: notes ? `[TEST] ${notes}` : '[TEST] Simulated event check-in',
                                        });
                                        setCheckInSuccess(true);
                                        onCheckInComplete?.();
                                    } catch (err: unknown) {
                                        setCheckInError(errorMessage(err, "We couldn't check you in. Try again."));
                                    } finally {
                                        setIsCheckingIn(false);
                                    }
                                }}
                                disabled={isCheckingIn || (windowStatus !== null && !windowStatus.is_within_window)}
                                variant="outline"
                                className="w-full border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                            >
                                <FlaskConical className="h-4 w-4 mr-2" aria-hidden="true" />
                                Test: check in at the event location
                            </Button>
                        )}
                    </div>
            </DialogContent>
        </Dialog>
    );
}
