'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { getAccessToken } from '@/lib/api';
import { DailyCall } from '@daily-co/daily-js';
import {
  X,
  Library,
  Mic,
  MicOff,
  Moon,
  Video,
  VideoOff,
} from 'lucide-react';
import { TheaterVideoPlayer } from './theater-video-player';
import { TheaterPdfViewer } from './theater-pdf-viewer';
import { ContentLibrary, type SelectedContent } from './content-library';
import {
  currentCallSessionId,
  readTheaterMessage,
  theaterMessage,
  type PlaybackKind,
} from './theater-playback';
import { usePlaybackGrant } from '@/hooks/use-screen-time';

/**
 * Watch Together.
 *
 * Peers only ever exchange a library title id (plus play/pause/seek). Each
 * device asks the server to start that title with its own sign-in, so the
 * child's age band, the titles the parents hid and today's screen time apply
 * on the child's device whatever the other side sends. There is no code path
 * here that plays an address received from a peer.
 */
interface TheaterContent {
  kind: PlaybackKind;
  id: string;
  /** Shown until the server names the title; never taken from a peer. */
  title: string;
}

interface TheaterState {
  isPlaying: boolean;
  currentTime: number;
  currentPage?: number;
  duration?: number;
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

interface TheaterModeProps {
  isActive: boolean;
  userId: string;
  userName: string;
  callRef: React.RefObject<DailyCall | null>;
  participants: Map<string, VideoParticipant>;
  isVideoOn: boolean;
  isAudioOn: boolean;
  onToggleVideo: () => void;
  onToggleAudio: () => void;
  onExit: () => void;
  /** KidComs session ID — used for server-side audit log of theater events. */
  sessionId?: string;
  /** Bearer token for authenticated audit calls. Falls back to localStorage. */
  authToken?: string;
  /**
   * Open straight into this library title (Goodnight calls), or the library
   * itself. Read when the component mounts: change the `key` to apply anew.
   * The title still goes through this device's own playback grant.
   */
  openOnStart?: SelectedContent | 'library' | null;
}

export function TheaterMode({
  isActive,
  userId,
  userName,
  callRef,
  participants,
  isVideoOn,
  isAudioOn,
  onToggleVideo,
  onToggleAudio,
  onExit,
  sessionId,
  authToken,
  openOnStart = null,
}: TheaterModeProps) {
  const [showLibrary, setShowLibrary] = useState(openOnStart === 'library');
  const [content, setContent] = useState<TheaterContent | null>(() =>
    openOnStart && openOnStart !== 'library'
      ? { kind: openOnStart.kind, id: openOnStart.id, title: openOnStart.title }
      : null,
  );
  const [theaterState, setTheaterState] = useState<TheaterState>({
    isPlaying: false,
    currentTime: 0,
  });
  const [presenterDisconnected, setPresenterDisconnected] = useState(false);
  // The presenter is whoever started the current content. Only the presenter
  // broadcasts the periodic clock, so the two players never drift-fight by
  // echoing each other's timestamps.
  const [isPresenter, setIsPresenter] = useState(false);

  // The call this theater runs in (so a contact or parent gets the child's
  // limits). Call pages that don't pass it keep it in their call session.
  const callSessionId = currentCallSessionId(sessionId);

  // Ask the server for this title with OUR sign-in. Nothing plays until it
  // answers, and the player is taken away when it later refuses a renewal.
  const playback = usePlaybackGrant(content?.kind ?? null, content?.id ?? null, {
    active: isActive && !!content && (content.kind === 'book' || theaterState.isPlaying),
    autoStart: isActive && !!content,
    sessionId: callSessionId,
  });
  const playbackRef = useRef(playback);
  useEffect(() => {
    playbackRef.current = playback;
  }, [playback]);

  const presenterIdRef = useRef<string | null>(null);
  // Live mirrors so the periodic-sync interval and sync replies can read the
  // latest state without being torn down on every timeupdate.
  const theaterStateRef = useRef(theaterState);
  useEffect(() => {
    theaterStateRef.current = theaterState;
  }, [theaterState]);
  const contentRef = useRef(content);
  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  // When the server says no (time's up, or not for this viewer) the player is
  // not on the page at all, and this device stops driving the shared clock.
  const blocked = playback.status === 'time_up' || playback.status === 'unavailable';

  // Server-side audit trail (Wave 2 B5). Non-blocking — localStorage and
  // peer-to-peer sync remain the source of truth for live playback; the
  // server log is evidence and safety review.
  const reportTheaterEvent = useCallback(
    (action: string, extra: Record<string, unknown> = {}) => {
      if (!sessionId) return;
      const token =
        authToken ||
        (typeof window !== 'undefined'
          ? getAccessToken() || localStorage.getItem('authToken')
          : null);
      if (!token) return;
      const payload = {
        session_id: sessionId,
        action,
        content_type: content ? (content.kind === 'movie' ? 'video' : 'pdf') : undefined,
        // A library reference, never an address.
        content_url: content ? `library:${content.kind}:${content.id}` : undefined,
        content_title: content?.title,
        current_time: theaterState.currentTime,
        current_page: theaterState.currentPage,
        is_playing: theaterState.isPlaying,
        ...extra,
      };
      // Fire-and-forget. Don't block UI on audit.
      fetch(`${process.env.NEXT_PUBLIC_API_URL || ''}/api/v1/kidcoms/theater/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      }).catch((err) => {
        console.warn('theater audit: POST failed', err);
      });
    },
    [sessionId, authToken, content, theaterState.currentTime, theaterState.currentPage, theaterState.isPlaying],
  );

  // Handle incoming theater messages from other participant
  useEffect(() => {
    const call = callRef.current;
    if (!call) return;

    const handleAppMessage = (event: { data: unknown; fromId: string }) => {
      // Only well-formed library messages get through. A message carrying an
      // address (older clients, or anyone trying) is dropped here.
      const data = readTheaterMessage(event.data);
      if (!data) return;
      if (data.senderId === userId) return;

      const { action, contentKind, contentId, currentTime, currentPage, isPlaying } = data;

      switch (action) {
        case 'start': {
          if (!contentKind || !contentId) return;
          const same =
            contentRef.current?.kind === contentKind && contentRef.current?.id === contentId;
          if (!same) {
            // Just the id: our own sign-in decides whether it plays here.
            setContent({ kind: contentKind, id: contentId, title: 'Watch Together' });
          }
          setTheaterState({
            isPlaying: isPlaying ?? false,
            currentTime: currentTime ?? 0,
            currentPage: currentPage,
          });
          // Remember the presenter so we can detect when they drop (B6).
          presenterIdRef.current = data.senderId;
          setIsPresenter(false); // content came from the peer — we follow
          setPresenterDisconnected(false);
          break;
        }

        case 'stop':
          setContent(null);
          setIsPresenter(false);
          setTheaterState({ isPlaying: false, currentTime: 0 });
          break;

        case 'play':
          setTheaterState((prev) => ({
            ...prev,
            isPlaying: true,
            currentTime: currentTime ?? prev.currentTime,
          }));
          break;

        case 'pause':
          setTheaterState((prev) => ({
            ...prev,
            isPlaying: false,
            currentTime: currentTime ?? prev.currentTime,
          }));
          break;

        case 'seek':
          if (currentTime !== undefined) {
            setTheaterState((prev) => ({
              ...prev,
              currentTime: currentTime,
              isPlaying: isPlaying ?? prev.isPlaying,
            }));
          }
          break;

        case 'page':
          setTheaterState((prev) => ({
            ...prev,
            currentPage: currentPage,
          }));
          break;

        case 'sync_request': {
          // Only the presenter answers, with the latest snapshot from refs.
          const c = contentRef.current;
          const st = theaterStateRef.current;
          if (c && callRef.current) {
            callRef.current.sendAppMessage(
              theaterMessage('start', userId, {
                contentKind: c.kind,
                contentId: c.id,
                currentTime: st.currentTime,
                currentPage: st.currentPage,
                isPlaying: st.isPlaying,
                senderName: userName,
              }),
              '*',
            );
          }
          break;
        }
      }
    };

    // B6: disconnect recovery. If the remote presenter leaves the call while
    // theater is active, auto-pause and surface a banner so the local user
    // isn't left staring at a frozen frame.
    const handleParticipantLeft = (evt: { participant?: { user_id?: string; session_id?: string } }) => {
      const leftId =
        evt?.participant?.user_id || evt?.participant?.session_id;
      if (!leftId) return;
      if (presenterIdRef.current && leftId === presenterIdRef.current) {
        setTheaterState((prev) => ({ ...prev, isPlaying: false }));
        setPresenterDisconnected(true);
        reportTheaterEvent('presenter_left', { presenter_id: leftId });
      } else {
        reportTheaterEvent('participant_left', { participant_id: leftId });
      }
    };

    call.on('app-message', handleAppMessage as Parameters<typeof call.on>[1]);
    call.on('participant-left', handleParticipantLeft as Parameters<typeof call.on>[1]);

    return () => {
      call.off('app-message', handleAppMessage as Parameters<typeof call.on>[1]);
      call.off('participant-left', handleParticipantLeft as Parameters<typeof call.on>[1]);
    };
  }, [callRef, userId, userName, content, reportTheaterEvent]);

  // Request current state on entry, retrying until content arrives. This fixes
  // the "joined late / first request dropped" case where a follower would never
  // catch up with a single 500ms one-shot request.
  useEffect(() => {
    if (!isActive || content) return;
    const send = () =>
      callRef.current?.sendAppMessage(
        theaterMessage('sync_request', userId, { senderName: userName }),
        '*',
      );
    const first = setTimeout(send, 400);
    let tries = 0;
    const id = setInterval(() => {
      tries += 1;
      if (contentRef.current || tries > 5) {
        clearInterval(id);
        return;
      }
      send();
    }, 1200);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [isActive, content, userId, userName, callRef]);

  /** Send a control message about the current title (id only). */
  const broadcast = useCallback(
    (
      action: 'start' | 'play' | 'pause' | 'seek' | 'page',
      c: TheaterContent,
      options: { currentTime?: number; currentPage?: number; isPlaying?: boolean },
    ) => {
      callRef.current?.sendAppMessage(
        theaterMessage(action, userId, {
          contentKind: c.kind,
          contentId: c.id,
          senderName: userName,
          ...options,
        }),
        '*',
      );
    },
    [callRef, userId, userName],
  );

  // Periodic clock sync — ONLY the presenter broadcasts, so the two players
  // can't drift-fight by echoing each other's times. Reads from refs with a
  // stable interval (not recreated on every timeupdate, which is the bug that
  // previously kept the 2s interval from ever firing).
  useEffect(() => {
    if (!isPresenter || !content || !theaterState.isPlaying || blocked) return;
    const id = setInterval(() => {
      const c = contentRef.current;
      const st = theaterStateRef.current;
      if (!c) return;
      broadcast('seek', c, {
        currentTime: st.currentTime,
        currentPage: st.currentPage,
        isPlaying: st.isPlaying,
      });
    }, 2000);
    return () => clearInterval(id);
  }, [isPresenter, content, theaterState.isPlaying, blocked, broadcast]);

  const handleContentSelect = (selected: SelectedContent) => {
    const next: TheaterContent = { kind: selected.kind, id: selected.id, title: selected.title };
    setContent(next);
    setShowLibrary(false);
    setTheaterState({ isPlaying: false, currentTime: 0, currentPage: 1 });
    presenterIdRef.current = userId; // we are now the presenter
    setIsPresenter(true);
    setPresenterDisconnected(false);

    broadcast('start', next, { currentTime: 0, currentPage: 1, isPlaying: false });
    reportTheaterEvent('content_selected', {
      content_type: next.kind === 'movie' ? 'video' : 'pdf',
      content_url: `library:${next.kind}:${next.id}`,
      content_title: next.title,
    });
  };

  const handlePlay = async () => {
    // After a pause the grant may have run out: the server checks again
    // (today's time included) before anything plays.
    if (!(await playbackRef.current.resume())) return;
    setTheaterState((prev) => ({ ...prev, isPlaying: true }));
    if (content) {
      broadcast('play', content, { currentTime: theaterState.currentTime, isPlaying: true });
    }
    reportTheaterEvent('play');
  };

  const handlePause = () => {
    setTheaterState((prev) => ({ ...prev, isPlaying: false }));
    if (content) {
      broadcast('pause', content, { currentTime: theaterState.currentTime, isPlaying: false });
    }
    reportTheaterEvent('pause');
  };

  const handleSeek = (time: number) => {
    setTheaterState((prev) => ({ ...prev, currentTime: time }));
    if (content) {
      broadcast('seek', content, { currentTime: time, isPlaying: theaterState.isPlaying });
    }
  };

  const handlePageChange = (page: number) => {
    setTheaterState((prev) => ({ ...prev, currentPage: page }));
    if (content) broadcast('page', content, { currentPage: page });
  };

  const handleTimeUpdate = (time: number, duration: number) => {
    setTheaterState((prev) => ({ ...prev, currentTime: time, duration }));
  };

  const handleExit = () => {
    callRef.current?.sendAppMessage(theaterMessage('stop', userId, { senderName: userName }), '*');
    reportTheaterEvent('stop');
    presenterIdRef.current = null;
    setIsPresenter(false);
    setPresenterDisconnected(false);
    setContent(null);
    setTheaterState({ isPlaying: false, currentTime: 0 });
    onExit();
  };

  if (!isActive) return null;

  const participantList = Array.from(participants.values());
  const localParticipant = participantList.find((p) => p.isLocal);
  const remoteParticipants = participantList.filter((p) => !p.isLocal);

  // The server names the title; a peer never does.
  const shownTitle = playback.title || content?.title || '';
  // What the server granted for THIS device. Null until it does.
  const source = playback.source;
  const videoSrc =
    source?.provider === 'mux' && source.mux_playback_id
      ? `mux:${source.mux_playback_id}`
      : playback.url;

  return (
    <div className="fixed inset-0 z-40 bg-cg-ink flex flex-col surface-dark">
      {presenterDisconnected && (
        <div
          className="text-white text-sm font-medium px-4 py-2 text-center"
          style={{ fontFamily: 'var(--font-kid-body)', background: 'var(--portal-accent, #A04A0A)' }}
          role="status"
        >
          The presenter disconnected — playback paused. Pick a new video from the Library or exit theater mode.
        </div>
      )}
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-cg-ink border-b border-cg-sage/10">
        <div className="flex items-center space-x-3">
          <span
            className="text-cg-sage text-sm font-semibold px-3 py-1 bg-cg-sage/10 rounded-lg border border-cg-sage/20"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            Theater Mode
          </span>
          {content && (
            <span className="text-white/80 font-medium hidden sm:inline text-sm" style={{ fontFamily: 'var(--font-kid-body)' }}>
              {shownTitle}
            </span>
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setShowLibrary(true)}
            className="flex items-center space-x-2 px-3 py-1.5 text-white rounded-lg transition-colors text-sm font-medium hover:opacity-90"
            style={{ fontFamily: 'var(--font-kid-body)', background: 'var(--portal-primary, #1C735B)' }}
          >
            <Library className="h-4 w-4" />
            <span className="hidden sm:inline">Library</span>
          </button>
          <button
            onClick={handleExit}
            className="flex items-center space-x-2 px-3 py-1.5 bg-destructive hover:bg-destructive/90 text-white rounded-lg transition-colors text-sm font-medium"
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 relative overflow-hidden">
        {/* Mobile: Only show remote participant PiP */}
        <div className="md:hidden absolute top-2 right-2 z-10">
          {remoteParticipants.slice(0, 1).map((participant) => (
            <div
              key={participant.odId}
              className="w-24 h-32 rounded-xl overflow-hidden border-2 border-cg-sage/50 bg-foreground surface-dark"
            >
              <PiPVideoTile participant={participant} />
            </div>
          ))}
        </div>

        {/* Desktop: Show both PiP windows */}
        <div className="hidden md:flex absolute top-4 right-4 z-10 flex-col space-y-2">
          {remoteParticipants.slice(0, 1).map((participant) => (
            <div
              key={participant.odId}
              className="w-40 h-28 rounded-xl overflow-hidden border-2 border-cg-sage/50 bg-foreground surface-dark"
            >
              <PiPVideoTile participant={participant} />
            </div>
          ))}

          {localParticipant && (
            <div className="w-40 h-28 rounded-xl overflow-hidden border-2 border-cg-slate/50 bg-foreground surface-dark">
              <PiPVideoTile participant={localParticipant} />
            </div>
          )}
        </div>

        {/* Content Player */}
        <div className="h-full flex flex-col p-2 md:p-4 md:pr-48">
          {!content ? (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="text-center px-4">
                <div className="mb-6">
                  <Library className="h-16 w-16 md:h-20 md:w-20 text-cg-sage mx-auto" aria-hidden="true" />
                </div>
                <h2
                  className="text-lg md:text-xl text-white mb-2 font-bold"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  Choose something to watch together
                </h2>
                <p className="text-cg-mist/60 mb-6 text-sm md:text-base" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  Select a video or storybook from the library
                </p>
                <button
                  onClick={() => setShowLibrary(true)}
                  className="px-6 py-3 text-white rounded-xl font-semibold transition-opacity hover:opacity-90"
                  style={{ fontFamily: 'var(--font-kid-body)', background: 'var(--portal-primary, #1C735B)' }}
                >
                  Open Library
                </button>
              </div>
            </div>
          ) : playback.status === 'time_up' ? (
            // Calm, and the call carries on: only watching and reading stop.
            <TheaterNotice
              icon={<Moon className="h-12 w-12 text-cg-sage mx-auto" aria-hidden="true" />}
              title="Time's up for today"
              body="Today's watching and reading time is used up. You can keep talking."
            />
          ) : playback.status === 'unavailable' ? (
            <TheaterNotice
              icon={<Library className="h-12 w-12 text-cg-sage mx-auto" aria-hidden="true" />}
              title="This one can't be played here"
              body="Pick something else from the library to watch together."
            />
          ) : playback.status === 'error' ? (
            <TheaterNotice
              icon={<Library className="h-12 w-12 text-cg-sage mx-auto" aria-hidden="true" />}
              title="We couldn't open this right now"
              body="Try again in a little while, or pick something else."
            />
          ) : !source ? (
            <TheaterNotice
              icon={<Library className="h-12 w-12 text-cg-sage mx-auto" aria-hidden="true" />}
              title="Getting it ready…"
              body=""
            />
          ) : content.kind === 'movie' && videoSrc ? (
            <div className="flex-1 min-h-0">
              <TheaterVideoPlayer
                src={videoSrc}
                muxToken={source.mux_token}
                title={shownTitle}
                isController={true}
                currentTime={theaterState.currentTime}
                isPlaying={theaterState.isPlaying}
                onPlay={handlePlay}
                onPause={handlePause}
                onSeek={handleSeek}
                onTimeUpdate={handleTimeUpdate}
              />
            </div>
          ) : content.kind === 'book' && playback.url ? (
            <div className="flex-1 min-h-0">
              <TheaterPdfViewer
                src={playback.url}
                title={shownTitle}
                currentPage={theaterState.currentPage}
                onPageChange={handlePageChange}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="px-4 py-3 bg-cg-ink safe-area-bottom border-t border-cg-sage/10 surface-dark">
        <div className="flex items-center justify-center space-x-3">
          <button aria-label="Toggle microphone"
            onClick={onToggleAudio}
            className={`p-3 rounded-full transition-colors duration-200 ${
              isAudioOn
                ? 'bg-foreground hover:bg-foreground/80 text-white'
                : 'bg-destructive hover:bg-destructive/90 text-white'
            }`}
          >
            {isAudioOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>
          <button aria-label="Toggle camera"
            onClick={onToggleVideo}
            className={`p-3 rounded-full transition-colors duration-200 ${
              isVideoOn
                ? 'bg-foreground hover:bg-foreground/80 text-white'
                : 'bg-destructive hover:bg-destructive/90 text-white'
            }`}
          >
            {isVideoOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Content Library Modal */}
      <ContentLibrary
        isOpen={showLibrary}
        onClose={() => setShowLibrary(false)}
        onSelect={handleContentSelect}
        sessionId={callSessionId}
      />
    </div>
  );
}

// Plain message in place of the player (waiting, time's up, not available).
function TheaterNotice({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center" role="status" aria-live="polite">
      <div className="text-center px-4 max-w-md">
        <div className="mb-4">{icon}</div>
        <h2 className="text-lg md:text-xl text-white mb-2 font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>
          {title}
        </h2>
        {body && (
          <p className="text-white/80 text-sm md:text-base" style={{ fontFamily: 'var(--font-kid-body)' }}>
            {body}
          </p>
        )}
      </div>
    </div>
  );
}

// Small PiP video tile component
function PiPVideoTile({ participant }: { participant: VideoParticipant }) {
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

  return (
    <div className="relative h-full w-full">
      {participant.videoOn && participant.videoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center" style={{ background: 'var(--portal-primary, #1C735B)' }}>
          <div
            className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center text-white text-lg font-bold"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            {participant.odName[0]?.toUpperCase() || '?'}
          </div>
        </div>
      )}

      {!participant.isLocal && <audio ref={audioRef} />}

      {/* Name label */}
      <div className="absolute bottom-0 left-0 right-0 bg-cg-ink/80 px-2 py-1">
        <span className="text-white text-xs truncate block" style={{ fontFamily: 'var(--font-kid-body)' }}>
          {participant.odName}
          {participant.isLocal && <span className="text-cg-amber"> (You)</span>}
        </span>
      </div>

      {/* Mute indicator */}
      {!participant.audioOn && (
        <div className="absolute top-1 right-1 p-1 bg-destructive rounded-full">
          <MicOff className="h-2.5 w-2.5 text-white" />
        </div>
      )}
    </div>
  );
}
