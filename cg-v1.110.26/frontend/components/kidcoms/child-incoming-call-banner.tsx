'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Phone, PhoneIncoming, X, Video, Loader2 } from 'lucide-react';
import { myCircleAPI, circleCallsAPI, IncomingCall } from '@/lib/api';
import { hasSession } from '@/lib/participant-session';

interface ChildIncomingCallBannerProps {
  pollInterval?: number; // ms, default 3000
}

export function ChildIncomingCallBanner({
  pollInterval = 3000,
}: ChildIncomingCallBannerProps) {
  const router = useRouter();
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [callerImage, setCallerImage] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [dismissedSessionIds, setDismissedSessionIds] = useState<Set<string>>(new Set());

  const checkForIncomingCalls = useCallback(async () => {
    try {
      if (!hasSession('child')) return;

      const response = await myCircleAPI.getIncomingCallsForChild();

      // Find a call that hasn't been dismissed
      const availableCall = response.items.find(
        (call) => !dismissedSessionIds.has(call.session_id)
      );

      if (availableCall) {
        setIncomingCall(availableCall);
      } else {
        setIncomingCall(null);
      }
    } catch (error) {
      // Silently fail - user might not be authenticated
      console.debug('Error checking for incoming calls:', error);
    }
  }, [dismissedSessionIds]);

  useEffect(() => {
    // Always poll: this banner is mounted by the KidSpace layout, which is
    // already on screen at sign-in, before there is a child session. Returning
    // early here meant a child who signed in never heard a call ring until
    // the page was reloaded. checkForIncomingCalls skips while signed out.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first poll, then every pollInterval
    checkForIncomingCalls();

    // Set up polling
    const interval = setInterval(checkForIncomingCalls, pollInterval);

    return () => clearInterval(interval);
  }, [checkForIncomingCalls, pollInterval]);

  // Lookup caller image when a call comes in
  useEffect(() => {
    if (incomingCall && incomingCall.circle_contact_id) {
      try {
        const storedStr = localStorage.getItem('child_contacts');
        if (storedStr) {
          const contacts = JSON.parse(storedStr) as Array<{ contact_id?: string; id?: string; profile_picture?: string }>;
          const contact = contacts.find((c) => c.contact_id === incomingCall.circle_contact_id || c.id === incomingCall.circle_contact_id);

          if (contact) {
            setCallerImage(contact.profile_picture || null);
          }
        }
      } catch (e) {
        console.error('Failed to parse child contacts:', e);
      }
    }
  }, [incomingCall]);

  const handleJoin = async () => {
    if (!incomingCall) return;

    setIsJoining(true);
    try {
      if (incomingCall.caller_type === 'circle_contact') {
        const childUserStr = localStorage.getItem('child_user');
        const childName = childUserStr ? JSON.parse(childUserStr).childName || 'Child' : 'Child';
        const joinData = await circleCallsAPI.joinCall(incomingCall.session_id, { user_name: childName }, 'child');

        // Store session info for the circle call page
        localStorage.setItem('circle_call_session', JSON.stringify({
          sessionId: joinData.session_id,
          roomUrl: joinData.room_url,
          token: joinData.token,
          contactName: incomingCall.caller_name,
          callType: incomingCall.session_type === 'voice_call' ? 'voice' : 'video',
          status: joinData.status,
          childName: incomingCall.child_name || 'Me',
          isIncoming: true,
        }));

        setIncomingCall(null);
        router.push(`/my-circle/child/circle-call/${joinData.session_id}`);
      } else {
        const joinData = await myCircleAPI.acceptIncomingCallAsChild(incomingCall.session_id);

        // Store session info for the call page
        localStorage.setItem('child_call_session', JSON.stringify({
          sessionId: joinData.session_id,
          roomUrl: joinData.room_url,
          token: joinData.token,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          allowedFeatures: (joinData as any).allowed_features ?? null,
          participantName: joinData.participant_name,
          contactName: incomingCall.caller_name,
          callType: incomingCall.session_type === 'voice_call' ? 'voice' : 'video',
          isIncoming: true,
        }));

        setIncomingCall(null);
        router.push(`/my-circle/child/call?session=${joinData.session_id}`);
      }
    } catch (error) {
      console.error('Error joining call:', error);
      setIsJoining(false);
    }
  };

  const handleReject = async () => {
    if (!incomingCall) return;

    setIsRejecting(true);
    try {
      if (incomingCall.caller_type === 'circle_contact') {
        await circleCallsAPI.declineCall(incomingCall.session_id, 'child');
      } else {
        await myCircleAPI.rejectIncomingCallAsChild(incomingCall.session_id);
      }
      setDismissedSessionIds((prev) => new Set(prev).add(incomingCall.session_id));
      setIncomingCall(null);
    } catch (error) {
      console.error('Error rejecting call:', error);
    } finally {
      setIsRejecting(false);
    }
  };

  const handleDismiss = () => {
    if (incomingCall) {
      setDismissedSessionIds((prev) => new Set(prev).add(incomingCall.session_id));
      setIncomingCall(null);
    }
  };

  if (!incomingCall) {
    return null;
  }

  const callerName = incomingCall.caller_name || 'Someone';
  const isVideoCall = incomingCall.session_type === 'video_call';

  const CallIcon = isVideoCall ? Video : Phone;

  const callerInitial = callerName.trim().charAt(0).toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'var(--portal-overlay)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kid-incoming-call-title"
        className="w-full max-w-sm rounded-kid border border-kid-line bg-kid-card p-8 text-center shadow-md"
      >
        {/* Caller picture: a still ring, no pulsing */}
        <div className="mx-auto mb-6 flex h-32 w-32 items-center justify-center rounded-full bg-kid-go-wash">
          <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border-4 border-kid-card bg-kid-go">
            {callerImage ? (
              <img src={callerImage} alt={callerName} className="h-full w-full object-cover" />
            ) : callerInitial ? (
              <span
                className="text-5xl font-bold text-white"
                style={{ fontFamily: 'var(--portal-font-heading)' }}
                aria-hidden="true"
              >
                {callerInitial}
              </span>
            ) : (
              <CallIcon className="h-12 w-12 text-white" aria-hidden="true" />
            )}
          </div>
        </div>

        {/* Caller Info */}
        <div className="mb-8">
          <h2
            id="kid-incoming-call-title"
            className="mb-2 text-3xl font-bold text-kid-ink"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            {callerName}
          </h2>
          <p className="text-lg text-kid-ink">wants to talk to you</p>
          <div className="mt-2 flex items-center justify-center gap-2 text-base text-kid-muted">
            <CallIcon className="h-5 w-5" aria-hidden="true" />
            <span>{isVideoCall ? 'Video call' : 'Voice call'}</span>
          </div>
        </div>

        {/* Big, clear choices */}
        <div className="grid grid-cols-2 gap-4">
          <button
            onClick={handleReject}
            disabled={isJoining || isRejecting}
            className="kid-target flex flex-col items-center gap-3 rounded-kid border border-kid-line bg-kid-wash p-5 transition-colors hover:bg-kid-help-wash disabled:opacity-50"
          >
            {isRejecting ? (
              <Loader2 className="h-10 w-10 animate-spin text-kid-help" aria-hidden="true" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-kid-help">
                <X className="h-8 w-8 text-white" aria-hidden="true" />
              </div>
            )}
            <span className="text-lg font-bold text-kid-ink">Not now</span>
          </button>

          <button
            onClick={handleJoin}
            disabled={isJoining || isRejecting}
            className="kid-target flex flex-col items-center gap-3 rounded-kid border border-kid-line bg-kid-go-wash p-5 transition-colors hover:bg-kid-wash disabled:opacity-50"
          >
            {isJoining ? (
              <Loader2 className="h-10 w-10 animate-spin text-kid-go" aria-hidden="true" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-kid-go">
                <CallIcon className="h-8 w-8 text-white" aria-hidden="true" />
              </div>
            )}
            <span className="text-lg font-bold text-kid-ink">Answer</span>
          </button>
        </div>

        <p className="mt-6 text-center text-base text-kid-muted">
          It&apos;s okay to say not now. They can call again later.
        </p>
      </div>
    </div>
  );
}

export default ChildIncomingCallBanner;
