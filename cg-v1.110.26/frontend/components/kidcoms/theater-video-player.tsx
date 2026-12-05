'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import MuxPlayer from '@mux/mux-player-react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  SkipBack,
  SkipForward,
  Users,
  Loader2,
} from 'lucide-react';
import { expectedPosition, shouldCorrectDrift } from './theater-sync';

/**
 * Theater video sources come in two shapes:
 *   - a plain URL (direct-served file)                       → native <video>
 *   - "mux:<playbackId>"  (streamed from Mux)                → headless <MuxPlayer>
 *
 * Both expose the HTMLMediaElement API, so the same sync logic drives either.
 * The element is tracked in state (not only a ref) so the sync effects run
 * again when MuxPlayer mounts after the first render: a late joiner used to
 * sit at 0:00 because the first sync ran before the player existed.
 */
function parseMuxSource(src: string): string | null {
  return src.startsWith('mux:') ? src.slice(4) : null;
}

export interface SharedPlayback {
  /** Position in seconds when the shared state was last set. */
  currentTime: number;
  isPlaying: boolean;
  /** Local clock (ms) when that state arrived, to account for elapsed time. */
  at: number;
  /** Bumps on every applied update so a repeat seek to the same time applies. */
  version: number;
  /** True when this device follows someone else's clock. */
  following: boolean;
  /** The last update was a person's play/pause/seek (applies everywhere). */
  command?: boolean;
}

interface TheaterVideoPlayerProps {
  /** A stream the server granted: "mux:<playbackId>" or the API stream address. */
  src: string;
  /** Signed Mux playback token from the grant, when Mux signing is on. */
  muxToken?: string | null;
  title?: string;
  shared: SharedPlayback;
  /** Resolves false when playing isn't allowed (e.g. screen time used up). */
  onPlay?: () => Promise<boolean> | boolean | void;
  onPause?: (time: number) => void;
  onSeek?: (time: number) => void;
  onTimeUpdate?: (time: number, duration: number) => void;
  onEnded?: (duration: number) => void;
}

