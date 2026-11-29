'use client';

import { useState, useEffect } from 'react';
import { Hand, CheckCircle, AlertTriangle, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { familyFilesAPI } from '@/lib/api';
import { useWebSocket } from '@/contexts/websocket-context';
import type { CustodyOverrideEvent } from '@/lib/websocket';

interface CustodyOverrideBannerProps {
  /** Called when user wants to refresh dashboard/custody data after acknowledgment */
  onRefresh?: () => void;
}

/**
 * Banner shown when the other parent records that a child is with them.
 * Shows the claim with Acknowledge/Dispute buttons.
 * Listens for custody_override WebSocket events.
 */
export default function CustodyOverrideBanner({ onRefresh }: CustodyOverrideBannerProps) {
  const [overrideEvents, setOverrideEvents] = useState<CustodyOverrideEvent[]>([]);
  const [processing, setProcessing] = useState<string | null>(null);
  const [disputeNotes, setDisputeNotes] = useState('');
  const [showDisputeInput, setShowDisputeInput] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(null);

  const { onCustodyOverride } = useWebSocket();

  useEffect(() => {
    const unsub = onCustodyOverride((event: CustodyOverrideEvent) => {
      setOverrideEvents(prev => [...prev, event]);
    });
    return unsub;
  }, [onCustodyOverride]);

  const handleAcknowledge = async (event: CustodyOverrideEvent) => {
    const eventKey = `${event.family_file_id}-${event.timestamp}`;
    setProcessing(eventKey);
    setActionError(null);

    try {
      await familyFilesAPI.acknowledgeCustodyOverride(
        event.family_file_id,
        event.child_ids,
        'acknowledged'
      );
      // Remove this event from the list
      setOverrideEvents(prev => prev.filter(e => `${e.family_file_id}-${e.timestamp}` !== `${event.family_file_id}-${event.timestamp}`));
      onRefresh?.();
    } catch (err) {
      console.error('Failed to acknowledge:', err);
      setActionError({ key: eventKey, message: "We couldn't save your response. Try again." });
    } finally {
      setProcessing(null);
    }
  };

  const handleDispute = async (event: CustodyOverrideEvent) => {
    const eventKey = `${event.family_file_id}-${event.timestamp}`;
    setProcessing(eventKey);
    setActionError(null);

    try {
      await familyFilesAPI.acknowledgeCustodyOverride(
        event.family_file_id,
        event.child_ids,
        'disputed',
        disputeNotes || undefined
      );
      setOverrideEvents(prev => prev.filter(e => `${e.family_file_id}-${e.timestamp}` !== `${event.family_file_id}-${event.timestamp}`));
      setShowDisputeInput(null);
      setDisputeNotes('');
      onRefresh?.();
    } catch (err) {
      console.error('Failed to dispute:', err);
      setActionError({ key: eventKey, message: "We couldn't send your dispute. Try again." });
    } finally {
      setProcessing(null);
    }
  };

  const dismissEvent = (event: CustodyOverrideEvent) => {
    setOverrideEvents(prev => prev.filter(e => `${e.family_file_id}-${e.timestamp}` !== `${event.family_file_id}-${event.timestamp}`));
  };

  if (overrideEvents.length === 0) return null;

  return (
    <div className="space-y-2">
      {overrideEvents.map((event) => {
        const eventKey = `${event.family_file_id}-${event.timestamp}`;
        const isProcessing = processing === eventKey;
        const isDisputing = showDisputeInput === eventKey;

        return (
          <div
            key={eventKey}
            role="alert"
            className="bg-cg-amber-subtle border border-cg-amber/40 rounded-xl p-4 animate-in slide-in-from-top duration-300"
          >
            <div className="flex items-start gap-3">
              <Hand className="h-5 w-5 text-cg-amber-dark shrink-0 mt-0.5" aria-hidden="true" />

              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground text-sm">
                  {event.message}
                </p>
                {event.notes && (
                  <p className="text-sm text-cg-amber-dark mt-0.5">
                    Note: {event.notes}
                  </p>
                )}
                <p className="text-sm text-cg-amber-dark mt-1">
                  {new Date(event.timestamp).toLocaleTimeString('en-US', {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </p>

                {actionError?.key === eventKey && (
                  <p role="alert" className="text-sm text-cg-error-dark mt-2">
                    {actionError.message}
                  </p>
                )}

                {/* Action Buttons */}
                {!isDisputing && (
                  <div className="flex gap-2 mt-3">
                    <Button
                      onClick={() => handleAcknowledge(event)}
                      disabled={isProcessing}
                      size="sm"
                      className="min-h-11"
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span className="sr-only">Saving…</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                          Confirm
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={() => setShowDisputeInput(eventKey)}
                      disabled={isProcessing}
                      size="sm"
                      variant="outline"
                      className="min-h-11 border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Dispute this
                    </Button>
                  </div>
                )}

                {/* Dispute Input */}
                {isDisputing && (
                  <div className="mt-3 space-y-2">
                    <label htmlFor={`dispute-notes-${eventKey}`} className="block text-sm font-medium text-foreground">
                      Why are you disputing this? (optional)
                    </label>
                    <textarea
                      id={`dispute-notes-${eventKey}`}
                      value={disputeNotes}
                      onChange={(e) => setDisputeNotes(e.target.value)}
                      placeholder="What happened"
                      rows={2}
                      className="w-full px-3 py-2 border border-input rounded-md bg-background text-foreground placeholder:text-muted-foreground text-sm"
                    />
                    <div className="flex gap-2">
                      <Button
                        onClick={() => handleDispute(event)}
                        disabled={isProcessing}
                        size="sm"
                        variant="warning"
                        className="min-h-11"
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span className="sr-only">Sending…</span>
                          </>
                        ) : (
                          'Send dispute'
                        )}
                      </Button>
                      <Button
                        onClick={() => {
                          setShowDisputeInput(null);
                          setDisputeNotes('');
                        }}
                        size="sm"
                        variant="ghost"
                        className="min-h-11"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="Dismiss this notice"
                onClick={() => dismissEvent(event)}
                className="text-cg-amber-dark hover:text-foreground shrink-0 -mr-2 -mt-2 h-11 w-11 flex items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
