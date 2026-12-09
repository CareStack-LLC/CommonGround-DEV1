'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { ArrowLeft, Play, Pause, Volume2, VolumeX, Maximize } from 'lucide-react';
import { cn } from '@/lib/utils';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import { kidspaceFetch } from '@/lib/kidspace-fetch';
import { usePlaybackGrant } from '@/hooks/use-screen-time';
import { TimesUp } from '@/components/kidcoms/times-up';
import { hasSession } from '@/lib/participant-session';

// MuxPlayer ships its own media element (Web Components) — dynamic import
// so it never runs at SSR time, and bundle stays off the critical path
// until the theater page actually mounts.
const MuxPlayer = dynamic(() => import('@mux/mux-player-react'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-black flex items-center justify-center text-white surface-dark">
      Loading player…
    </div>
  ),
});

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

// The library list holds details only. What to play comes from the server
// when playback starts (see usePlaybackGrant).
interface ApiMovie {
  id: string;
  title: string;
  description: string;
  poster_url: string;
  duration_minutes: number;
  is_featured: boolean;
}

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

export default function MoviePlayerPage() {
  const router = useRouter();
  const params = useParams();
  const videoId = params.id as string;
  const videoRef = useRef<HTMLVideoElement>(null);

  const [, setUserData] = useState<ChildUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  // The server decides whether this movie may play (age, hidden titles,
  // today's time) and counts the minutes while it does.
  const playback = usePlaybackGrant('movie', videoId || null, { active: isPlaying });
  const timeUp = playback.status === 'time_up';
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);

  // Fetch video from API
  const [video, setVideo] = useState<{
    id: string;
    title: string;
    thumbnail: string;
    description: string;
  } | null>(null);
  const [movieLoaded, setMovieLoaded] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- function declaration below (hoisted)
    validateAndLoadUser();
    // Fetch movie from API
    const fetchMovie = async () => {
      try {
        const res = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/movies?limit=50`);
        if (res.ok) {
          const data = await res.json();
          const items = data.movies || data || [];
          const found = items.find((m: ApiMovie) => m.id === videoId);
          if (found) {
            setVideo({
              id: found.id,
              title: found.title,
              thumbnail: found.poster_url || '',
              description: found.description || '',
            });
          }
        }
      } catch {
        // API unavailable
      } finally {
        setMovieLoaded(true);
      }
    };
    fetchMovie();
  }, [videoId]);

  function validateAndLoadUser() {
    try {
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');

      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;

      if (!user.familyFileId) {
        console.error('Missing family file ID');
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);
      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  // First press of Play: ask the server. The player only appears once the
  // server has granted this movie; it starts by itself (autoPlay).
  async function startWatching() {
    await playback.begin();
  }

  async function togglePlay() {
    if (!playback.source) {
      await startWatching();
      return;
    }
    if (!videoRef.current) return;

    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
      return;
    }
    // After a pause the grant may have run out: get a fresh one first.
    if (!(await playback.resume())) return;
    videoRef.current?.play().catch(() => {});
  }

  function toggleMute() {
    if (!videoRef.current) return;
    videoRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
  }

  function handleVolumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!videoRef.current) return;
    const newVolume = parseFloat(e.target.value);
    videoRef.current.volume = newVolume;
    setVolume(newVolume);
    setIsMuted(newVolume === 0);
  }

  function handleSeek(e: React.ChangeEvent<HTMLInputElement>) {
    if (!videoRef.current) return;
    const newTime = parseFloat(e.target.value);
    videoRef.current.currentTime = newTime;
    setCurrentTime(newTime);
  }

  function toggleFullscreen() {
    if (!videoRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      videoRef.current.requestFullscreen();
    }
  }

  function formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  if (isLoading || !movieLoaded) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center">
        <div className="text-kid-muted text-lg" style={{ fontFamily: 'var(--font-kid-body)' }}>Loading…</div>
      </div>
    );
  }

  const isMux = playback.source?.provider === 'mux';

  // Not in this child's library, or the server would not start it.
  if (!video || playback.status === 'unavailable') {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center px-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-2 text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>We can&apos;t find this movie</h1>
          <p className="text-lg text-kid-muted mb-6" style={{ fontFamily: 'var(--font-kid-body)' }}>Let&apos;s go back and pick another one.</p>
          <button
            onClick={() => router.push('/my-circle/child/movies')}
            className="kid-target bg-kid-go hover:bg-kid-go-hover text-white px-6 py-3 rounded-kid font-bold text-lg transition-colors"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            Back to movies
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black surface-dark">
      {/* Header */}
      <div className="absolute top-0 left-0 right-0 z-20 bg-gradient-to-b from-black/80 to-transparent p-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/my-circle/child/movies')}
            className="kid-target w-16 h-16 rounded-kid bg-black/60 flex items-center justify-center text-white hover:bg-black/80 transition-colors"
            aria-label="Back to movies"
          >
            <ArrowLeft className="w-7 h-7" />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-white text-lg font-bold truncate" style={{ fontFamily: 'var(--font-kid-heading)' }}>{video.title}</h1>
              <OriginalsBadge size="sm" />
            </div>
            {video.description && (
              <p className="text-white/90 text-base truncate" style={{ fontFamily: 'var(--font-kid-body)' }}>{video.description}</p>
            )}
          </div>
        </div>
      </div>

      {/* Video Player */}
      {timeUp && <TimesUp />}
      <div className="relative h-screen flex items-center justify-center">
        {!playback.source || timeUp ? (
          // Nothing playable is on the page until the server grants it, and
          // the player is taken away again when today's time is used up.
          video.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={video.thumbnail} alt="" className="max-w-full max-h-full object-contain" />
          ) : null
        ) : isMux && playback.source.mux_playback_id ? (
          // Mux player handles HLS/adaptive bitrate, Safari iOS, and the
          // play/mute/fullscreen controls natively (Mux Data analytics off). We hide the
          // custom controls below in this branch to avoid double UI.
          <MuxPlayer
            playbackId={playback.source.mux_playback_id}
            tokens={playback.source.mux_token ? { playback: playback.source.mux_token } : undefined}
            autoPlay
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            streamType="on-demand"
            accentColor="var(--cg-sage)"
            poster={video.thumbnail || undefined}
            // Children's privacy: Mux Data (viewer analytics, sent to
            // litix.io) is off and sets no cookies; no viewer id or other
            // metadata is passed. See docs/legal/TRACKING_INVENTORY.md.
            disableTracking
            disableCookies
            style={{
              width: '100%',
              height: '100%',
              aspectRatio: '16 / 9',
              maxWidth: '100vw',
              maxHeight: '100vh',
            }}
          />
        ) : (
          <video
            ref={videoRef}
            src={playback.url || undefined}
            autoPlay
            className="max-w-full max-h-full"
            onTimeUpdate={(e) => {
              setCurrentTime(e.currentTarget.currentTime);
              setDuration(e.currentTarget.duration);
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
          />
        )}

        {/* Before playback starts (any provider) and while the fallback
            <video> is paused: one big Play button. MuxPlayer renders its own
            controls once it is on the page, so nothing is drawn over it. */}
        {!timeUp && (!playback.source || (!isMux && !isPlaying)) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <button
              onClick={togglePlay}
              disabled={playback.status === 'starting'}
              className="w-20 h-20 rounded-full bg-kid-go hover:bg-kid-go-hover flex items-center justify-center transition-colors disabled:opacity-60"
              aria-label="Play video"
            >
              <Play className="w-10 h-10 text-white ml-1" fill="white" />
            </button>
            {playback.status === 'starting' && (
              <p role="status" className="text-white text-lg" style={{ fontFamily: 'var(--font-kid-body)' }}>
                Getting your movie ready…
              </p>
            )}
            {playback.status === 'error' && (
              <p role="alert" className="text-white text-lg text-center px-6" style={{ fontFamily: 'var(--font-kid-body)' }}>
                We couldn&apos;t start this movie right now. Try again in a little while.
              </p>
            )}
          </div>
        )}

        {/* Controls */}
        {playback.source && !isMux && !timeUp && <div
          className={cn(
            'absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent p-6 transition-opacity duration-300',
            showControls ? 'opacity-100' : 'opacity-0'
          )}
          onMouseEnter={() => setShowControls(true)}
          onMouseLeave={() => setShowControls(false)}
        >
          {/* Progress Bar */}
          <div className="mb-4">
            <input
              type="range"
              min="0"
              max={duration || 0}
              value={currentTime}
              onChange={handleSeek}
              className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer slider"
              style={{
                // Hard-stop fill (no colour blend): sage played, grey to go
                background: `linear-gradient(to right, var(--kid-go) 0%, var(--kid-go) ${
                  (currentTime / duration) * 100
                }%, #4B5563 ${(currentTime / duration) * 100}%, #4B5563 100%)`,
              }}
            />
            <div className="flex justify-between text-white text-sm mt-1">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Control Buttons */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              {/* Play/Pause */}
              <button
                onClick={togglePlay}
                className="text-white hover:text-cg-slate-light transition-colors"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-8 h-8" />
                ) : (
                  <Play className="w-8 h-8" />
                )}
              </button>

              {/* Volume */}
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleMute}
                  className="text-white hover:text-cg-slate-light transition-colors"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-6 h-6" />
                  ) : (
                    <Volume2 className="w-6 h-6" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="w-20 h-1 bg-gray-600 rounded-lg appearance-none cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-4">
              {/* Fullscreen */}
              <button
                onClick={toggleFullscreen}
                className="text-white hover:text-cg-slate-light transition-colors"
                aria-label="Fullscreen"
              >
                <Maximize className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>}
      </div>
    </div>
  );
}
