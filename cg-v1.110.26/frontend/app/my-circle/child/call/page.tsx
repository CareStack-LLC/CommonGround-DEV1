'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import { useARIASentimentShield, type ARIAIntervention } from '@/hooks/use-aria-sentiment-shield';
import {
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  MessageCircle,
  Film,
  Gamepad2,
  PenTool,
  Users,
  Loader2,
  ArrowLeft,
  Send,
  Shield,
  AlertTriangle,
  Clock,
  Heart,
  Phone,
} from 'lucide-react';
// Dynamically import TheaterMode to avoid SSR issues with Daily.co
const TheaterMode = dynamic(
  () => import('@/components/kidcoms/theater-mode').then((mod) => mod.TheaterMode),
  { ssr: false }
);
// Dynamically import ArcadeMode
const ArcadeMode = dynamic(
  () => import('@/components/kidcoms/arcade-mode').then((mod) => mod.ArcadeMode),
  { ssr: false }
);
// Dynamically import WhiteboardMode (Excalidraw is browser-only)
const WhiteboardMode = dynamic(
  () => import('@/components/kidcoms/whiteboard-mode').then((mod) => mod.WhiteboardMode),
  { ssr: false }
);

interface CallSession {
  sessionId: string;
  roomUrl: string;
  token: string;
  participantName: string;
  contactName: string;
  callType: 'video' | 'voice';
}

interface VideoParticipant {
  odId: string;
  odName: string;
  isLocal: boolean;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  videoOn: boolean;
  audioOn: boolean;
}

function ChildCallContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session');

  const [callSession, setCallSession] = useState<CallSession | null>(null);
  // Activities the parents switched off in KidComs settings stay hidden.
  const featureAllowed = (f: 'theater' | 'arcade' | 'whiteboard') => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allowed = (callSession as any)?.allowedFeatures as Record<string, boolean> | null | undefined;
    return !allowed || allowed[f] !== false;
  };
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [callEnded, setCallEnded] = useState(false);

  // Daily.co call object
  const callRef = useRef<DailyCall | null>(null);
  const callCreatedRef = useRef(false);
  const [isCallJoined, setIsCallJoined] = useState(false);
  // Supervised visit: the server can pause the visit (a calm break screen for
  // the child) or end it. Warnings to the parent never reach the child.
  const [supervisionBreak, setSupervisionBreak] = useState<string | null>(null);
  const [isJoiningCall, setIsJoiningCall] = useState(false);

  // Video/audio state
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isAudioOn, setIsAudioOn] = useState(true);
  const [participants, setParticipants] = useState<Map<string, VideoParticipant>>(new Map());

  // Side panel
  const [activePanel, setActivePanel] = useState<'chat' | 'participants' | null>(null);
  const [messages, setMessages] = useState<{ id: string; sender: string; content: string; time: Date }[]>([]);
  const [newMessage, setNewMessage] = useState('');

  // Theater mode
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  // Arcade mode
  const [isArcadeMode, setIsArcadeMode] = useState(false);
  // Whiteboard mode
  const [isWhiteboardMode, setIsWhiteboardMode] = useState(false);

  // Child user data
  const [childUserId, setChildUserId] = useState<string>('');
  const [childUserName, setChildUserName] = useState<string>('');

  // ARIA Sentiment Shield state
  const [ariaWarning, setAriaWarning] = useState<{
    type: string;
    message: string;
    severity: string;
  } | null>(null);
  const callStartTime = useRef<number>(0);

  // Handle ARIA interventions
  const handleARIAIntervention = useCallback((intervention: ARIAIntervention) => {
    console.log('[ARIA Shield] Child call intervention:', intervention);
    setAriaWarning({
      type: intervention.type,
      message: intervention.message,
      severity: intervention.severity,
    });

    // Auto-clear warning after 10 seconds for non-terminate interventions
    if (intervention.type !== 'terminate') {
      setTimeout(() => setAriaWarning(null), 10000);
    }
  }, []);

  // ARIA Sentiment Shield hook - for child safety monitoring
  const {
    isMonitoring: isARIAMonitoring,
    isTranscribing,
    startMonitoring: startARIAMonitoring,
    stopMonitoring: stopARIAMonitoring,
  } = useARIASentimentShield({
    callRef,
    sessionId: callSession?.sessionId || '',
    sessionType: 'my_circle',
    userId: childUserId,
    userName: childUserName,
    sensitivityLevel: 'moderate', // Default moderate for child calls
    callStartTime: callStartTime.current,
    onIntervention: handleARIAIntervention,
    onError: (err) => console.error('[ARIA Shield] Error:', err),
  });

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

  // Start ARIA Sentiment Shield when call joins
  useEffect(() => {
    if (isCallJoined && callRef.current && !isARIAMonitoring) {
      // Set call start time
      callStartTime.current = Date.now();
      // Delay to ensure audio is ready
      const timeoutId = setTimeout(() => {
        startARIAMonitoring();
      }, 1500);
      return () => clearTimeout(timeoutId);
    }
  }, [isCallJoined, isARIAMonitoring, startARIAMonitoring]);

  // Stop ARIA monitoring when call ends
  useEffect(() => {
    if (!isCallJoined && isARIAMonitoring) {
      stopARIAMonitoring();
    }
  }, [isCallJoined, isARIAMonitoring, stopARIAMonitoring]);

  // Listen for theater mode messages at session level (to auto-enter theater mode)
  useEffect(() => {
    const call = callRef.current;
    if (!call || !isCallJoined) return;

    const handleTheaterMessage = (event: { data: { type?: string; data?: { action?: string; senderId?: string } } }) => {
      const message = event.data;
      if (message.type !== 'theater_control') return;

      // If someone else starts theater mode and we're not in it, auto-enter
      if (message.data?.action === 'start' && message.data?.senderId !== childUserId && !isTheaterMode) {
        console.log('Theater: Auto-entering theater mode (other participant started)');
        setIsTheaterMode(true);
      }

      // If someone else stops theater mode
      if (message.data?.action === 'stop' && message.data?.senderId !== childUserId && isTheaterMode) {
        console.log('Theater: Other participant exited theater mode');
      }
    };

    call.on('app-message', handleTheaterMessage);
    return () => {
      call.off('app-message', handleTheaterMessage);
    };
  }, [isCallJoined, isTheaterMode, childUserId]);

  // Supervised visit: pause / resume / end messages from the server.
  useEffect(() => {
    const call = callRef.current;
    if (!call || !isCallJoined) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const onMessage = (ev: { data?: any }) => {
      const msg = ev?.data;
      if (!msg || msg.type !== 'supervision') return;
      if (msg.action === 'pause') setSupervisionBreak(msg.child_text || "Let's take a short break.");
      if (msg.action === 'resume') setSupervisionBreak(null);
      if (msg.action === 'end') {
        setSupervisionBreak(null);
        void call.leave();
      }
    };
    call.on('app-message', onMessage);
    return () => {
      call.off('app-message', onMessage);
    };
  }, [isCallJoined]);

  function loadCallSession() {
    try {
      const sessionStr = localStorage.getItem('child_call_session');
      if (!sessionStr) {
        setError("We couldn't find this call. It may have finished already.");
        setIsLoading(false);
        return;
      }

      const session = JSON.parse(sessionStr) as CallSession;
      if (session.sessionId !== sessionId) {
        setError("This call doesn't match the one you picked. Go back and try again.");
        setIsLoading(false);
        return;
      }

      // Load child user data
      const userStr = localStorage.getItem('child_user');
      if (userStr) {
        const userData = JSON.parse(userStr);
        setChildUserId(userData.childId || userData.userId || '');
        setChildUserName(userData.childName || session.participantName);
      } else {
        setChildUserName(session.participantName);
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
        odId: p.session_id,
        odName: p.user_name || 'Guest',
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
      console.log('Creating Daily.co call object for child...');

      // Dynamically import Daily.co SDK (requires browser APIs)
      const DailyIframe = (await import('@daily-co/daily-js')).default;

      const call = DailyIframe.createCallObject({
        audioSource: true,
        videoSource: callSession.callType === 'video',
      });

      callRef.current = call;

      // Event handlers
      call.on('joined-meeting', () => {
        console.log('Daily.co: Child joined meeting');
        setIsCallJoined(true);
        setIsJoiningCall(false);
        updateParticipants(call.participants());
      });

      call.on('participant-joined', () => {
        console.log('Daily.co: participant-joined');
        updateParticipants(call.participants());
      });

      call.on('participant-left', () => {
        console.log('Daily.co: participant-left');
        updateParticipants(call.participants());
      });

      call.on('participant-updated', () => {
        updateParticipants(call.participants());
      });

      call.on('track-started', () => {
        console.log('Daily.co: track-started');
        updateParticipants(call.participants());
      });

      call.on('track-stopped', () => {
        console.log('Daily.co: track-stopped');
        updateParticipants(call.participants());
      });

      call.on('left-meeting', () => {
        console.log('Daily.co: left-meeting');
        setIsCallJoined(false);
        handleEndCall();
      });

      call.on('error', (event) => {
        console.error('Daily.co error:', event);
        setError('Something stopped the call. You can go back and call again.');
        setIsJoiningCall(false);
      });

      // Join the call
      console.log('Joining Daily.co room...', { roomUrl: callSession.roomUrl });
      await call.join({
        url: callSession.roomUrl,
        token: callSession.token,
        userName: callSession.participantName,
      });

      console.log('Daily.co join completed for child');
    } catch (err) {
      console.error('Error initializing Daily.co call:', err);
      setError("We couldn't connect right now. Try again in a little while.");
      setIsJoiningCall(false);
      callCreatedRef.current = false;
    }
  }

  function handleEndCall() {
    localStorage.removeItem('child_call_session');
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
      handleEndCall();
    } catch (err) {
      console.error('Error leaving call:', err);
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
    localStorage.removeItem('child_call_session');
    router.push('/my-circle/child/dashboard');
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

  function handleSendMessage() {
    if (!newMessage.trim()) return;

    // Add message locally (in a real implementation, this would go through the backend)
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        sender: childUserName,
        content: newMessage.trim(),
        time: new Date(),
      },
    ]);
    setNewMessage('');
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center p-4">
        <div className="text-center" role="status">
          <Loader2 className="h-16 w-16 animate-spin mx-auto mb-4 text-kid-go" aria-hidden="true" />
          <p className="text-xl font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>Getting your call ready</p>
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
          <h1 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>The call didn&apos;t start</h1>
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
          <h1 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>Call finished</h1>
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
      {/* Supervised visit break screen (child-facing, calm) */}
      {supervisionBreak && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-kid-cream p-6">
          <div role="status" aria-live="polite" className="max-w-sm rounded-kid border border-kid-line bg-kid-card p-8 text-center text-kid-ink">
            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-kid-info-wash" aria-hidden="true">
              <Clock className="h-10 w-10 text-kid-info" />
            </div>
            <p className="text-2xl font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>Short break</p>
            <p className="mt-3 text-lg">{supervisionBreak}</p>
            <p className="mt-2 text-base text-kid-muted">The call will come back in a moment.</p>
          </div>
        </div>
      )}
      {/* ARIA Warning Overlay */}
      {ariaWarning && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'var(--portal-overlay)' }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="child-call-aria-title"
            className="bg-kid-card rounded-kid border border-kid-line p-8 max-w-md w-full text-center shadow-md"
          >
            <div className="w-16 h-16 rounded-full bg-kid-wash flex items-center justify-center mx-auto mb-4" aria-hidden="true">
              <AlertTriangle className="h-8 w-8 text-kid-warm" />
            </div>
            <h2 id="child-call-aria-title" className="text-xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>
              {ariaWarning.type === 'terminate' ? 'This call is ending' : 'A quick reminder'}
            </h2>
            <p className="text-lg text-kid-ink mb-4">{ariaWarning.message}</p>
            {ariaWarning.type === 'terminate' ? (
              <p className="text-base text-kid-muted">You didn&apos;t do anything wrong. A grown-up will check in.</p>
            ) : (
              <button
                onClick={() => setAriaWarning(null)}
                className="kid-target px-6 py-3 bg-kid-go hover:bg-kid-go-hover text-white rounded-kid text-lg font-bold transition-colors"
              >
                Okay
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Video Area */}
      <div className="flex-1 flex flex-col">
        {/* Header - Desktop */}
        <header className="hidden md:flex bg-kid-card border-b border-kid-line px-4 py-3 items-center justify-between gap-3">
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
                {isARIAMonitoring && (
                  <span className="inline-flex items-center gap-1 text-kid-go">
                    <Shield className="h-4 w-4" aria-hidden="true" /> Kept safe by ARIA
                  </span>
                )}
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
              {/* Mobile Layout (FaceTime style) */}
              <div className="md:hidden h-full relative">
                {remoteParticipants.length > 0 ? (
                  <VideoTile participant={remoteParticipants[0]} isFullScreen />
                ) : (
                  <div className="h-full bg-kid-wash flex items-center justify-center p-4">
                    <div className="text-center">
                      <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-kid-card border border-kid-line" aria-hidden="true">
                        <Clock className="h-10 w-10 text-kid-info" />
                      </div>
                      <p className="text-kid-ink text-lg font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>Waiting for {callSession.contactName} to join</p>
                    </div>
                  </div>
                )}

                {/* Local participant PiP */}
                {localParticipant && (
                  <div className="absolute top-4 right-4 w-28 h-40 rounded-2xl overflow-hidden border-4 border-kid-card z-10">
                    <VideoTile participant={localParticipant} isCompact />
                  </div>
                )}

                {/* Mobile back button */}
                <button aria-label="Back"
                  onClick={handleGoBack}
                  className="kid-target absolute top-4 left-4 z-10 flex items-center justify-center bg-kid-card text-kid-ink rounded-full border border-kid-line"
                >
                  <ArrowLeft className="h-6 w-6" aria-hidden="true" />
                </button>
              </div>

              {/* Desktop Layout (Grid) */}
              <div
                className="hidden md:grid h-full gap-3 p-3"
                style={{
                  gridTemplateColumns:
                    participantList.length === 1
                      ? '1fr'
                      : participantList.length === 2
                        ? '1fr 1fr'
                        : '1fr 1fr',
                  gridTemplateRows:
                    participantList.length <= 2 ? '1fr' : participantList.length <= 4 ? '1fr 1fr' : '1fr 1fr',
                }}
              >
                {participantList.map((participant) => (
                  <VideoTile key={participant.odId} participant={participant} />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Controls Bar */}
        <div className="bg-kid-card px-4 py-4 absolute md:relative bottom-0 left-0 right-0 safe-area-bottom border-t border-kid-line">
          <div className="flex flex-wrap items-center justify-center gap-3 md:gap-4">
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

            {/* End Call */}
            <button aria-label="Hang up"
              onClick={handleLeaveCall}
              className="kid-target flex items-center justify-center gap-2 rounded-full bg-kid-help hover:bg-[#8F1C13] px-6 text-white text-lg font-bold transition-colors"
              title="Hang up"
            >
              <PhoneOff className="h-7 w-7" aria-hidden="true" />
              <span>Hang up</span>
            </button>

            {/* Divider */}
            <div className="hidden md:block w-px h-10 bg-kid-line" aria-hidden="true" />

            {/* Chat Toggle - Desktop only */}
            <button aria-label="Chat"
              aria-pressed={activePanel === 'chat'}
              onClick={() => setActivePanel(activePanel === 'chat' ? null : 'chat')}
              className={`hidden md:flex items-center justify-center rounded-full transition-colors ${activePanel === 'chat'
                ? 'bg-kid-go text-white'
                : 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                }`}
              title="Chat"
            >
              <MessageCircle className="h-6 w-6" aria-hidden="true" />
            </button>

            {/* Participants Toggle - Desktop only */}
            <button aria-label="Who's here"
              aria-pressed={activePanel === 'participants'}
              onClick={() => setActivePanel(activePanel === 'participants' ? null : 'participants')}
              className={`hidden md:flex items-center justify-center rounded-full transition-colors ${activePanel === 'participants'
                ? 'bg-kid-go text-white'
                : 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                }`}
              title="Who's here"
            >
              <Users className="h-6 w-6" aria-hidden="true" />
            </button>

            {/* Theater Mode - Watch Together */}
            {featureAllowed('theater') && (
            <button aria-label="Watch together"
              onClick={() => setIsTheaterMode(true)}
              disabled={!isCallJoined}
              className={`kid-target flex items-center justify-center rounded-full transition-colors ${!isCallJoined
                ? 'bg-kid-wash text-kid-muted border border-kid-line opacity-50 cursor-not-allowed'
                : 'bg-kid-warm hover:bg-kid-warm-hover text-white'
                }`}
              title="Watch together"
            >
              <Film className="h-7 w-7 md:h-6 md:w-6" aria-hidden="true" />
            </button>
            )}

            {/* Games */}
            {featureAllowed('arcade') && (
            <button aria-label="Play games"
              onClick={() => setIsArcadeMode(true)}
              disabled={!isCallJoined}
              className={`kid-target flex items-center justify-center rounded-full transition-colors ${!isCallJoined
                ? 'bg-kid-wash text-kid-muted border border-kid-line opacity-50 cursor-not-allowed'
                : 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                }`}
              title="Play games"
            >
              <Gamepad2 className="h-7 w-7 md:h-6 md:w-6" aria-hidden="true" />
            </button>
            )}

            {/* Whiteboard - Draw Together */}
            {featureAllowed('whiteboard') && (
            <button aria-label="Draw together"
              onClick={() => setIsWhiteboardMode(true)}
              disabled={!isCallJoined}
              className={`hidden md:flex items-center justify-center rounded-full transition-colors ${!isCallJoined
                ? 'bg-kid-wash text-kid-muted border border-kid-line opacity-50 cursor-not-allowed'
                : 'bg-kid-wash text-kid-ink hover:bg-kid-go-wash border border-kid-line'
                }`}
              title="Draw together"
            >
              <PenTool className="h-6 w-6" aria-hidden="true" />
            </button>
            )}
          </div>
        </div>
      </div>

      {/* Side Panel */}
      {activePanel && (
        <div className="w-80 bg-kid-card border-l border-kid-line flex flex-col">
          <div className="p-4 border-b border-kid-line">
            <h3 className="text-kid-ink font-bold text-lg flex items-center gap-2" style={{ fontFamily: 'var(--portal-font-heading)' }}>
              {activePanel === 'chat'
                ? <MessageCircle className="h-5 w-5 text-kid-go" aria-hidden="true" />
                : <Users className="h-5 w-5 text-kid-go" aria-hidden="true" />}
              {activePanel === 'chat' ? 'Chat' : "Who's here"}
            </h3>
          </div>

          <div className="flex-1 overflow-y-auto">
            {activePanel === 'chat' && (
              <div className="flex flex-col h-full">
                <div className="flex-1 p-4 space-y-3 overflow-y-auto">
                  {messages.length === 0 ? (
                    <div className="text-center py-8">
                      <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-kid-go-wash" aria-hidden="true">
                        <MessageCircle className="h-7 w-7 text-kid-go" />
                      </div>
                      <p className="text-kid-ink text-base font-semibold">No messages yet</p>
                      <p className="text-kid-muted text-base">Say hi.</p>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <div key={msg.id} className="p-3 bg-kid-wash rounded-2xl border border-kid-line">
                        <div className="flex items-center justify-between mb-1 gap-2">
                          <span className="text-base font-bold text-kid-go" style={{ fontFamily: 'var(--portal-font-heading)' }}>{msg.sender}</span>
                          <span className="text-base text-kid-muted">
                            {msg.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-kid-ink text-base">{msg.content}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="p-4 border-t border-kid-line">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                      placeholder="Type a message"
                      aria-label="Type a message"
                      className="flex-1 min-w-0 bg-kid-card text-kid-ink rounded-2xl px-4 py-3 text-base outline-none focus:border-kid-go border-2 border-kid-line placeholder:text-kid-muted"
                    />
                    <button aria-label="Send message"
                      onClick={handleSendMessage}
                      disabled={!newMessage.trim()}
                      className="flex items-center justify-center bg-kid-go hover:bg-kid-go-hover text-white rounded-2xl disabled:opacity-50 transition-colors"
                    >
                      <Send className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activePanel === 'participants' && (
              <div className="p-4 space-y-3">
                {participantList.map((participant) => (
                  <div
                    key={participant.odId}
                    className="flex items-center gap-3 p-3 bg-kid-wash rounded-2xl border border-kid-line"
                  >
                    <div className="w-12 h-12 shrink-0 rounded-full bg-kid-go flex items-center justify-center text-white text-lg font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                      {participant.odName[0]?.toUpperCase() || '?'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-kid-ink font-bold truncate" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                        {participant.odName}
                        {participant.isLocal && ' (You)'}
                      </p>
                      <p className="text-base text-kid-muted">
                        {participant.audioOn ? 'Mic on' : 'Mic off'}
                        {' · '}
                        {participant.videoOn ? 'Camera on' : 'Camera off'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Theater Mode Overlay */}
      <TheaterMode
        isActive={isTheaterMode}
        userId={childUserId}
        userName={childUserName}
        callRef={callRef}
        participants={participants}
        isVideoOn={isVideoOn}
        isAudioOn={isAudioOn}
        onToggleVideo={toggleVideo}
        onToggleAudio={toggleAudio}
        onExit={() => setIsTheaterMode(false)}
      />

      {/* Arcade Mode Overlay */}
      <ArcadeMode
        isActive={isArcadeMode}
        userId={childUserId}
        callRef={callRef}
        participants={participants}
        onExit={() => setIsArcadeMode(false)}
      />

      {/* Whiteboard Mode Overlay */}
      <WhiteboardMode
        isActive={isWhiteboardMode}
        userId={childUserId}
        userName={childUserName}
        callRef={callRef}
        onExit={() => setIsWhiteboardMode(false)}
      />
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

  // Handle audio for remote participants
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

  const initial = participant.odName[0]?.toUpperCase() || '?';

  // Compact mode for PiP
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
            <div className="w-12 h-12 rounded-full bg-kid-go flex items-center justify-center text-white text-lg font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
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

  // Full screen mode for remote participant on mobile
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
            <div className="w-32 h-32 rounded-full bg-kid-go flex items-center justify-center text-white text-5xl font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
              {initial}
            </div>
          </div>
        )}
        {/* Name label */}
        <div className="absolute bottom-28 left-0 right-0 text-center">
          <span className="text-kid-ink text-xl font-bold bg-kid-card border border-kid-line px-6 py-2 rounded-full" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            {participant.odName}
          </span>
        </div>
        {/* Status indicators */}
        <div className="absolute bottom-28 right-4 flex items-center gap-2">
          {!participant.audioOn && (
            <div className="p-2 bg-kid-info rounded-full" aria-label="Microphone off">
              <MicOff className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
          )}
          {!participant.videoOn && (
            <div className="p-2 bg-kid-info rounded-full" aria-label="Camera off">
              <VideoOff className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
          )}
        </div>
        {!participant.isLocal && <audio ref={audioRef} />}
      </div>
    );
  }

  // Default grid tile mode for desktop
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
          <div className="w-24 h-24 rounded-full bg-kid-go flex items-center justify-center text-white text-4xl font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            {initial}
          </div>
        </div>
      )}

      {/* Name and status labels */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
        <span className="text-kid-ink text-base font-bold bg-kid-card border border-kid-line px-4 py-1.5 rounded-full">
          {participant.odName}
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

export default function ChildCallPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-kid-cream flex items-center justify-center">
          <div className="text-center" role="status">
            <Loader2 className="h-16 w-16 animate-spin mx-auto mb-4 text-kid-go" aria-hidden="true" />
            <p className="text-xl font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>Loading…</p>
          </div>
        </div>
      }
    >
      <ChildCallContent />
    </Suspense>
  );
}
