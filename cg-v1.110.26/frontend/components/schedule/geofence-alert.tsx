'use client';

import { useState, useEffect, useCallback } from 'react';
import { MapPin, QrCode, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { GeofenceEntryEvent } from '@/lib/websocket';

interface GeofenceAlertProps {
  event: GeofenceEntryEvent;
  onOpenCheckIn?: (exchangeId: string) => void;
  onDismiss: () => void;
  autoDismissMs?: number;
}

/**
 * Animated alert toast shown when a parent enters a geofence area.
 * Displays "Parent Name is here at the handoff location" with a CTA to open check-in.
 */
export default function GeofenceAlert({
  event,
  onOpenCheckIn,
  onDismiss,
  autoDismissMs = 30000,
}: GeofenceAlertProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const handleDismiss = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => onDismiss(), 300);
  }, [onDismiss]);

  useEffect(() => {
    // Animate in
    const showTimer = setTimeout(() => setIsVisible(true), 50);

    // Auto-dismiss after timeout
    const dismissTimer = setTimeout(handleDismiss, autoDismissMs);

    return () => {
      clearTimeout(showTimer);
      clearTimeout(dismissTimer);
    };
  }, [autoDismissMs, handleDismiss]);

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-full max-w-md px-4 transition-all duration-300 ${
        isVisible && !isExiting
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 -translate-y-4'
      }`}
    >
      <div className="bg-card rounded-xl shadow-[var(--portal-shadow-lg)] border border-cg-sage/30 overflow-hidden">
        {/* Top accent bar */}
        <div className="h-1 bg-cg-sage" aria-hidden="true" />

        <div className="p-4">
          <div className="flex items-start gap-3">
            {/* Icon */}
            <MapPin className="h-5 w-5 text-cg-sage shrink-0 mt-0.5" aria-hidden="true" />

            {/* Content */}
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-foreground text-base">
                {event.parent_name} is here
              </p>
              <p className="text-sm text-muted-foreground mt-0.5">
                {event.message || 'At the handoff location. Confirm the handoff with your QR code.'}
              </p>

              {/* CTA */}
              {onOpenCheckIn && (
                <Button
                  onClick={() => {
                    onOpenCheckIn(event.exchange_id);
                    handleDismiss();
                  }}
                  className="mt-2"
                >
                  <QrCode className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Open check-in
                </Button>
              )}
            </div>

            {/* Close button */}
            <button
              type="button"
              aria-label="Dismiss alert"
              onClick={handleDismiss}
              className="text-muted-foreground hover:text-foreground shrink-0 -mr-2 -mt-2 h-11 w-11 flex items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
