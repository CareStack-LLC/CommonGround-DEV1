'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import DailyIframe, { DailyCall, DailyParticipant } from '@daily-co/daily-js';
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
  AlertCircle,
  ChevronLeft,
  Send,
} from 'lucide-react';
import { kidcomsAPI, KidComsSession, KidComsMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { TheaterMode } from '@/components/kidcoms/theater-mode';
import type { SelectedContent } from '@/components/kidcoms/content-library';
import { isLibraryTitleId } from '@/components/kidcoms/theater-protocol';
import { RemoteAudio } from '@/components/kidcoms/remote-audio';
import { ArcadeMode } from '@/components/kidcoms/arcade-mode';
import { DrawTogether } from '@/components/kidcoms/draw-together';
import { readDrawMessage } from '@/components/kidcoms/draw-protocol';
import { useGameInvites } from '@/components/kidcoms/games/use-game-invites';
import { useSupervisedVisit } from '@/hooks/use-supervised-visit';
import { SupervisionBanner } from '@/components/kidcoms/supervision-banner';
import { useCallMonitor } from '@/hooks/use-call-monitor';
import { GoodnightTimer, goodnightOpening, type GoodnightOpening } from '@/components/kidspace/goodnight-timer';
import type { GoodnightStatus } from '@/lib/call-windows';
import { CallSafetyBadge, CallSafetyNotices } from '@/components/kidcoms/call-safety-status';
import { AriaCallAlertBanner } from '@/components/aria/call-alert-banner';
import type { SupervisionInfo } from '@/lib/api';

interface VideoParticipant {
  odId: string;
  odName: string;
  isLocal: boolean;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  videoOn: boolean;
  audioOn: boolean;
}

export default function SessionPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const familyFileId = params.id as string;
  const sessionId = params.sessionId as string;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<KidComsSession | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [roomUrl, setRoomUrl] = useState<string | null>(null);

  // Daily.co call object
  const callRef = useRef<DailyCall | null>(null);
  // Mirror of callRef kept in state so render code never reads the ref.
  const [joinedCall, setJoinedCall] = useState<DailyCall | null>(null);
  const [isCallJoined, setIsCallJoined] = useState(false);
  // Supervised visits: present only when this parent's visits are supervised.
  const [supervision, setSupervision] = useState<SupervisionInfo | null>(null);
  const sv = useSupervisedVisit({
    supervision,
    call: isCallJoined ? joinedCall : null,
    joined: isCallJoined,
  });

  // Ordinary (not supervised) calls: when the family has call monitoring on,
  // this device relays its own microphone for checking and shows what the
  // server reports. A supervised visit uses its own relay above instead.
  const safety = useCallMonitor({
    kind: 'kidcoms',
    sessionId,
    auth: 'parent',
    call: isCallJoined ? joinedCall : null,
    joined: isCallJoined,
    enabled: !supervision,
  });
  const [isJoiningCall, setIsJoiningCall] = useState(false);

  // Video/audio state
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isAudioOn, setIsAudioOn] = useState(true);
  const [participants, setParticipants] = useState<Map<string, VideoParticipant>>(new Map());

  // Side panel
  const [activePanel, setActivePanel] = useState<'chat' | 'participants' | null>(null);
  const [messages, setMessages] = useState<KidComsMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);

  // Theater mode
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  // Arcade mode
  const [isArcadeMode, setIsArcadeMode] = useState(false);
  // Draw Together pad
  const [isDrawTogether, setIsDrawTogether] = useState(false);
  // The other person opened a game: open the games on that game here too.
  const gameInvite = useGameInvites(isCallJoined ? joinedCall : null, () => setIsArcadeMode(true));
  const [isWhiteboardMode, setIsWhiteboardMode] = useState(false);

  // Goodnight call: opens straight into a story or a calm game; the server
  // owns the timer and ends the call.
  const isGoodnight = !!session?.features_used?.includes('goodnight');
  const [goodnightOpen, setGoodnightOpen] = useState<GoodnightOpening | null>(null);
  const handleGoodnightContent = useCallback((st: GoodnightStatus) => {
    const opening = goodnightOpening(st);
    setGoodnightOpen(opening);
    if (opening.mode === 'arcade') setIsArcadeMode(true);
    else setIsTheaterMode(true);
  }, []);
  // "Read together" from the Family File library: `?book=<id>` opens that
  // storybook in Theater once the call is joined. Only a library id is taken;
  // the server's grant names the title and decides whether it opens.
  const bookParam = searchParams?.get('book') ?? null;
  const pickedBook = useMemo<SelectedContent | null>(
    () => (isLibraryTitleId(bookParam) ? { kind: 'book', id: bookParam, title: 'Read together' } : null),
    [bookParam],
  );
  const pickedOpenedRef = useRef(false);
  useEffect(() => {
    if (!isCallJoined || !pickedBook || pickedOpenedRef.current || goodnightOpen) return;
    pickedOpenedRef.current = true;
    setIsTheaterMode(true);
  }, [isCallJoined, pickedBook, goodnightOpen]);

  const handleGoodnightEnded = useCallback(() => {
    if (callRef.current) {
      void callRef.current.leave();
      callRef.current.destroy();
      callRef.current = null;
    }
    router.push(`/family-files/${familyFileId}/kidcoms`);
  }, [router, familyFileId]);

  // Poll for new messages and session updates every 3 seconds
  useEffect(() => {
    if (!session) return;

    const pollData = async () => {
      try {
        const messagesData = await kidcomsAPI.getMessages(sessionId);
        setMessages(messagesData.items);

        const sessionData = await kidcomsAPI.getSession(sessionId);
        setSession(sessionData);
      } catch (err) {
        console.error('Error polling data:', err);
      }
    };

    const interval = setInterval(pollData, 3000);
    return () => clearInterval(interval);
  }, [sessionId, session?.id]);

  // Listen for theater mode messages at session level (to auto-enter theater mode)
  useEffect(() => {
    const call = callRef.current;
    if (!call || !isCallJoined) return;

    const handleTheaterMessage = (event: { data: { type?: string; data?: { action?: string; senderId?: string } } }) => {
      const message = event.data;
      if (message.type !== 'theater_control') return;

      // If someone else starts theater mode and we're not in it, auto-enter
      if (message.data?.action === 'start' && message.data?.senderId !== user?.id && !isTheaterMode) {
        console.log('Theater: Auto-entering theater mode (other participant started)');
        setIsTheaterMode(true);
      }

      // If someone else stops theater mode
      if (message.data?.action === 'stop' && message.data?.senderId !== user?.id && isTheaterMode) {
        console.log('Theater: Other participant exited theater mode');
        // Optionally exit theater mode too, or just let them stay
      }
    };

    call.on('app-message', handleTheaterMessage);
    return () => {
      call.off('app-message', handleTheaterMessage);
    };
  }, [isCallJoined, isTheaterMode, user?.id]);

  // The other person opened Draw together: open it here too.
  useEffect(() => {
    if (!joinedCall || !isCallJoined) return;
    const onDrawMessage = (event: { data?: unknown } | undefined) => {
      const msg = readDrawMessage(event?.data);
      if (msg?.data.kind === 'open' && msg.data.senderId !== user?.id) setIsDrawTogether(true);
    };
    joinedCall.on('app-message', onDrawMessage as Parameters<typeof joinedCall.on>[1]);
    return () => {
      joinedCall.off('app-message', onDrawMessage as Parameters<typeof joinedCall.on>[1]);
    };
  }, [joinedCall, isCallJoined, user?.id]);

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
    if (!token || !roomUrl) return;

    try {
      setIsJoiningCall(true);
      console.log('Creating Daily.co call object...');

      // Create call object (no iframe - we control the UI)
      const call = DailyIframe.createCallObject({
        audioSource: true,
        videoSource: true,
      });

      callRef.current = call;

      // Event handlers
      call.on('joined-meeting', () => {
        console.log('Daily.co: joined-meeting');
        setJoinedCall(call);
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
        setJoinedCall(null);
      });

      call.on('error', (event) => {
        console.error('Daily.co error:', event);
        setError('The video call ran into a problem. Go back to KidSpace and start the call again.');
        setIsJoiningCall(false);
      });

      // Join the call
      console.log('Joining Daily.co room...', { roomUrl });
      await call.join({
        url: roomUrl,
        token: token,
      });

      console.log('Daily.co join completed');

    } catch (err) {
      console.error('Error initializing Daily.co call:', err);
      setError("We couldn't start the video. Check that your browser can use the camera and microphone, then try again.");
      setIsJoiningCall(false);
    }
  }

  // State is only set after the first await, inside promise callbacks, so this can run from an effect.
  function loadSession() {
    return (async () => {
      const sessionData = await kidcomsAPI.getSession(sessionId);
      setSession(sessionData);

      if (sessionData.status === 'active' || sessionData.status === 'waiting') {
        const joinData = await kidcomsAPI.joinSession(sessionId);
        setToken(joinData.token);
        setRoomUrl(joinData.room_url);
        setSupervision(joinData.supervision ?? null);
      }

      const messagesData = await kidcomsAPI.getMessages(sessionId);
      setMessages(messagesData.items);
    })()
      .catch((err: unknown) => {
        console.error('Error loading session:', err);
        setError("We couldn't load this call. Go back to KidSpace and try again.");
      })
      .finally(() => setIsLoading(false));
  }

  // Load session data
  useEffect(() => {
    void loadSession();
  }, [sessionId]);

  // Initialize Daily.co call when token and roomUrl are available
  useEffect(() => {
    if (token && roomUrl && !callRef.current && !isJoiningCall) {
      console.log('Initializing Daily.co call...');
      void initializeCall();
    }

    return () => {
      if (callRef.current) {
        callRef.current.destroy();
        callRef.current = null;
      }
    };
  }, [token, roomUrl]);

  async function handleEndCall() {
    try {
      if (callRef.current) {
        await callRef.current.leave();
        callRef.current.destroy();
        callRef.current = null;
      }

      await kidcomsAPI.endSession(sessionId);
      router.push(`/family-files/${familyFileId}/kidcoms`);
    } catch (err) {
      console.error('Error ending call:', err);
    }
  }

  useEffect(() => {
    if (sv.state === 'ended' && callRef.current) {
      void callRef.current.leave();
    }
  }, [sv.state]);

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

  async function handleSendMessage() {
    if (!newMessage.trim()) return;

    try {
      setIsSendingMessage(true);
      const message = await kidcomsAPI.sendMessage(sessionId, newMessage.trim());
      setMessages((prev) => [...prev, message]);
      setNewMessage('');
    } catch (err) {
      console.error('Error sending message:', err);
    } finally {
      setIsSendingMessage(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-900 surface-dark">
        <div className="text-center">
          <Loader2 className="h-12 w-12 animate-spin text-cg-sage mx-auto mb-4" aria-hidden="true" />
          <p className="text-white" role="status">Connecting to the call…</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-900 surface-dark">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-cg-error-light mx-auto mb-4" aria-hidden="true" />
          <p role="alert" className="text-white mb-4 px-4">{error || "This call has ended or can't be found."}</p>
          <Link
            href={`/family-files/${familyFileId}/kidcoms`}
            className="inline-flex min-h-11 items-center px-4 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage-dark"
          >
            Back to KidSpace
          </Link>
        </div>
      </div>
    );
  }

  const participantList = Array.from(participants.values());

  // Separate local and remote participants for mobile layout
  const localParticipant = participantList.find(p => p.isLocal);
  const remoteParticipants = participantList.filter(p => !p.isLocal);

  return (
    <div className="flex h-screen bg-gray-900 surface-dark">
      {/* Main Video Area */}
      <div className="flex-1 flex flex-col">
        {/* A Circle call with this parent's child needs attention (End call now). */}
        <AriaCallAlertBanner familyFileId={familyFileId} className="px-4 pt-4" />
        <SupervisionBanner
          isSupervised={sv.isSupervised}
          state={sv.state}
          consentText={sv.consentText}
          rules={sv.rules}
          warning={sv.warning}
          onDismissWarning={sv.dismissWarning}
          pauseReason={sv.pauseReason}
          onAcknowledge={sv.acknowledge}
        />
        {!sv.isSupervised && (
          <CallSafetyNotices
            state={safety.state}
            pauseKind={safety.pauseKind}
            notice={safety.notice}
            warning={safety.warning}
            onDismissWarning={safety.dismissWarning}
            message={safety.message}
            onAcknowledge={safety.acknowledge}
            isRelaying={safety.isRelaying}
          />
        )}
        {/* Minimal Header - hidden on mobile during call */}
        <header className="bg-gray-800/50 px-4 py-2 flex items-center justify-between md:flex hidden">
          <div className="flex items-center space-x-3">
            <Link
              href={`/family-files/${familyFileId}/kidcoms`}
              aria-label="Back to KidSpace"
              className="w-11 h-11 flex items-center justify-center text-gray-300 hover:text-white hover:bg-gray-700 rounded-lg"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
            <div>
              <h1 className="text-white font-medium text-sm">{session.title || 'Video call'}</h1>
              <p className="text-sm text-gray-300">
                {isCallJoined ? 'Connected' : isJoiningCall ? 'Connecting…' : session.status}
              </p>
              {isCallJoined && !sv.isSupervised && (
                <p className="text-sm">
                  <CallSafetyBadge state={safety.state} variant="adult" onDark />
                </p>
              )}
            </div>
          </div>
          <span className={`px-2 py-1 rounded text-sm ${isCallJoined ? 'bg-cg-sage/20 text-cg-sage-bright' : 'bg-cg-amber/20 text-cg-amber-bright'
            }`}>
            {participantList.length} in call
          </span>
        </header>

        {/* Video Area - Full screen on mobile, grid on desktop */}
        <div className="flex-1 relative overflow-hidden">
          {!isCallJoined ? (
            <div className="h-full bg-gray-800 flex items-center justify-center">
              <div className="text-center">
                <Loader2 className="h-12 w-12 animate-spin text-cg-sage mx-auto mb-4" aria-hidden="true" />
                <p className="text-gray-300" role="status">{isJoiningCall ? 'Joining the call…' : 'Connecting to the call…'}</p>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Layout (FaceTime style) - shown on small screens */}
              <div className="md:hidden h-full relative">
                {/* Remote participant takes full screen */}
                {remoteParticipants.length > 0 ? (
                  <VideoTile
                    participant={remoteParticipants[0]}
                    isFullScreen
                  />
                ) : (
                  <div className="h-full bg-gray-800 flex items-center justify-center">
                    <div className="text-center">
                      <Users className="h-16 w-16 text-gray-500 mx-auto mb-4" aria-hidden="true" />
                      <p className="text-gray-300">Waiting for others to join…</p>
                    </div>
                  </div>
                )}

                {/* Local participant as small PiP in top-right */}
                {localParticipant && (
                  <div className="absolute top-4 right-4 w-28 h-40 rounded-2xl overflow-hidden border-2 border-gray-700 z-10">
                    <VideoTile
                      participant={localParticipant}
                      isCompact
                    />
                  </div>
                )}

                {/* Mobile header overlay */}
                <div className="absolute top-4 left-4 z-10">
                  <Link
                    href={`/family-files/${familyFileId}/kidcoms`}
                    aria-label="Back to KidSpace"
                    className="w-11 h-11 flex items-center justify-center bg-black/60 text-white rounded-full"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* Desktop Layout (Grid) - shown on medium screens and up */}
              <div className="hidden md:grid h-full gap-2 p-2" style={{
                gridTemplateColumns: participantList.length === 1 ? '1fr' :
                  participantList.length === 2 ? '1fr 1fr' :
                    participantList.length <= 4 ? '1fr 1fr' :
                      '1fr 1fr 1fr',
                gridTemplateRows: participantList.length <= 2 ? '1fr' :
                  participantList.length <= 4 ? '1fr 1fr' :
                    '1fr 1fr'
              }}>
                {participantList.map((participant) => (
                  <VideoTile
                    key={participant.odId}
                    participant={participant}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Controls Bar - Responsive */}
        <div className="bg-gray-800 px-4 py-3 md:py-3 absolute md:relative bottom-0 left-0 right-0 safe-area-bottom">
          <div className="flex items-center justify-center space-x-4 md:space-x-3">
            {/* Audio Toggle */}
            <button
              type="button"
              aria-label={isAudioOn ? 'Mute microphone' : 'Unmute microphone'}
              aria-pressed={!isAudioOn}
              onClick={toggleAudio}
              disabled={!isCallJoined}
              className={`p-4 md:p-3 rounded-full transition-colors ${isAudioOn
                ? 'bg-gray-700 hover:bg-gray-600 text-white'
                : 'bg-cg-error hover:bg-cg-error-dark text-white'
                } ${!isCallJoined ? 'opacity-50 cursor-not-allowed' : ''}`}
              title={isAudioOn ? 'Mute' : 'Unmute'}
            >
              {isAudioOn ? <Mic className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" /> : <MicOff className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />}
            </button>

            {/* Video Toggle */}
            <button
              type="button"
              aria-label={isVideoOn ? 'Turn off camera' : 'Turn on camera'}
              aria-pressed={!isVideoOn}
              onClick={toggleVideo}
              disabled={!isCallJoined}
              className={`p-4 md:p-3 rounded-full transition-colors ${isVideoOn
                ? 'bg-gray-700 hover:bg-gray-600 text-white'
                : 'bg-cg-error hover:bg-cg-error-dark text-white'
                } ${!isCallJoined ? 'opacity-50 cursor-not-allowed' : ''}`}
              title={isVideoOn ? 'Turn off camera' : 'Turn on camera'}
            >
              {isVideoOn ? <Video className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" /> : <VideoOff className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />}
            </button>

            {/* End Call */}
            <button
              type="button"
              aria-label="End call"
              onClick={handleEndCall}
              className="p-4 md:p-3 rounded-full bg-cg-error hover:bg-cg-error-dark text-white"
              title="End call"
            >
              <PhoneOff className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />
            </button>

            {/* Divider - hidden on mobile */}
            <div className="hidden md:block w-px h-8 bg-gray-700" aria-hidden="true" />

            {/* Chat Toggle - hidden on mobile */}
            <button
              type="button"
              aria-label={activePanel === 'chat' ? 'Close chat' : 'Open chat'}
              aria-expanded={activePanel === 'chat'}
              onClick={() => setActivePanel(activePanel === 'chat' ? null : 'chat')}
              className={`hidden md:flex p-3 rounded-full transition-colors ${activePanel === 'chat'
                ? 'bg-cg-sage text-white'
                : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                }`}
              title="Chat"
            >
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* Participants Toggle - hidden on mobile */}
            <button
              type="button"
              aria-label={activePanel === 'participants' ? 'Hide people in this call' : 'Show people in this call'}
              aria-expanded={activePanel === 'participants'}
              onClick={() => setActivePanel(activePanel === 'participants' ? null : 'participants')}
              className={`hidden md:flex p-3 rounded-full transition-colors ${activePanel === 'participants'
                ? 'bg-cg-sage text-white'
                : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                }`}
              title="Participants"
            >
              <Users className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* Theater Mode - visible on all devices */}
            <button
              type="button"
              aria-label="Open theater"
              onClick={() => setIsTheaterMode(true)}
              disabled={!isCallJoined}
              className={`p-4 md:p-3 rounded-full transition-colors ${!isCallJoined
                ? 'bg-gray-700 text-gray-300 opacity-50 cursor-not-allowed'
                : 'bg-gray-700 hover:bg-cg-sage text-gray-300 hover:text-white'
                }`}
              title="Theater"
            >
              <Film className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label="Open arcade"
              onClick={() => setIsArcadeMode(true)}
              disabled={!isCallJoined}
              className={`p-4 md:p-3 rounded-full transition-colors ${!isCallJoined
                ? 'bg-gray-700 text-gray-300 opacity-50 cursor-not-allowed'
                : 'bg-gray-700 hover:bg-cg-sage text-gray-300 hover:text-white'
                }`}
              title="Arcade (Mini & Mega)"
            >
              <Gamepad2 className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Draw together"
              onClick={() => setIsDrawTogether(true)}
              disabled={!isCallJoined}
              className={`flex p-4 md:p-3 rounded-full transition-colors ${!isCallJoined
                  ? 'bg-gray-700 text-gray-300 opacity-50 cursor-not-allowed'
                  : 'bg-gray-700 hover:bg-cg-sage text-gray-300 hover:text-white'
                }`}
              title="Draw together"
            >
              <PenTool className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Side Panel */}
      {activePanel && (
        <div className="w-80 bg-gray-800 border-l border-gray-700 flex flex-col">
          <div className="p-4 border-b border-gray-700">
            <h2 className="text-white font-semibold">{activePanel === 'chat' ? 'Chat' : 'People in this call'}</h2>
          </div>

          <div className="flex-1 overflow-y-auto">
            {activePanel === 'chat' && (
              <div className="flex flex-col h-full">
                <div className="flex-1 p-4 space-y-3 overflow-y-auto">
                  {messages.length === 0 ? (
                    <p className="text-gray-300 text-center text-sm">No messages yet. Messages sent during this call show up here.</p>
                  ) : (
                    messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`p-3 rounded-lg ${msg.aria_flagged ? 'bg-gray-700 border border-cg-amber-bright' : 'bg-gray-700'
                          }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-medium text-cg-sage-bright">{msg.sender_name}</span>
                          <span className="text-sm text-gray-300">
                            {new Date(msg.sent_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-white text-sm">{msg.content}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="p-4 border-t border-gray-700">
                  <label htmlFor="kidspace-session-message" className="block text-sm text-gray-300 mb-2">
                    Message
                  </label>
                  <div className="flex space-x-2">
                    <input
                      id="kidspace-session-message"
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                      placeholder="Type a message…"
                      className="flex-1 min-h-11 bg-gray-700 text-white rounded-lg px-4 py-2 text-sm placeholder:text-gray-300 focus:outline-none focus:ring-2 focus:ring-cg-sage"
                    />
                    <button
                      type="button"
                      aria-label="Send message"
                      onClick={handleSendMessage}
                      disabled={isSendingMessage || !newMessage.trim()}
                      className="w-11 h-11 flex items-center justify-center bg-cg-sage hover:bg-cg-sage-dark text-white rounded-lg disabled:opacity-50"
                    >
                      <Send className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activePanel === 'participants' && (
              <div className="p-4 space-y-3">
                {session.participants.map((participant, index) => (
                  <div
                    key={participant.id || index}
                    className="flex items-center space-x-3 p-3 bg-gray-700 rounded-lg"
                  >
                    <div aria-hidden="true" className="w-10 h-10 rounded-full bg-cg-sage flex items-center justify-center text-white font-semibold">
                      {participant.name[0]}
                    </div>
                    <div className="flex-1">
                      <p className="text-white font-medium">{participant.name}</p>
                      <p className="text-sm text-gray-300 capitalize">
                        {participant.participant_type.replace('_', ' ')}
                      </p>
                    </div>
                    {participant.joined_at && (
                      <span className="flex items-center gap-1.5 text-sm text-gray-300">
                        <span className="w-2 h-2 bg-cg-sage-bright rounded-full" aria-hidden="true" />
                        Joined
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {isGoodnight && (
        <GoodnightTimer
          sessionId={sessionId}
          role="parent"
          onContent={handleGoodnightContent}
          onEnded={handleGoodnightEnded}
        />
      )}

      {/* Theater Mode Overlay */}
      <RemoteAudio participants={participants.values()} />
      <TheaterMode
        key={
          goodnightOpen?.mode === 'theater'
            ? 'goodnight-theater'
            : pickedBook
              ? `picked-book-${pickedBook.id}`
              : 'theater'
        }
        openOnStart={goodnightOpen?.mode === 'theater' ? goodnightOpen.open : pickedBook}
        isActive={isTheaterMode}
        userId={user?.id || ''}
        userName={user?.first_name || 'Guest'}
        callRef={callRef}
        participants={participants}
        isVideoOn={isVideoOn}
        isAudioOn={isAudioOn}
        onToggleVideo={toggleVideo}
        onToggleAudio={toggleAudio}
        onExit={() => setIsTheaterMode(false)}
        sessionId={sessionId}
      />

      <ArcadeMode
        key={goodnightOpen?.mode === 'arcade' ? 'goodnight-arcade' : 'arcade'}
        initialGame={goodnightOpen?.mode === 'arcade' ? goodnightOpen.game : null}
        isActive={isArcadeMode}
        call={isCallJoined ? joinedCall : null}
        participants={participants}
        invite={gameInvite}
        onExit={() => setIsArcadeMode(false)}
      />

      <DrawTogether
        isActive={isDrawTogether}
        userId={user?.id || ''}
        call={isCallJoined ? joinedCall : null}
        callRef={callRef}
        participants={participants}
        onExit={() => setIsDrawTogether(false)}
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

  // Audio is played once per page by <RemoteAudio>, not per tile.

  // Compact mode for PiP (picture-in-picture)
  if (isCompact) {
    return (
      <div className="relative h-full w-full bg-gray-800">
        {participant.videoOn && participant.videoTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={participant.isLocal}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gray-700">
            <div aria-hidden="true" className="w-12 h-12 rounded-full bg-cg-sage flex items-center justify-center text-white text-lg font-semibold">
              {participant.odName[0]?.toUpperCase() || '?'}
            </div>
          </div>
        )}
        {/* Small mute indicator */}
        {!participant.audioOn && (
          <div className="absolute bottom-1 right-1 p-1 bg-cg-error rounded-full">
            <MicOff className="h-3 w-3 text-white" aria-hidden="true" />
            <span className="sr-only">Microphone off</span>
          </div>
        )}
      </div>
    );
  }

  // Full screen mode for remote participant on mobile
  if (isFullScreen) {
    return (
      <div className="relative h-full w-full bg-gray-900 surface-dark">
        {participant.videoOn && participant.videoTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={participant.isLocal}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gray-800">
            <div aria-hidden="true" className="w-32 h-32 rounded-full bg-cg-sage flex items-center justify-center text-white text-5xl font-semibold">
              {participant.odName[0]?.toUpperCase() || '?'}
            </div>
          </div>
        )}
        {/* Name overlay at bottom */}
        <div className="absolute bottom-20 left-0 right-0 text-center">
          <span className="text-white text-lg font-medium bg-black/60 px-4 py-2 rounded-full">
            {participant.odName}
          </span>
        </div>
        {/* Status indicators */}
        <div className="absolute bottom-20 right-4 flex items-center space-x-2">
          {!participant.audioOn && (
            <div className="p-2 bg-cg-error rounded-full">
              <MicOff className="h-4 w-4 text-white" aria-hidden="true" />
              <span className="sr-only">Microphone off</span>
            </div>
          )}
          {!participant.videoOn && (
            <div className="p-2 bg-cg-error rounded-full">
              <VideoOff className="h-4 w-4 text-white" aria-hidden="true" />
              <span className="sr-only">Camera off</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Default grid tile mode for desktop
  return (
    <div className="relative bg-gray-800 rounded-xl overflow-hidden h-full">
      {participant.videoOn && participant.videoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gray-700">
          <div aria-hidden="true" className="w-24 h-24 rounded-full bg-cg-sage flex items-center justify-center text-white text-3xl font-semibold">
            {participant.odName[0]?.toUpperCase() || '?'}
          </div>
        </div>
      )}

      {/* Name and status overlay */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-3">
        <div className="flex items-center justify-between">
          <span className="text-white text-sm font-medium">
            {participant.odName}
            {participant.isLocal && ' (You)'}
          </span>
          <div className="flex items-center space-x-2">
            {!participant.audioOn && (
              <>
                <MicOff className="h-4 w-4 text-cg-error-light" aria-hidden="true" />
                <span className="sr-only">Microphone off</span>
              </>
            )}
            {!participant.videoOn && (
              <>
                <VideoOff className="h-4 w-4 text-cg-error-light" aria-hidden="true" />
                <span className="sr-only">Camera off</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
