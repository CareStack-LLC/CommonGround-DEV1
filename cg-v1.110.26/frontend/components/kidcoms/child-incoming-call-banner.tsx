'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Phone, PhoneIncoming, X, Video, Loader2 } from 'lucide-react';
import { myCircleAPI, circleCallsAPI, IncomingCall } from '@/lib/api';

interface ChildIncomingCallBannerProps {
  pollInterval?: number; // ms, default 3000
}

export function ChildIncomingCallBanner({
  pollInterval = 3000,
}: ChildIncomingCallBannerProps) {
  const router = useRouter();
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [callerImage, setCallerImage] = useState<string | null>(null);
  const [callerEmoji, setCallerEmoji] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [dismissedSessionIds, setDismissedSessionIds] = useState<Set<string>>(new Set());

  const checkForIncomingCalls = useCallback(async () => {
    try {
      const token = localStorage.getItem('child_token');
      if (!token) return;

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
    // Check if user is authenticated
    const token = localStorage.getItem('child_token');
    if (!token) return;

    // Initial check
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
          const contacts = JSON.parse(storedStr);
          const contact = contacts.find((c: any) => c.contact_id === incomingCall.circle_contact_id || c.id === incomingCall.circle_contact_id);

          if (contact) {
            setCallerImage(contact.profile_picture || null);

            // Map common relationship types to emojis
            const typeLower = (contact.contact_type || contact.relationship || '').toLowerCase();
            const emojiMap: Record<string, string> = {
              parent_a: '👩', parent_b: '👨', grandparent: '👴', grandma: '👵',
              aunt: '👩‍🦰', uncle: '👨‍🦱', cousin: '🧒', family_friend: '🤗',
              godparent: '💝', step_parent: '💕', sibling: '👦', therapist: '🧠',
              tutor: '📚', coach: '⚽', other: '💜'
            };
            setCallerEmoji(emojiMap[typeLower] || '👋');
          }
        }
      } catch (e) {
        console.error('Failed to parse child contacts:', e);
      }
    } else if (incomingCall?.caller_type === 'parent') {
      setCallerEmoji('👩'); // Generic parent fallback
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

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in">
      <div className="bg-card rounded-3xl p-8 max-w-sm w-full shadow-2xl text-center animate-in zoom-in-95 border border-border">
        {/* Animated calling indicator */}
        <div className="relative mx-auto w-28 h-28 mb-6">
          <div className="absolute inset-0 rounded-full bg-teal-100 dark:bg-teal-900/40 animate-ping opacity-75" />
          <div className="absolute inset-0 rounded-full bg-emerald-200 dark:bg-emerald-800/50 animate-pulse" />
          <div className="relative w-28 h-28 rounded-full bg-gradient-to-br from-teal-400 to-emerald-500 overflow-hidden flex items-center justify-center shadow-lg border-4 border-card">
            {callerImage ? (
              <img src={callerImage} alt={callerName} className="w-full h-full object-cover" />
            ) : callerEmoji ? (
              <span className="text-5xl">{callerEmoji}</span>
            ) : (
              <CallIcon className="h-12 w-12 text-white" />
            )}
          </div>
        </div>

        {/* Caller Info */}
        <div className="mb-8">
          <h2 className="text-3xl font-bold text-foreground mb-2">
            {callerName}
          </h2>
          <p className="text-lg text-muted-foreground">is calling you!</p>
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground/70 mt-2">
            <CallIcon className="h-4 w-4" />
            <span>{isVideoCall ? 'Video Call' : 'Voice Call'}</span>
          </div>
        </div>

        {/* Action Buttons - Kid-friendly large buttons */}
        <div className="grid grid-cols-2 gap-4">
          {/* Reject Button */}
          <button
            onClick={handleReject}
            disabled={isJoining || isRejecting}
            className="flex flex-col items-center gap-3 p-6 bg-red-100 dark:bg-red-950/30 hover:bg-red-200 dark:hover:bg-red-950/50 rounded-2xl transition-all hover:scale-105 disabled:opacity-50 disabled:hover:scale-100"
          >
            {isRejecting ? (
              <Loader2 className="h-10 w-10 text-red-600 dark:text-red-400 animate-spin" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center shadow-md">
                <X className="h-8 w-8 text-white" />
              </div>
            )}
            <span className="font-bold text-red-700 dark:text-red-400 text-lg">Not Now</span>
          </button>

          {/* Accept Button */}
          <button
            onClick={handleJoin}
            disabled={isJoining || isRejecting}
            className="flex flex-col items-center gap-3 p-6 bg-emerald-100 dark:bg-emerald-950/30 hover:bg-emerald-200 dark:hover:bg-emerald-950/50 rounded-2xl transition-all hover:scale-105 disabled:opacity-50 disabled:hover:scale-100"
          >
            {isJoining ? (
              <Loader2 className="h-10 w-10 text-emerald-600 dark:text-emerald-400 animate-spin" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-teal-400 to-emerald-500 flex items-center justify-center shadow-md">
                <CallIcon className="h-8 w-8 text-white" />
              </div>
            )}
            <span className="font-bold text-emerald-700 dark:text-emerald-400 text-lg">Answer!</span>
          </button>
        </div>

        {/* Fun message */}
        <p className="text-center text-sm text-muted-foreground/70 mt-6">
          Someone wants to talk to you!
        </p>
      </div>
    </div>
  );
}

export default ChildIncomingCallBanner;
