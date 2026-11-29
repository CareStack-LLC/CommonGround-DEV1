'use client';

import { useState, useEffect } from 'react';
import { AlertTriangle, ShieldAlert, MicOff, PhoneOff, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ARIAInterventionEvent } from '@/lib/websocket';

interface ARIAInterventionAlertProps {
  intervention: ARIAInterventionEvent | null;
  onDismiss: () => void;
  onMuteApplied?: () => void;
  onTerminateCall?: () => void;
}

export function ARIAInterventionAlert({
  intervention,
  onDismiss,
  onMuteApplied,
  onTerminateCall,
}: ARIAInterventionAlertProps) {
  // Seconds elapsed since this intervention arrived. Keyed to the intervention
  // object so a new intervention starts from zero without a reset in an effect.
  const [elapsed, setElapsed] = useState<{
    source: ARIAInterventionEvent | null;
    seconds: number;
  }>({ source: null, seconds: 0 });
  const elapsedSeconds = elapsed.source === intervention ? elapsed.seconds : 0;

  const terminationDelay =
    intervention?.should_terminate && intervention.termination_delay
      ? intervention.termination_delay
      : 0;
  const muteDuration =
    intervention?.should_mute && intervention.mute_duration_seconds
      ? Math.ceil(intervention.mute_duration_seconds)
      : 0;

  const terminationCountdown =
    terminationDelay && terminationDelay - elapsedSeconds > 0
      ? terminationDelay - elapsedSeconds
      : null;
  const muteCountdown =
    muteDuration && muteDuration - elapsedSeconds > 0 ? muteDuration - elapsedSeconds : null;

  // Tick once a second for the termination and mute countdowns
  useEffect(() => {
    if (!intervention) return;

    const termDelay =
      intervention.should_terminate && intervention.termination_delay
        ? intervention.termination_delay
        : 0;
    const muteDur =
      intervention.should_mute && intervention.mute_duration_seconds
        ? Math.ceil(intervention.mute_duration_seconds)
        : 0;

    if (muteDur) onMuteApplied?.();

    const total = Math.max(termDelay, muteDur);
    if (!total) return;

    let seconds = 0;
    const interval = setInterval(() => {
      seconds += 1;
      setElapsed({ source: intervention, seconds });
      if (termDelay && seconds === termDelay) onTerminateCall?.();
      if (seconds >= total) clearInterval(interval);
    }, 1000);

    return () => clearInterval(interval);
  }, [intervention, onTerminateCall, onMuteApplied]);

  // Auto-dismiss warnings after 8 seconds
  useEffect(() => {
    if (intervention?.intervention_type === 'warning') {
      const timeout = setTimeout(() => {
        onDismiss();
      }, 8000);
      return () => clearTimeout(timeout);
    }
  }, [intervention, onDismiss]);

  if (!intervention) return null;

  const isWarning = intervention.intervention_type === 'warning';
  const isMute = intervention.intervention_type === 'mute';
  const isTerminate = intervention.intervention_type === 'terminate';

  return (
    <div
      role="alert"
      className={cn(
        'fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-full mx-4',
        'animate-in slide-in-from-top-4 duration-300'
      )}
    >
      <div
        className={cn(
          'rounded-xl shadow-[var(--portal-shadow-lg)] border-2 p-4',
          isWarning && 'bg-cg-amber-subtle border-cg-amber',
          isMute && 'bg-cg-amber-subtle border-cg-amber',
          isTerminate && 'bg-cg-error-subtle border-cg-error'
        )}
      >
        {/* Header */}
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'p-2 rounded-full',
              isWarning && 'bg-cg-amber-subtle',
              isMute && 'bg-cg-amber-subtle',
              isTerminate && 'bg-cg-error-subtle'
            )}
          >
            {isWarning && <AlertTriangle className="w-6 h-6 text-cg-amber-dark" aria-hidden="true" />}
            {isMute && <MicOff className="w-6 h-6 text-cg-amber-dark" aria-hidden="true" />}
            {isTerminate && <PhoneOff className="w-6 h-6 text-cg-error" aria-hidden="true" />}
          </div>

          <div className="flex-1">
            <div className="flex items-center justify-between">
              <h3
                className={cn(
                  'font-semibold text-lg',
                  isWarning && 'text-cg-amber-dark',
                  isMute && 'text-cg-amber-dark',
                  isTerminate && 'text-cg-error-dark'
                )}
              >
                {isWarning && 'ARIA warning'}
                {isMute && 'Microphone muted'}
                {isTerminate && 'This call is ending'}
              </h3>

              {isWarning && (
                <button
                  type="button"
                  aria-label="Dismiss ARIA warning"
                  onClick={onDismiss}
                  className="-m-2 h-11 w-11 inline-flex items-center justify-center rounded-full hover:bg-cg-amber-subtle transition-colors"
                >
                  <X className="w-4 h-4 text-cg-amber-dark" aria-hidden="true" />
                </button>
              )}
            </div>

            <p
              className={cn(
                'mt-1 text-sm',
                isWarning && 'text-cg-amber-dark',
                isMute && 'text-cg-amber-dark',
                isTerminate && 'text-cg-error-dark'
              )}
            >
              {intervention.warning_message}
            </p>

            {/* Termination countdown */}
            {isTerminate && terminationCountdown !== null && (
              <div className="mt-3 flex items-center gap-2">
                <div className="flex-1 bg-cg-error-subtle rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-cg-error h-full transition-all duration-1000 ease-linear"
                    style={{
                      width: `${(terminationCountdown / (intervention.termination_delay || 10)) * 100}%`,
                    }}
                  />
                </div>
                <span className="text-cg-error-dark font-bold text-lg">
                  {terminationCountdown}s<span className="sr-only"> until the call ends</span>
                </span>
              </div>
            )}

            {/* Mute countdown */}
            {isMute && muteCountdown !== null && (
              <div className="mt-2 text-sm text-cg-amber-dark font-medium">
                Your microphone turns back on in {muteCountdown} seconds.
              </div>
            )}
          </div>
        </div>

        {/* ARIA Guardian badge */}
        <div className="mt-3 pt-3 border-t border-current/10 flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          <span>ARIA helps keep this call calm and safe</span>
        </div>
      </div>
    </div>
  );
}

export default ARIAInterventionAlert;
