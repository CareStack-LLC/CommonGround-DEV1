'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useRouter, useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import { circleCallsAPI } from '@/lib/api';
import { wsClient, WebSocketMessage, CircleCallAriaAlertEvent } from '@/lib/websocket';
import { useCallMonitor } from '@/hooks/use-call-monitor';
import { useChildWellbeingFlag } from '@/hooks/use-child-wellbeing-flag';
import { CallSafetyBadge, ChildBreakScreen } from '@/components/kidcoms/call-safety-status';
import {
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Loader2,
  ArrowLeft,
  AlertTriangle,
  Clock,
  Heart,
  Phone,
} from 'lucide-react';

interface CircleCallSession {
  sessionId: string;
  roomUrl: string;
  token: string;
  callType: 'video' | 'audio';
  status: string;
  contactName: string;
  childName: string;
}

interface VideoParticipant {
  sessionId: string;
  name: string;
  isLocal: boolean;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  videoOn: boolean;
  audioOn: boolean;
}

function CircleCallContent() {
  const router = useRouter();
  const params = useParams();
  const sessionId = params.sessionId as string;

  const [callSession, setCallSession] = useState<CircleCallSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [callEnded, setCallEnded] = useState(false);

  // Daily.co call object
  const callRef = useRef<DailyCall | null>(null);
  const callCreatedRef = useRef(false);
  const [isCallJoined, setIsCallJoined] = useState(false);
  const [isJoiningCall, setIsJoiningCall] = useState(false);
  // Mirror of callRef in state so hooks can react to it.
  const [joinedCall, setJoinedCall] = useState<DailyCall | null>(null);

  // Safety status comes from the server: this screen only says the call is
  // checked while the server confirmed a recent check. The child's device
  // never records or uploads anything for this.
  const safety = useCallMonitor({
    kind: 'circle',
    sessionId,
    auth: 'child',
    call: joinedCall,
    joined: isCallJoined,
  });
  // On-device wellbeing signal: no UI, no audio or words leave the device.
  useChildWellbeingFlag({ sessionId, active: isCallJoined });

  // Video/audio state
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isAudioOn, setIsAudioOn] = useState(true);
  const [participants, setParticipants] = useState<Map<string, VideoParticipant>>(new Map());

  // ARIA Safety Alert state
  const [ariaAlert, setAriaAlert] = useState<{
    severity: string;
    message: string;
    callTerminated: boolean;
  } | null>(null);

  // Child user data
  const [childUserName, setChildUserName] = useState<string>('');

  useEffect(() => {
    loadCallSession();
  }, [sessionId]);

  // Initialize Daily.co call when session is loaded
  useEffect(() => {
    if (callSession && !callCreatedRef.current && !isJoiningCall) {
      initializeCall();
    }

    return () => {
      if (callRef.current) {
        callRef.current.destroy();
        callRef.current = null;
        callCreatedRef.current = false;
      }
    };
  }, [callSession]);

  // Listen for ARIA alerts via WebSocket
  useEffect(() => {
    if (!sessionId) return;

    const handleAriaAlert = (data: WebSocketMessage) => {
      const alertData = data as unknown as CircleCallAriaAlertEvent;
      if (alertData.session_id !== sessionId) return;

      setAriaAlert({
        severity: alertData.severity,
        message: alertData.message,
        callTerminated: alertData.call_terminated,
      });

      // If call terminated, end the call
      if (alertData.call_terminated) {
        setTimeout(() => {
          handleLeaveCall();
        }, 3000);
      } else {
        // Auto-clear alert after 10 seconds
        setTimeout(() => setAriaAlert(null), 10000);
      }
    };

    wsClient.on('circle_call_aria_alert', handleAriaAlert);

    return () => {
      wsClient.off('circle_call_aria_alert', handleAriaAlert);
    };
  }, [sessionId]);

  function loadCallSession() {
    try {
      const sessionStr = localStorage.getItem('circle_call_session');
      if (!sessionStr) {
        setError("We couldn't find this call. It may have finished already.");
        setIsLoading(false);
        return;
      }

      const session = JSON.parse(sessionStr) as CircleCallSession;
      if (session.sessionId !== sessionId) {
        setError("This call doesn't match the one you picked. Go back and try again.");
        setIsLoading(false);
        return;
      }

      // Load child user data
      const userStr = localStorage.getItem('child_user');
      if (userStr) {
        const userData = JSON.parse(userStr);
        setChildUserName(userData.childName || session.childName);
      } else {
        setChildUserName(session.childName);
      }

      setCallSession(session);
      setIsLoading(false);
    } catch {
      setError("We couldn't open this call. Go back and try again.");
      setIsLoading(false);
    }
  }

  function updateParticipants(dailyParticipants: Record<string, DailyParticipant>) {
    const newParticipants = new Map<string, VideoParticipant>();

    Object.values(dailyParticipants).forEach((p) => {
      const tracks = p.tracks;
      newParticipants.set(p.session_id, {
        sessionId: p.session_id,
        name: p.user_name || 'Guest',
        isLocal: p.local,
        videoTrack: tracks?.video?.persistentTrack || null,
        audioTrack: tracks?.audio?.persistentTrack || null,
        videoOn: tracks?.video?.state === 'playable',
        audioOn: tracks?.audio?.state === 'playable',
      });
    });

    setParticipants(newParticipants);
  }

  async function initializeCall() {
    if (!callSession || callCreatedRef.current) return;

    try {
      callCreatedRef.current = true;
      setIsJoiningCall(true);
      console.log('[Circle Call] Creating Daily.co call object...');

      // Dynamically import Daily.co SDK
      const DailyIframe = (await import('@daily-co/daily-js')).default;

      const call = DailyIframe.createCallObject({
        audioSource: true,
        videoSource: callSession.callType === 'video',
      });

      callRef.current = call;

      // Event handlers
      call.on('joined-meeting', () => {
        console.log('[Circle Call] Joined meeting');
        setIsCallJoined(true);
        setJoinedCall(call);
        setIsJoiningCall(false);
        updateParticipants(call.participants());
      });

      call.on('participant-joined', () => {
        console.log('[Circle Call] Participant joined');
        updateParticipants(call.participants());
      });

      call.on('participant-left', () => {
        console.log('[Circle Call] Participant left');
        updateParticipants(call.participants());
      });

      call.on('participant-updated', () => {
        updateParticipants(call.participants());
      });

      call.on('track-started', () => {
        updateParticipants(call.participants());
      });

      call.on('track-stopped', () => {
        updateParticipants(call.participants());
      });

      call.on('left-meeting', () => {
        console.log('[Circle Call] Left meeting');
        setIsCallJoined(false);
        setJoinedCall(null);
        handleEndCall();
      });

      call.on('error', (event) => {
        console.error('[Circle Call] Daily.co error:', event);
        setError('Something stopped the call. You can go back and call again.');
        setIsJoiningCall(false);
      });

      // Join the call
      console.log('[Circle Call] Joining room...', { roomUrl: callSession.roomUrl });
      await call.join({
        url: callSession.roomUrl,
        token: callSession.token,
        userName: childUserName,
      });

      console.log('[Circle Call] Join completed');
    } catch (err) {
      console.error('[Circle Call] Error initializing call:', err);
      setError("We couldn't connect right now. Try again in a little while.");
      setIsJoiningCall(false);
      callCreatedRef.current = false;
    }
  }

  function handleEndCall() {
    localStorage.removeItem('circle_call_session');
    setCallEnded(true);

    setTimeout(() => {
      router.push('/my-circle/child/dashboard');
    }, 2000);
  }

  async function handleLeaveCall() {
    try {
      if (callRef.current) {
        await callRef.current.leave();
        callRef.current.destroy();
        callRef.current = null;
        callCreatedRef.current = false;
      }

      // Notify backend that call ended
      if (sessionId) {
        await circleCallsAPI.endCall(sessionId, 'child').catch(console.error);
      }

      handleEndCall();
    } catch (err) {
      console.error('[Circle Call] Error leaving call:', err);
      handleEndCall();
    }
  }

  function handleGoBack() {
    if (callRef.current) {
      callRef.current.leave();
      callRef.current.destroy();
      callRef.current = null;
      callCreatedRef.current = false;
    }
    localStorage.removeItem('circle_call_session');
    router.push('/my-circle/child/circle-contacts');
  }

  const toggleVideo = useCallback(async () => {
    if (callRef.current) {
      const newState = !isVideoOn;
      await callRef.current.setLocalVideo(newState);
      setIsVideoOn(newState);
    }
  }, [isVideoOn]);

  const toggleAudio = useCallback(async () => {
    if (callRef.current) {
      const newState = !isAudioOn;
      await callRef.current.setLocalAudio(newState);
      setIsAudioOn(newState);
    }
  }, [isAudioOn]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center p-4">
        <div className="text-center" role="status">
          <Loader2 className="h-16 w-16 animate-spin mx-auto mb-4 text-kid-go" aria-hidden="true" />
          <p className="text-xl font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            Getting your call ready
          </p>
          <p className="text-lg text-kid-muted mt-2">This only takes a moment.</p>
        </div>
      </div>
    );
  }

  if (error || !callSession) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center p-4">
        <div className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center" role="alert">
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-kid-info-wash" aria-hidden="true">
            <PhoneOff className="h-10 w-10 text-kid-info" />
          </div>
          <h1 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            The call didn&apos;t start
          </h1>
          <p className="text-lg text-kid-muted mb-6">{error || 'Something got in the way. Try again in a little while.'}</p>
          <button
            onClick={handleGoBack}
            className="kid-target inline-flex items-center justify-center gap-2 px-6 py-3 bg-kid-go hover:bg-kid-go-hover text-white rounded-kid text-lg font-bold transition-colors"
          >
            <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            Go back
          </button>
        </div>
      </div>
    );
  }

  if (callEnded) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center p-4">
        <div className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center" role="status">
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-kid-go-wash" aria-hidden="true">
            <Heart className="h-10 w-10 text-kid-go" />
          </div>
          <h1 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            Call finished
          </h1>
          <p className="text-lg text-kid-ink mb-4">
            Thanks for talking with {callSession.contactName}.
          </p>
          <p className="text-base text-kid-muted">Taking you back home…</p>
        </div>
      </div>
    );
  }

  const participantList = Array.from(participants.values());
  const localParticipant = participantList.find((p) => p.isLocal);
  const remoteParticipants = participantList.filter((p) => !p.isLocal);

  return (
    <div className="flex h-screen bg-kid-cream">
      {/* ARIA Safety Alert Overlay */}
      {ariaAlert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'var(--portal-overlay)' }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="circle-call-aria-title"
            className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center shadow-md"
          >
            <div className="w-16 h-16 rounded-full bg-kid-wash flex items-center justify-center mx-auto mb-4" aria-hidden="true">
              <AlertTriangle className="h-8 w-8 text-kid-warm" />
            </div>
            <h2
              id="circle-call-aria-title"
              className="text-xl font-bold text-kid-ink mb-2"
              style={{ fontFamily: 'var(--portal-font-heading)' }}
            >
              {ariaAlert.callTerminated ? 'This call is ending' : 'A quick safety note'}
            </h2>
            <p className="text-lg text-kid-ink mb-4">{ariaAlert.message}</p>
            {ariaAlert.callTerminated ? (
              <p className="text-base text-kid-muted">You didn&apos;t do anything wrong. A grown-up will check in.</p>
            ) : (
              <button
                onClick={() => setAriaAlert(null)}
                className="kid-target px-6 py-3 bg-kid-go hover:bg-kid-go-hover text-white rounded-kid text-lg font-bold transition-colors"
              >
                Okay
              </button>
            )}
          </div>
        </div>
      )}

      {/* Calm break screen while the other person is paused by safety checks */}
      {!ariaAlert && <ChildBreakScreen state={safety.state} childText={safety.childText} />}

      {/* Main Video Area */}
      <div className="flex-1 flex flex-col">
        {/* Header */}
        <header className="bg-kid-card border-b border-kid-line px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button aria-label="Back"
              onClick={handleGoBack}
              className="kid-target flex items-center justify-center rounded-kid bg-kid-wash text-kid-ink hover:bg-kid-go-wash transition-colors"
            >
              <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-kid-ink truncate" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                {isCallJoined ? `Talking with ${callSession.contactName}` : 'Connecting…'}
              </h1>
              <p className="text-base text-kid-muted flex flex-wrap items-center gap-x-3">
                <span className="inline-flex items-center gap-1">
                  {callSession.callType === 'video'
                    ? <Video className="h-4 w-4" aria-hidden="true" />
                    : <Phone className="h-4 w-4" aria-hidden="true" />}
                  {callSession.callType === 'video' ? 'Video call' : 'Voice call'}
                </span>
                <CallSafetyBadge state={safety.state} variant="child" />
              </p>
            </div>
          </div>
          <span className={`shrink-0 px-3 py-1 rounded-full text-base font-bold ${isCallJoined ? 'bg-kid-go-wash text-kid-go' : 'bg-kid-wash text-kid-warm'}`}>
            {participantList.length} {participantList.length === 1 ? 'person' : 'people'}
          </span>
        </header>

        {/* Video Area */}
        <div className="flex-1 relative overflow-hidden">
          {!isCallJoined ? (
            <div className="h-full bg-kid-wash flex items-center justify-center p-4">
              <div className="text-center" role="status">
                <Loader2 className="h-16 w-16 animate-spin text-kid-go mx-auto mb-4" aria-hidden="true" />
                <p className="text-kid-ink text-xl font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  {isJoiningCall ? 'Joining the call…' : 'Connecting…'}
                </p>
                <p className="text-lg text-kid-muted mt-2">Almost there.</p>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Layout */}
              <div className="md:hidden h-full relative">
                {remoteParticipants.length > 0 ? (
                  <VideoTile participant={remoteParticipants[0]} isFullScreen />
                ) : (
                  <div className="h-full bg-kid-wash flex items-center justify-center p-4">
                    <div className="text-center">
                      <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-kid-card border border-kid-line" aria-hidden="true">
                        <Clock className="h-10 w-10 text-kid-info" />
                      </div>
                      <p className="text-kid-ink text-lg font-bold">Waiting for {callSession.contactName} to join</p>
                    </div>
                  </div>
                )}

                {/* Local participant PiP */}
                {localParticipant && (
                  <div className="absolute top-4 right-4 w-28 h-40 rounded-2xl overflow-hidden border-4 border-kid-card z-10">
                    <VideoTile participant={localParticipant} isCompact />
                  </div>
                )}
              </div>

              {/* Desktop Layout */}
              <div
                className="hidden md:grid h-full gap-3 p-3"
                style={{
                  gridTemplateColumns: participantList.length === 1 ? '1fr' : '1fr 1fr',
                  gridTemplateRows: '1fr',
                }}
              >
                {participantList.map((participant) => (
                  <VideoTile key={participant.sessionId} participant={participant} />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Controls Bar */}
        <div className="bg-kid-card border-t border-kid-line px-4 py-4">
          <div className="flex items-center justify-center gap-4">
            {/* Audio Toggle */}
            <button aria-label={isAudioOn ? 'Turn microphone off' : 'Turn microphone on'}
              aria-pressed={!isAudioOn}
              onClick={toggleAudio}
              disabled={!isCallJoined}
              className={`kid-target flex items-center justify-center rounded-full transition-colors ${isAudioOn
                  ? 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                  : 'bg-kid-info text-white'
                } ${!isCallJoined ? 'opacity-50 cursor-not-allowed' : ''}`}
              title={isAudioOn ? 'Mute' : 'Unmute'}
            >
              {isAudioOn ? <Mic className="h-7 w-7" aria-hidden="true" /> : <MicOff className="h-7 w-7" aria-hidden="true" />}
            </button>

            {/* Video Toggle */}
            {callSession.callType === 'video' && (
              <button aria-label={isVideoOn ? 'Turn camera off' : 'Turn camera on'}
                aria-pressed={!isVideoOn}
                onClick={toggleVideo}
                disabled={!isCallJoined}
                className={`kid-target flex items-center justify-center rounded-full transition-colors ${isVideoOn
                    ? 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                    : 'bg-kid-info text-white'
                  } ${!isCallJoined ? 'opacity-50 cursor-not-allowed' : ''}`}
                title={isVideoOn ? 'Turn off camera' : 'Turn on camera'}
              >
                {isVideoOn ? <Video className="h-7 w-7" aria-hidden="true" /> : <VideoOff className="h-7 w-7" aria-hidden="true" />}
              </button>
            )}

            {/* End Call */}
            <button aria-label="Hang up"
              onClick={handleLeaveCall}
              className="kid-target flex items-center justify-center gap-2 rounded-full bg-kid-help hover:bg-[#8F1C13] px-6 text-white text-lg font-bold transition-colors"
              title="Hang up"
            >
              <PhoneOff className="h-7 w-7" aria-hidden="true" />
              <span>Hang up</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Video Tile Component
interface VideoTileProps {
  participant: VideoParticipant;
  isFullScreen?: boolean;
  isCompact?: boolean;
}

function VideoTile({ participant, isFullScreen, isCompact }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (participant.videoTrack) {
      const stream = new MediaStream([participant.videoTrack]);
      video.srcObject = stream;
      video.play().catch(console.error);
    } else {
      video.srcObject = null;
    }
  }, [participant.videoTrack]);

  useEffect(() => {
    if (participant.isLocal) return;

    if (participant.audioTrack && audioRef.current) {
      const stream = new MediaStream([participant.audioTrack]);
      audioRef.current.srcObject = stream;
      audioRef.current.play().catch(console.error);
    }

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.srcObject = null;
      }
    };
  }, [participant.audioTrack, participant.isLocal]);

  const initial = participant.name[0]?.toUpperCase() || '?';

  if (isCompact) {
    return (
      <div className="relative h-full w-full bg-kid-ink">
        {participant.videoOn && participant.videoTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={participant.isLocal}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-kid-go-wash">
            <div className="w-12 h-12 rounded-full bg-kid-go flex items-center justify-center text-white text-lg font-bold">
              {initial}
            </div>
          </div>
        )}
        {!participant.audioOn && (
          <div className="absolute bottom-1 right-1 p-1 bg-kid-info rounded-full" aria-label="Microphone off">
            <MicOff className="h-4 w-4 text-white" aria-hidden="true" />
          </div>
        )}
        {!participant.isLocal && <audio ref={audioRef} />}
      </div>
    );
  }

  if (isFullScreen) {
    return (
      <div className="relative h-full w-full bg-kid-ink">
        {participant.videoOn && participant.videoTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={participant.isLocal}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-kid-go-wash">
            <div className="w-32 h-32 rounded-full bg-kid-go flex items-center justify-center text-white text-5xl font-bold">
              {initial}
            </div>
          </div>
        )}
        <div className="absolute bottom-6 left-0 right-0 text-center">
          <span className="text-kid-ink text-xl font-bold bg-kid-card border border-kid-line px-6 py-2 rounded-full">
            {participant.name}
          </span>
        </div>
        {!participant.audioOn && (
          <div className="absolute bottom-6 right-4 p-2 bg-kid-info rounded-full" aria-label="Microphone off">
            <MicOff className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
        )}
        {!participant.isLocal && <audio ref={audioRef} />}
      </div>
    );
  }

  return (
    <div className="relative bg-kid-ink rounded-kid overflow-hidden h-full border border-kid-line">
      {participant.videoOn && participant.videoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-kid-go-wash">
          <div className="w-24 h-24 rounded-full bg-kid-go flex items-center justify-center text-white text-4xl font-bold">
            {initial}
          </div>
        </div>
      )}

      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
        <span className="text-kid-ink text-base font-bold bg-kid-card border border-kid-line px-4 py-1.5 rounded-full">
          {participant.name}
          {participant.isLocal && ' (You)'}
        </span>
        <div className="flex items-center gap-2">
          {!participant.audioOn && (
            <span className="p-1.5 bg-kid-info rounded-full" aria-label="Microphone off">
              <MicOff className="h-4 w-4 text-white" aria-hidden="true" />
            </span>
          )}
          {!participant.videoOn && (
            <span className="p-1.5 bg-kid-info rounded-full" aria-label="Camera off">
              <VideoOff className="h-4 w-4 text-white" aria-hidden="true" />
            </span>
          )}
        </div>
      </div>

      {!participant.isLocal && <audio ref={audioRef} />}
    </div>
  );
}

export default function CircleCallPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-kid-cream flex items-center justify-center">
          <div className="text-center" role="status">
            <Loader2 className="h-16 w-16 animate-spin mx-auto mb-4 text-kid-go" aria-hidden="true" />
            <p className="text-xl font-bold text-kid-ink">Loading…</p>
          </div>
        </div>
      }
    >
      <CircleCallContent />
    </Suspense>
  );
}
