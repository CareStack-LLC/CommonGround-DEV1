'use client';

import { useEffect, useState } from 'react';
import { Video, Phone, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { IncomingCall, myCircleAPI, circleCallsAPI } from '@/lib/api';
import { isConsentRequiredError } from '@/lib/circle-consent-api';

interface IncomingCallAlertProps {
  call: IncomingCall;
  userType: 'child' | 'circle';
  onAccept: (joinData: { roomUrl: string; token: string; sessionId: string }) => void;
  onReject: () => void;
  onDismiss: () => void;
  /**
   * Called when the server refuses the join with 409 `consent_required`
   * (Circle contact hasn't agreed to recording yet). `retry` re-runs the
   * accept once the contact has agreed.
   */
  onConsentRequired?: (retry: () => void) => void;
}

export default function IncomingCallAlert({
  call,
  userType,
  onAccept,
  onReject,
  onDismiss,
  onConsentRequired,
}: IncomingCallAlertProps) {
  const [isAccepting, setIsAccepting] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Keep the "calling for" counter current while the alert is open
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  async function handleAccept() {
    setIsAccepting(true);
    try {
      let response;
      if (call.is_circle_call) {
        let userName = 'User';
        if (userType === 'child') {
          const childUserStr = localStorage.getItem('child_user');
          if (childUserStr) userName = JSON.parse(childUserStr).childName || 'Child';
        } else if (userType === 'circle') {
          const circleUserStr = localStorage.getItem('circle_user');
          if (circleUserStr) userName = JSON.parse(circleUserStr).contactName || 'Contact';
        }

        response = await circleCallsAPI.joinCall(call.session_id, { user_name: userName }, userType);
      } else {
        if (userType === 'child') {
          response = await myCircleAPI.acceptIncomingCallAsChild(call.session_id);
        } else {
          response = await myCircleAPI.acceptIncomingCallAsCircle(call.session_id);
        }
      }

      onAccept({
        roomUrl: response.room_url,
        token: response.token,
        sessionId: response.session_id,
      });
    } catch (err) {
      setIsAccepting(false);
      if (onConsentRequired && isConsentRequiredError(err)) {
        onConsentRequired(handleAccept);
        return;
      }
      console.error('Failed to accept call:', err);
    }
  }

  async function handleReject() {
    setIsRejecting(true);
    try {
      if (call.is_circle_call) {
        await circleCallsAPI.declineCall(call.session_id, userType);
      } else if (userType === 'child') {
        await myCircleAPI.rejectIncomingCallAsChild(call.session_id);
      }
      onReject();
    } catch (err) {
      console.error('Failed to reject call:', err);
      setIsRejecting(false);
    }
  }

  const isVideoCall = call.session_type === 'video_call';
  const CallIcon = isVideoCall ? Video : Phone;

  // Calculate time since ringing
  const ringingSince = call.started_ringing_at
    ? Math.floor((now - new Date(call.started_ringing_at).getTime()) / 1000)
    : 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onDismiss()}>
      <DialogContent
        className="max-w-sm rounded-3xl p-8"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Caller Info */}
        <div className="text-center mb-8">
          {/* Animated ring indicator */}
          <div className="relative mx-auto w-24 h-24 mb-6" aria-hidden="true">
            <div className="absolute inset-0 rounded-full bg-cg-sage-subtle animate-ping opacity-75 motion-reduce:animate-none" />
            <div className="absolute inset-0 rounded-full bg-cg-sage-subtle animate-pulse motion-reduce:animate-none" />
            <div className="relative w-24 h-24 rounded-full bg-cg-sage flex items-center justify-center">
              <CallIcon className="h-10 w-10 text-white" />
            </div>
          </div>

          <DialogTitle className="text-2xl font-bold text-foreground mb-1 text-center">
            Incoming call
          </DialogTitle>
          <DialogDescription className="text-lg text-muted-foreground mb-2 text-center">
            {call.caller_name}
          </DialogDescription>
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <CallIcon className="h-4 w-4" aria-hidden="true" />
            <span>{isVideoCall ? 'Video call' : 'Voice call'}</span>
          </div>
          {ringingSince > 0 && (
            <p className="text-sm text-muted-foreground mt-2">
              Ringing for {ringingSince}s
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-4">
          {/* Reject Button */}
          <button
            type="button"
            onClick={handleReject}
            disabled={isAccepting || isRejecting}
            className="flex flex-col items-center gap-2 p-4 bg-cg-error-subtle rounded-2xl transition-colors disabled:opacity-50"
          >
            {isRejecting ? (
              <Loader2 className="h-8 w-8 text-cg-error animate-spin" aria-hidden="true" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-cg-error flex items-center justify-center" aria-hidden="true">
                <Phone className="h-6 w-6 text-white rotate-[135deg]" />
              </div>
            )}
            <span className="font-semibold text-cg-error-dark">Decline call</span>
          </button>

          {/* Accept Button */}
          <button
            type="button"
            onClick={handleAccept}
            disabled={isAccepting || isRejecting}
            className="flex flex-col items-center gap-2 p-4 bg-cg-sage-subtle rounded-2xl transition-colors disabled:opacity-50"
          >
            {isAccepting ? (
              <Loader2 className="h-8 w-8 text-cg-sage-dark animate-spin" aria-hidden="true" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-cg-sage flex items-center justify-center" aria-hidden="true">
                <CallIcon className="h-6 w-6 text-white" />
              </div>
            )}
            <span className="font-semibold text-cg-sage-dark">Answer call</span>
          </button>
        </div>

        {/* Info text */}
        <p className="text-center text-sm text-muted-foreground mt-6">
          The call ends on its own if no one answers.
        </p>
      </DialogContent>
    </Dialog>
  );
}
