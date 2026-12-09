'use client';

import { useState, useEffect } from 'react';
import { MapPin, Clock, CheckCircle, Loader2, Navigation, Users, Package, ArrowDown, ArrowUp, Hand, FlaskConical } from 'lucide-react';
import { useGeolocation } from '@/hooks/use-geolocation';
import {
  exchangesAPI,
  familyFilesAPI,
  CustodyExchangeInstance,
  WindowStatusResponse,
  FamilyFileChild,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import dynamic from 'next/dynamic';

// Dynamically import GeofenceMap to avoid SSR issues with Mapbox
const GeofenceMap = dynamic(() => import('./geofence-map'), { ssr: false });

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface SilentHandoffCheckInProps {
  instance: CustodyExchangeInstance;
  familyFileId?: string;
  onCheckInComplete?: (instance: CustodyExchangeInstance) => void;
  onClose: () => void;
}

export default function SilentHandoffCheckIn({
  instance,
  familyFileId,
  onCheckInComplete,
  onClose,
}: SilentHandoffCheckInProps) {
  const { error: geoError, isLoading: geoLoading, getCurrentPosition, isSupported } = useGeolocation();
  const [windowStatus, setWindowStatus] = useState<WindowStatusResponse | null>(null);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [checkInSuccess, setCheckInSuccess] = useState<CustodyExchangeInstance | null>(null);
  const [notes, setNotes] = useState('');
  const [children, setChildren] = useState<FamilyFileChild[]>([]);
  const [isWithMe, setIsWithMe] = useState(false);
  const [withMeSuccess, setWithMeSuccess] = useState(false);

  const exchange = instance.exchange;
  const hasGeofence = exchange?.location_lat != null && exchange?.location_lng != null;

  // Get the viewer's role in this exchange (pickup or dropoff from their perspective)
  const viewerRole = exchange?.viewer_role;

  // Get children involved in this exchange - use viewer-perspective IDs
  // These are adjusted based on who is viewing, so the current user's actions are shown correctly
  const pickupChildren = children.filter(c => exchange?.viewer_pickup_child_ids?.includes(c.id));
  const dropoffChildren = children.filter(c => exchange?.viewer_dropoff_child_ids?.includes(c.id));
  const hasChildren = pickupChildren.length > 0 || dropoffChildren.length > 0;

  // Get display title based on viewer's role
  const getExchangeTitle = () => {
    if (viewerRole === 'pickup') return 'Pickup';
    if (viewerRole === 'dropoff') return 'Drop-off';
    if (viewerRole === 'both') return 'Handoff';
    return exchange?.title || 'Handoff';
  };

  const childrenFileId = familyFileId || exchange?.case_id;

  useEffect(() => {
    let cancelled = false;

    const loadWindowStatus = async () => {
      try {
        const status = await exchangesAPI.getWindowStatus(instance.id);
        if (!cancelled) setWindowStatus(status);
      } catch (err: unknown) {
        console.error('Failed to load window status:', err);
      }
    };

    const loadChildren = async () => {
      // Try to load children from family file
      if (!childrenFileId) return;

      try {
        const result = await familyFilesAPI.getChildren(childrenFileId);
        if (!cancelled) setChildren(result.items || []);
      } catch (err) {
        console.log('Could not load children:', err);
      }
    };

    loadWindowStatus();
    loadChildren();
    return () => {
      cancelled = true;
    };
  }, [instance.id, childrenFileId]);

  const handleCheckIn = async () => {
    setIsCheckingIn(true);
    setCheckInError(null);

    try {
      // Get fresh GPS position
      const pos = await getCurrentPosition();

      // Call GPS check-in endpoint
      const result = await exchangesAPI.checkInWithGPS(instance.id, {
        latitude: pos.latitude,
        longitude: pos.longitude,
        device_accuracy_meters: pos.accuracy,
        notes: notes || undefined,
      });

      setCheckInSuccess(result);
      onCheckInComplete?.(result);
    } catch (err: unknown) {
      setCheckInError(errorMessage(err, "We couldn't check you in. Check your connection and try again."));
    } finally {
      setIsCheckingIn(false);
    }
  };

  const handleWithMe = async () => {
    if (!familyFileId) {
      setCheckInError("We couldn't find this family file, so nothing was recorded. Close this and open the handoff again.");
      return;
    }

    setIsWithMe(true);
    setCheckInError(null);

    try {
      // Get all children IDs from this exchange
      const allChildIds = [
        ...(exchange?.viewer_pickup_child_ids || []),
        ...(exchange?.viewer_dropoff_child_ids || []),
      ];

      if (allChildIds.length === 0) {
        setCheckInError("No children are linked to this handoff, so nothing was recorded. Edit the handoff to add children.");
        setIsWithMe(false);
        return;
      }

      await familyFilesAPI.overrideCustody(familyFileId, allChildIds, notes || 'Manual check-in via Silent Handoff');
      setWithMeSuccess(true);
    } catch (err: unknown) {
      setCheckInError(errorMessage(err, "We couldn't record that the children are with you. Try again."));
    } finally {
      setIsWithMe(false);
    }
  };

  const formatTime = (dateStr: string) => {
    return new Date(dateStr).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const formatDistance = (meters?: number) => {
    if (meters == null) return 'Unknown';
    if (meters < 1000) return `${Math.round(meters)}m`;
    return `${(meters / 1000).toFixed(1)}km`;
  };

  const formatMinutesHumanReadable = (totalMinutes: number) => {
    const mins = Math.round(totalMinutes);
    if (mins < 1) return 'less than a minute';

    const months = Math.floor(mins / (30 * 24 * 60));
    const weeks = Math.floor((mins % (30 * 24 * 60)) / (7 * 24 * 60));
    const days = Math.floor((mins % (7 * 24 * 60)) / (24 * 60));
    const hours = Math.floor((mins % (24 * 60)) / 60);
    const remainingMins = mins % 60;

    const parts: string[] = [];
    if (months > 0) parts.push(`${months} month${months !== 1 ? 's' : ''}`);
    if (weeks > 0) parts.push(`${weeks} week${weeks !== 1 ? 's' : ''}`);
    if (days > 0) parts.push(`${days} day${days !== 1 ? 's' : ''}`);
    if (hours > 0) parts.push(`${hours} hour${hours !== 1 ? 's' : ''}`);
    if (remainingMins > 0) parts.push(`${remainingMins} minute${remainingMins !== 1 ? 's' : ''}`);

    return parts.join(', ');
  };

  // Success state
  if (checkInSuccess) {
    // The viewer's own side of the handoff (the API only returns the viewer's
    // own GPS fix; the badge must not show the co-parent's result as yours).
    const fromIsOther = !!exchange?.from_parent_id && exchange.from_parent_id === exchange.other_parent_id;
    const isInGeofence = fromIsOther ? checkInSuccess.to_parent_in_geofence : checkInSuccess.from_parent_in_geofence;
    const distance = fromIsOther ? checkInSuccess.to_parent_distance_meters : checkInSuccess.from_parent_distance_meters;
    const bothCheckedIn = checkInSuccess.from_parent_checked_in && checkInSuccess.to_parent_checked_in;

    return (
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto bg-background">
            <div className="text-center">
              <div className="mx-auto w-16 h-16 rounded-full bg-cg-sage-subtle flex items-center justify-center mb-4">
                <CheckCircle className="h-8 w-8 text-cg-sage-dark" aria-hidden="true" />
              </div>

              <DialogHeader className="sm:text-center">
                <DialogTitle className="text-xl font-semibold text-foreground mb-2 text-center">You&apos;re checked in</DialogTitle>
                <DialogDescription className="sr-only">Your GPS check-in for this handoff was recorded.</DialogDescription>
              </DialogHeader>

              {hasGeofence && (
                <div className="mb-4 space-y-3">
                  {isInGeofence ? (
                    <Badge variant="default" className="bg-cg-sage-dark text-sm">
                      <MapPin className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      At the handoff location ({formatDistance(distance)} away)
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="bg-cg-amber-subtle text-cg-amber-dark text-sm">
                      <MapPin className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Outside the handoff area ({formatDistance(distance)} away)
                    </Badge>
                  )}

                  {/* Map showing check-in position */}
                  {exchange?.location_lat && exchange?.location_lng && (
                    <GeofenceMap
                      center={{ lat: exchange.location_lat, lng: exchange.location_lng }}
                      radiusMeters={exchange.geofence_radius_meters || 100}
                      parentPositions={[
                        ...(checkInSuccess.from_parent_check_in_lat && checkInSuccess.from_parent_check_in_lng ? [{
                          lat: checkInSuccess.from_parent_check_in_lat,
                          lng: checkInSuccess.from_parent_check_in_lng,
                          name: fromIsOther ? (exchange.other_parent_name || 'The other parent') : 'You',
                          inGeofence: checkInSuccess.from_parent_in_geofence || false,
                        }] : []),
                        ...(checkInSuccess.to_parent_check_in_lat && checkInSuccess.to_parent_check_in_lng ? [{
                          lat: checkInSuccess.to_parent_check_in_lat,
                          lng: checkInSuccess.to_parent_check_in_lng,
                          name: fromIsOther ? 'You' : (exchange.other_parent_name || 'The other parent'),
                          inGeofence: checkInSuccess.to_parent_in_geofence || false,
                        }] : []),
                      ]}
                      height="180px"
                      interactive
                    />
                  )}
                </div>
              )}

              <p className="text-muted-foreground mb-4">
                {bothCheckedIn
                  ? 'Both parents have checked in. The handoff is complete.'
                  : "The other parent hasn't checked in yet."}
              </p>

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
              <Navigation className="h-6 w-6 text-cg-sage" aria-hidden="true" />
              <DialogTitle className="text-xl font-semibold text-foreground">Silent handoff: one-tap GPS check-in</DialogTitle>
            </div>
            <DialogDescription className="text-muted-foreground">
              Check in when you arrive so both parents have a record of the handoff.
            </DialogDescription>
          </DialogHeader>

          {/* Exchange Info */}
          <div className="bg-cg-cream rounded-xl p-4 mb-6 space-y-3 border border-cg-sand-dark">
            <p className="font-semibold text-foreground text-lg">{getExchangeTitle()}</p>
            {exchange?.other_parent_name && (
              <p className="text-sm text-muted-foreground">
                with {exchange.other_parent_name}
              </p>
            )}
            {exchange?.location && (
              <p className="text-sm text-foreground flex items-center gap-2">
                <MapPin className="h-4 w-4 flex-shrink-0 text-cg-sage" aria-hidden="true" />
                {exchange.location}
              </p>
            )}
            <p className="text-sm text-foreground flex items-center gap-2">
              <Clock className="h-4 w-4 flex-shrink-0 text-cg-sage" aria-hidden="true" />
              {formatTime(instance.scheduled_time)}
            </p>

            {/* Children involved */}
            {hasChildren && (
              <div className="pt-3 border-t border-cg-sand-dark">
                <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-2">
                  <Users className="h-4 w-4 flex-shrink-0 text-cg-amber" aria-hidden="true" />
                  Children
                </p>
                <div className="space-y-2">
                  {dropoffChildren.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {dropoffChildren.map(child => (
                        <Badge key={child.id} className="bg-cg-slate text-white px-3 py-1">
                          <ArrowUp className="h-3 w-3 mr-1.5" aria-hidden="true" />
                          {child.first_name}
                          <span className="ml-1.5 text-sm">drop off</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                  {pickupChildren.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {pickupChildren.map(child => (
                        <Badge key={child.id} className="bg-cg-sage text-white px-3 py-1">
                          <ArrowDown className="h-3 w-3 mr-1.5" aria-hidden="true" />
                          {child.first_name}
                          <span className="ml-1.5 text-sm">pick up</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Items to bring (Cubbie items) */}
            {exchange?.items_to_bring && (
              <div className="pt-3 border-t border-cg-sand-dark">
                <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-1">
                  <Package className="h-4 w-4 flex-shrink-0 text-cg-amber" aria-hidden="true" />
                  Items
                </p>
                <p className="text-sm text-foreground pl-6">
                  {exchange.items_to_bring}
                </p>
              </div>
            )}
          </div>

          {/* Geofence Map */}
          {hasGeofence && exchange?.location_lat && exchange?.location_lng && (
            <div className="mb-6">
              <GeofenceMap
                center={{ lat: exchange.location_lat, lng: exchange.location_lng }}
                radiusMeters={exchange.geofence_radius_meters || 100}
                height="180px"
                interactive
              />
              <p className="text-sm text-muted-foreground text-center mt-1.5">
                Check-in area: within {exchange.geofence_radius_meters || 100} m of the handoff location
              </p>
            </div>
          )}

          {/* Window Status */}
          {windowStatus && (
            <div className="mb-6 space-y-3">
              {windowStatus.is_within_window ? (
                <div className="bg-cg-sage-subtle border border-cg-sage-light rounded-lg p-3">
                  <p className="text-foreground font-medium">
                    Check-in window is open
                  </p>
                  <p className="text-sm text-cg-sage-dark">
                    {formatMinutesHumanReadable(windowStatus.minutes_remaining)} remaining
                  </p>
                  <p className="text-sm text-cg-sage-dark mt-1">
                    You can check in now to confirm you&apos;ve arrived at the handoff location.
                  </p>
                </div>
              ) : windowStatus.is_before_window ? (
                <div className="bg-cg-amber-subtle border border-cg-amber rounded-lg p-3">
                  <p className="text-cg-amber-dark font-medium">
                    Check-in window opens in {formatMinutesHumanReadable(windowStatus.minutes_until_window)}
                  </p>
                  <p className="text-sm text-cg-amber-dark mt-1">
                    The check-in window is a set time around your scheduled handoff when GPS check-in becomes available. You&apos;ll be able to confirm your arrival once the window opens.
                  </p>
                </div>
              ) : (
                <div className="bg-cg-amber-subtle border border-cg-amber rounded-lg p-3">
                  <p className="text-cg-amber-dark font-medium">
                    Check-in window has closed
                  </p>
                  <p className="text-sm text-cg-amber-dark mt-1">
                    The GPS check-in window has passed. You can still record this handoff with &quot;The children are with me&quot; below.
                  </p>
                  {familyFileId && !withMeSuccess && (
                    <Button
                      onClick={handleWithMe}
                      disabled={isWithMe}
                      variant="outline"
                      size="sm"
                      className="mt-2 w-full min-h-11 border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                    >
                      {isWithMe ? (
                        <><Loader2 className="h-3 w-3 animate-spin mr-1" aria-hidden="true" /> Recording…</>
                      ) : (
                        <><Hand className="h-3 w-3 mr-1" aria-hidden="true" /> The children are with me</>
                      )}
                    </Button>
                  )}
                  {withMeSuccess && (
                    <div className="mt-2 flex items-center gap-1.5 text-cg-sage-dark" role="status">
                      <CheckCircle className="h-4 w-4" aria-hidden="true" />
                      <span className="text-sm font-medium">Recorded. The other parent was notified.</span>
                    </div>
                  )}
                </div>
              )}

              {/* What is the check-in window? - only show within 12 hours */}
              {windowStatus.minutes_until_window != null && windowStatus.minutes_until_window <= 720 && (
                <div className="bg-muted rounded-lg p-3">
                  <p className="text-sm font-medium text-foreground mb-1">What is the check-in window?</p>
                  <p className="text-sm text-muted-foreground">
                    The check-in window is a set time before and after your handoff when you can use GPS to confirm you arrived at the meeting point. Both parents check in to confirm the handoff happened on time and at the right place — creating a reliable record for everyone&apos;s peace of mind.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Geolocation Support */}
          {!isSupported && (
            <div role="alert" className="bg-cg-error-subtle border border-cg-error-light rounded-lg p-3 mb-6">
              <p className="text-cg-error-dark">
                This browser can&apos;t share your location. Try another browser, or record that the children are with you instead.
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
            <label htmlFor="silent-handoff-notes" className="block text-sm font-medium text-foreground mb-1">
              Notes (optional)
            </label>
            <textarea
              id="silent-handoff-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything to note about this check-in"
              rows={2}
              className="w-full px-3 py-2 border border-input rounded-md bg-background text-foreground placeholder:text-muted-foreground"
            />
          </div>

          {/* Privacy Notice */}
          <div className="bg-cg-sage-subtle border border-cg-sage/30 rounded-lg p-3 mb-6">
            <p className="text-sm text-cg-sage-dark">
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

            {/* "With Me" secondary action — always available as fallback */}
            {familyFileId && !withMeSuccess && (
              <Button
                onClick={handleWithMe}
                disabled={isWithMe}
                variant="outline"
                className="w-full border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
              >
                {isWithMe ? (
                  <><Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" /> Recording…</>
                ) : (
                  <><Hand className="h-4 w-4 mr-2" aria-hidden="true" /> The children are with me (manual record)</>
                )}
              </Button>
            )}
            {withMeSuccess && (
              <div role="status" className="flex items-center justify-center gap-2 p-2 bg-cg-sage-subtle rounded-lg border border-cg-sage-subtle">
                <CheckCircle className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                <span className="text-sm font-medium text-cg-sage-dark">Recorded that the children are with you. The other parent was notified.</span>
              </div>
            )}

            {/* Dev/Test Mode: Use exchange location for testing */}
            {process.env.NODE_ENV === 'development' && hasGeofence && (
              <Button
                onClick={async () => {
                  setIsCheckingIn(true);
                  setCheckInError(null);
                  try {
                    // Use exchange location coordinates for testing
                    const result = await exchangesAPI.checkInWithGPS(instance.id, {
                      latitude: exchange!.location_lat! + (Math.random() * 0.0001 - 0.00005), // Small random offset
                      longitude: exchange!.location_lng! + (Math.random() * 0.0001 - 0.00005),
                      device_accuracy_meters: 10,
                      notes: notes ? `[TEST] ${notes}` : '[TEST] Simulated location check-in',
                    });
                    setCheckInSuccess(result);
                    onCheckInComplete?.(result);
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
                Test: check in at the handoff location
              </Button>
            )}
          </div>
      </DialogContent>
    </Dialog>
  );
}