const formatTime = (time: number): string => {
  if (!Number.isFinite(time) || time < 0) return '0:00';
  const minutes = Math.floor(time / 60);
  const seconds = Math.floor(time % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

export function TheaterVideoPlayer({
  src,
  muxToken,
  title,
  shared,
  onPlay,
  onPause,
  onSeek,
  onTimeUpdate,
  onEnded,
}: TheaterVideoPlayerProps) {
  const [media, setMedia] = useState<HTMLVideoElement | null>(null);
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const attachMedia = useCallback((el: HTMLVideoElement | null) => {
    mediaRef.current = el;
    setMedia(el);
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const muxPlaybackId = parseMuxSource(src);
  // MuxPlayer is a browser custom element — only mount it client-side.
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client-only mount flag
  useEffect(() => setMounted(true), []);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [drift, setDrift] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCorrectionRef = useRef(0);
  const appliedCommandRef = useRef(-1);

  // Latest callbacks/state without re-subscribing listeners on every render.
  const sharedRef = useRef(shared);
  const callbacksRef = useRef({ onTimeUpdate, onEnded });
  useEffect(() => {
    sharedRef.current = shared;
    callbacksRef.current = { onTimeUpdate, onEnded };
  });

  /** Start playback; if the browser blocks it (no tap yet), ask for one tap. */
  const tryPlay = useCallback((video: HTMLVideoElement) => {
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.then(() => setNeedsTap(false)).catch((err: unknown) => {
        if ((err as { name?: string })?.name === 'NotAllowedError') setNeedsTap(true);
      });
    }
  }, []);

  /** Bring this player in line with the shared state. */
  const applyShared = useCallback(() => {
    const video = mediaRef.current;
    if (!video) return;
    const s = sharedRef.current;
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    const target = expectedPosition(s.currentTime, s.isPlaying, s.at, Date.now(), dur);

    if (video.readyState >= 1) {
      const now = Date.now();
      const command = !!s.command && appliedCommandRef.current !== s.version;
      if (
        shouldCorrectDrift(video.currentTime, target, {
          following: s.following,
          buffering: video.readyState < 3 || video.seeking,
          sinceLastCorrectionMs: now - lastCorrectionRef.current,
          paused: !s.isPlaying,
          command,
        })
      ) {
        video.currentTime = target;
        lastCorrectionRef.current = now;
      }
      if (command) appliedCommandRef.current = s.version;
      setDrift(Math.abs(video.currentTime - target));
    }

    const atEnd = dur > 0 && target >= dur - 0.25;
    if (s.isPlaying && video.paused && !atEnd) tryPlay(video);
    else if (!s.isPlaying && !video.paused) video.pause();
  }, [tryPlay]);

  // Apply whenever the shared state changes, and once the element exists.
  useEffect(() => {
    applyShared();
  }, [media, shared.version, shared.isPlaying, shared.currentTime, applyShared]);

  // Media element events. Depends only on the element, so it subscribes once.
  useEffect(() => {
    const video = media;
    if (!video) return;

    const handleLoaded = () => {
      setDuration(video.duration);
      // The first shared state may have arrived before the stream loaded.
      applyShared();
    };
    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      callbacksRef.current.onTimeUpdate?.(video.currentTime, video.duration);
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      callbacksRef.current.onEnded?.(video.duration);
    };
    const handleWaiting = () => setBuffering(true);
    const handleReady = () => setBuffering(false);

    video.addEventListener('loadedmetadata', handleLoaded);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handleReady);
    video.addEventListener('canplay', handleReady);
    if (video.readyState >= 1) handleLoaded();

    return () => {
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handleReady);
      video.removeEventListener('canplay', handleReady);
    };
  }, [media, applyShared]);

  // Keep followers honest between clock messages (catches slow drift and
  // buffering without waiting for the next message).
  useEffect(() => {
    if (!shared.following) return;
    const id = setInterval(applyShared, 1000);
    return () => clearInterval(id);
  }, [shared.following, applyShared]);

  // Fullscreen state, including when the user leaves with Esc.
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Controls: show on mouse move or touch, hide after 3s while playing.
  const showControlsTemporarily = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (mediaRef.current && !mediaRef.current.paused) setShowControls(false);
    }, 3000);
  }, []);
  useEffect(() => () => {
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
  }, []);

  const handlePlayPause = async () => {
    const video = mediaRef.current;
    if (!video) return;
    if (video.paused) {
      // Play inside the tap so the browser allows sound, then ask the parent;
      // if playing isn't allowed, stop again and tell nobody.
      tryPlay(video);
      const allowed = await onPlay?.();
      if (allowed === false) video.pause();
    } else {
      video.pause();
      onPause?.(video.currentTime);
    }
  };

  /** A tap that only unblocks sound on this device; nothing is sent. */
  const handleJoinTap = () => {
    const video = mediaRef.current;
    if (!video) return;
    setNeedsTap(false);
    tryPlay(video);
  };

  const seekTo = (time: number) => {
    const video = mediaRef.current;
    if (!video || !duration) return; // not loaded yet: nothing to seek in
    const next = Math.max(0, Math.min(duration, time));
    video.currentTime = next;
    onSeek?.(next);
  };

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressRef.current) return;
    const rect = progressRef.current.getBoundingClientRect();
    seekTo(((e.clientX - rect.left) / rect.width) * duration);
  };

  const handleVolumeToggle = () => {
    const video = mediaRef.current;
    if (!video) return;
    const next = !isMuted;
    setIsMuted(next);
    video.muted = next;
  };

  const handleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      // Fullscreen the whole theater (player + the call bubbles), not just
      // the video, so the faces and our controls stay visible.
      const target =
        (containerRef.current?.closest('[data-theater-root]') as HTMLElement | null) ??
        containerRef.current;
      if (target?.requestFullscreen) {
        await target.requestFullscreen();
        return;
      }
      // iPhone Safari: only the video element can go fullscreen.
      const video = mediaRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      video?.webkitEnterFullscreen?.();
    } catch {
      // Fullscreen refused (iframe, permissions): stay as we are.
    }
  };

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const synced = !shared.following || drift < 1.5;

  return (
    <div
      ref={containerRef}
      className="relative bg-black rounded-xl overflow-hidden group h-full w-full surface-dark"
      onPointerMove={showControlsTemporarily}
      onPointerDown={showControlsTemporarily}
      onMouseLeave={() => isPlaying && setShowControls(false)}
    >
      {muxPlaybackId ? (
        mounted ? (
          <MuxPlayer
            // MuxPlayerElement implements the HTMLMediaElement members we sync
            // against; share the element through the callback ref.
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ref={attachMedia as any}
            playbackId={muxPlaybackId}
            tokens={muxToken ? { playback: muxToken } : undefined}
            streamType="on-demand"
            accentColor="var(--cg-sage)"
            // Keyboard shortcuts would change playback without telling the
            // other person, so they're off; our controls are the only ones.
            nohotkeys
            // Theatre mode runs in a call with a child: Mux Data (viewer
            // analytics) off, no cookies, no viewer metadata.
            disableTracking
            disableCookies
            style={{ '--controls': 'none', width: '100%', height: '100%' }}
            className="w-full h-full object-contain absolute inset-0"
          />
        ) : null
      ) : (
        <video
          ref={attachMedia}
          src={src}
          className="w-full h-full object-contain absolute inset-0"
          playsInline
          disablePictureInPicture
          controlsList="nodownload noplaybackrate noremoteplayback"
        />
      )}

      {title && showControls && (
        <div className="absolute top-0 left-0 right-0 p-3 sm:p-4 bg-gradient-to-b from-black/70 to-transparent pointer-events-none">
          {/* On phones the other person's bubble covers the top-right corner. */}
          <h3 className="text-white font-medium text-sm sm:text-base truncate pr-28 md:pr-2">{title}</h3>
        </div>
      )}

      {buffering && isPlaying && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none" role="status" aria-live="polite">
          <Loader2 className="h-10 w-10 text-white/80 animate-spin" aria-hidden="true" />
          <span className="sr-only">Loading</span>
        </div>
      )}

      {/* Controls */}
      <div
        className={`absolute bottom-0 left-0 right-0 transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          ref={progressRef}
          role="slider"
          aria-label="Position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') seekTo(currentTime + 5);
            if (e.key === 'ArrowLeft') seekTo(currentTime - 5);
          }}
          className="mx-3 sm:mx-4 py-2 cursor-pointer"
          onClick={handleProgressClick}
        >
          <div className="h-1.5 bg-white/30 rounded-full">
            <div
              className="h-full bg-[var(--portal-primary,#1C735B)] rounded-full relative"
              style={{ width: `${progress}%` }}
            >
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow" />
            </div>
          </div>
        </div>

        <div className="px-2 pb-2 pt-1 sm:p-4 bg-gradient-to-t from-black/80 to-transparent">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 sm:gap-3 min-w-0">
              <button
                aria-label="Back 10 seconds"
                onClick={() => seekTo(currentTime - 10)}
                className="p-2 text-white hover:text-white/80 transition-colors"
              >
                <SkipBack className="h-5 w-5" />
              </button>
              <button
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={handlePlayPause}
                className="p-2.5 sm:p-3 bg-[var(--portal-primary,#1C735B)] hover:bg-[var(--portal-primary-hover,#16614C)] rounded-full text-white transition-colors"
              >
                {isPlaying ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6 ml-0.5" />}
              </button>
              <button
                aria-label="Forward 10 seconds"
                onClick={() => seekTo(currentTime + 10)}
                className="p-2 text-white hover:text-white/80 transition-colors"
              >
                <SkipForward className="h-5 w-5" />
              </button>
              <span className="text-white text-xs sm:text-sm tabular-nums whitespace-nowrap">
                {formatTime(currentTime)}
                <span className="hidden min-[400px]:inline"> / {formatTime(duration)}</span>
              </span>
              <div
                className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                  synced ? 'bg-green-500/20 text-green-300' : 'bg-amber-500/20 text-amber-200'
                }`}
                role="status"
                aria-live="polite"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{synced ? 'Watching together' : 'Catching up…'}</span>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                onClick={handleVolumeToggle}
                className="p-2 text-white hover:text-white/80 transition-colors"
              >
                {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
              <button
                aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                onClick={handleFullscreen}
                className="p-2 text-white hover:text-white/80 transition-colors"
              >
                {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Browser blocked sound until this device is tapped once. */}
      {needsTap ? (
        <button
          onClick={handleJoinTap}
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-white"
        >
          <span className="p-6 bg-[var(--portal-primary,#1C735B)] rounded-full">
            <Play className="h-12 w-12 ml-1" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold">Tap to watch together</span>
        </button>
      ) : (
        !isPlaying && (
          // Only the round button takes taps, so the seek bar below stays usable while paused.
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
            <button
              aria-label="Play"
              onClick={handlePlayPause}
              className="pointer-events-auto p-5 sm:p-6 bg-[var(--portal-primary,#1C735B)] hover:bg-[var(--portal-primary-hover,#16614C)] rounded-full transition-colors"
            >
              <Play className="h-10 w-10 sm:h-12 sm:w-12 text-white ml-1" />
            </button>
          </div>
        )
      )}
    </div>
  );
}
