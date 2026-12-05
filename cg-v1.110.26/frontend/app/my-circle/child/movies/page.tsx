'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Bell, Users, Phone, Video, X, Play, Star, Sparkles, Film, Heart, Popcorn } from 'lucide-react';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidSpaceHeader } from '@/components/kidcoms/kidspace-header';
import { FeaturedHeroBanner } from '@/components/kidcoms/featured-hero-banner';
import { HorizontalScrollRow } from '@/components/kidcoms/horizontal-scroll-row';
import { StreamingMovieCard } from '@/components/kidcoms/streaming-movie-card';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import { MovieDetailModal } from '@/components/kidcoms/movie-detail-modal';
import { kidcomsAPI } from '@/lib/api';
import { theaterContent, VideoCategory, videoCategories } from '@/lib/theater-content';
import type { VideoContent } from '@/lib/theater-content';
import type { WatchProgress, VideoStats } from '@/lib/watch-progress';
import { kidspaceFetch } from '@/lib/kidspace-fetch';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

interface ChildContact {
  contact_id: string;
  display_name: string;
  contact_type: 'parent_a' | 'parent_b' | 'circle';
  relationship?: string;
  can_video_call: boolean;
  can_voice_call: boolean;
}

export default function MoviesPage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<VideoCategory | 'all' | 'favorites' | 'continue'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [stats, setStats] = useState<VideoStats>({ totalWatched: 0, totalCompleted: 0, totalMinutes: 0, favorites: [] });
  const [continueWatching, setContinueWatching] = useState<WatchProgress[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress | null>>({});
  const [favoritesSet, setFavoritesSet] = useState<Set<string>>(new Set());
  const [featuredIndex, setFeaturedIndex] = useState(0);

  // Movie detail modal state
  const [selectedMovie, setSelectedMovie] = useState<VideoContent | null>(null);

  // API-only video list (no hardcoded fallback)
  const [allVideos, setAllVideos] = useState<VideoContent[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(true);

  // Watch Together state
  const [contacts, setContacts] = useState<ChildContact[]>([]);
  const [watchTogetherMovie, setWatchTogetherMovie] = useState<any | null>(null);
  // "Watch together" card: first pick the movie, then who to watch it with.
  const [choosingWatchMovie, setChoosingWatchMovie] = useState(false);
  const [isStartingCall, setIsStartingCall] = useState(false);

  // Fetch movies from KidSpace API only — no hardcoded fallback
  useEffect(() => {
    const fetchApiMovies = async () => {
      setIsLoadingVideos(true);
      try {
        const res = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/movies?limit=50`);
        if (res.ok) {
          const data = await res.json();
          const items = data.movies || data || [];
          const genreMap: Record<string, VideoCategory> = {
            comedy: 'comedy', adventure: 'adventure', educational: 'educational',
            animation: 'animation', action: 'action', family: 'family',
            commonground_originals: 'commonground_originals',
          };
          const apiMapped: VideoContent[] = items.map((m: any) => ({
            id: m.id,
            title: m.title,
            url: m.video_url || '',
            thumbnail: m.poster_url || '',
            duration: m.duration_minutes ? `${m.duration_minutes} min` : undefined,
            description: m.description || '',
            category: genreMap[(m.genre_name || 'comedy').toLowerCase()] || 'comedy',
            ageRange: m.age_min && m.age_max ? `${m.age_min}-${m.age_max}` : '3-12',
          }));
          setAllVideos(apiMapped);
        }
      } catch (err) {
        console.error("[KidSpace Movies] API fetch failed:", err);
      } finally {
        setIsLoadingVideos(false);
      }
    };
    fetchApiMovies();
  }, []);

  // Auto-rotate featured banner
  useEffect(() => {
    const interval = setInterval(() => {
      setFeaturedIndex(i => (i + 1) % allVideos.length);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    validateAndLoadUser();
  }, []);

  function validateAndLoadUser() {
    try {
      const token = localStorage.getItem('child_token');
      const userStr = localStorage.getItem('child_user');

      if (!token || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;
      if (!user.familyFileId) {
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);

      // Load contacts
      const contactsStr = localStorage.getItem('child_contacts');
      if (contactsStr) {
        try { setContacts(JSON.parse(contactsStr) as ChildContact[]); } catch { setContacts([]); }
      }

      const { getVideoStats, getContinueWatching, getWatchProgress, getFavorites } = require('@/lib/watch-progress');
      setStats(getVideoStats());
      setContinueWatching(getContinueWatching());

      const map: Record<string, WatchProgress | null> = {};
      allVideos.forEach(v => { map[v.id] = getWatchProgress(v.id); });
      setProgressMap(map);
      setFavoritesSet(new Set(getFavorites() as string[]));

      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      if (typeof localStorage !== 'undefined') localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  const featuredVideo = allVideos.length > 0 ? allVideos[featuredIndex % allVideos.length] : null;

  const filteredVideos = allVideos.filter(video => {
    if (selectedCategory === 'favorites') return favoritesSet.has(video.id);
    if (selectedCategory === 'continue') return continueWatching.some(p => p.videoId === video.id);
    if (selectedCategory !== 'all' && video.category !== selectedCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return video.title.toLowerCase().includes(q) || video.description?.toLowerCase().includes(q);
    }
    return true;
  });

  // Group videos by genre for the Netflix-style rows
  const videosByGenre = useMemo(() => {
    const grouped: Record<VideoCategory, VideoContent[]> = {
      commonground_originals: [],
      comedy: [],
      adventure: [],
      educational: [],
      animation: [],
      action: [],
      family: [],
    };
    allVideos.forEach(v => {
      if (grouped[v.category]) {
        grouped[v.category].push(v);
      }
    });
    return grouped;
  }, []);

  async function handleWatchTogetherCall(contact: ChildContact, movie: any) {
    if (isStartingCall) return;
    setIsStartingCall(true);
    try {
      const response = await kidcomsAPI.createChildSession({
        contact_type: contact.contact_type,
        contact_id: contact.contact_id,
        session_type: 'video_call',
      });

      localStorage.setItem('child_call_session', JSON.stringify({
        sessionId: response.session_id,
        roomUrl: response.room_url,
        token: response.token,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        allowedFeatures: (response as any).allowed_features ?? null,
        participantName: response.participant_name,
        contactName: contact.display_name,
        callType: 'video',
        autoPlayMedia: {
          type: 'video',
          id: movie.id,
          title: movie.title
        }
      }));

      router.push(`/my-circle/child/call?session=${response.session_id}`);
    } catch (error) {
      console.error('Failed to start watch together call:', error);
      alert("We couldn't start the call. Try again in a little while.");
      setIsStartingCall(false);
    }
  }

  const userInitial = userData?.childName?.charAt(0).toUpperCase() || 'K';

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>Loading…</div>
      </div>
    );
  }

  // Determine if we are in the "browse all" home view vs filtered/search
  const isHomeView = selectedCategory === 'all' && !searchQuery;

  return (
    <div className="min-h-screen pb-24 bg-kid-cream">
      {/* Header */}
      <KidSpaceHeader
        title="Movies"
        subtitle={stats.totalWatched > 0 ? `${stats.totalWatched} watched · ${stats.totalCompleted} finished` : 'Pick something to watch'}
        userInitial={userInitial}
        avatarGradient="from-kid-info to-kid-info bg-kid-info"
        actions={
          <button aria-label="Search"
            onClick={() => setShowSearch(!showSearch)}
            className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
          >
            <Search className="w-5 h-5" aria-hidden="true" />
          </button>
        }
      >
        {/* Search Bar */}
        {showSearch && (
          <div className="relative px-4 pb-2">
            <Search className="absolute left-8 top-1/2 -translate-y-1/2 w-5 h-5 text-kid-muted" aria-hidden="true" />
            <input
              type="text"
              placeholder="Find a movie"
              aria-label="Find a movie"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              autoFocus
              className="w-full pl-12 pr-4 py-3 rounded-kid text-lg bg-kid-card border border-kid-line text-kid-ink placeholder:text-kid-muted focus:outline-none focus:ring-2 focus:ring-kid-go"
              style={{ fontFamily: 'var(--font-kid-body)' }}
            />
          </div>
        )}

        {/* Category Pills */}
        <div className="px-4 pb-3 overflow-x-auto scrollbar-hide">
          <div className="flex gap-2 min-w-max">
            {[
              { key: 'all', label: 'All' },
              { key: 'continue', label: 'Keep watching', Icon: Play },
              { key: 'favorites', label: 'Favorites', Icon: Heart },
              ...Object.entries(videoCategories).map(([key, cat]) => ({ key, label: cat.name })),
            ].map(({ key, label, Icon }: { key: string; label: string; Icon?: typeof Play }) => (
              <button
                key={key}
                onClick={() => setSelectedCategory(key as any)}
                aria-pressed={selectedCategory === key}
                className={`flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-base font-semibold transition-colors duration-200 border ${selectedCategory === key
                  ? 'bg-kid-go border-kid-go text-white'
                  : 'bg-kid-card border-kid-line text-kid-ink hover:bg-kid-wash'
                  }`}
                style={{ fontFamily: 'var(--font-kid-body)' }}
              >
                {Icon && <Icon className="w-4 h-4" aria-hidden="true" />}
                {label}
              </button>
            ))}
          </div>
        </div>
      </KidSpaceHeader>

      <main className="space-y-6 pt-4 pb-6">

        {/* ── HERO BANNER ── Large cinematic banner for the featured video */}
        {isHomeView && featuredVideo && (
          <section className="relative px-4">
            <div
              className="relative rounded-kid overflow-hidden border border-kid-line"
              style={{ minHeight: '320px' }}
            >
              {/* Backdrop image */}
              <div className="absolute inset-0">
                {featuredVideo.thumbnail ? (
                  <img
                    src={featuredVideo.thumbnail}
                    alt={featuredVideo.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-kid-info" />
                )}
                {/* Photo scrim so the title and buttons stay legible */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
              </div>

              {/* Hero content */}
              <div className="relative z-10 flex flex-col justify-end p-6" style={{ minHeight: '320px' }}>
                {/* Badge row */}
                <div className="flex items-center gap-2 mb-3">
                  <OriginalsBadge size="md" />
                  <span className="text-base font-bold text-white flex items-center gap-1">
                    <Star className="w-4 h-4 fill-kid-deco text-kid-deco" aria-hidden="true" />
                    {(4.5 - featuredIndex * 0.1).toFixed(1)}
                  </span>
                  {featuredVideo.ageRange && (
                    <span className="text-base font-bold text-white px-2 py-0.5 rounded-full border border-white/60">
                      {featuredVideo.ageRange}
                    </span>
                  )}
                </div>

                {/* Title */}
                <h2
                  className="text-3xl md:text-4xl font-bold text-white mb-2 leading-tight"
                  style={{ fontFamily: 'var(--font-kid-heading)' }}
                >
                  {featuredVideo.title}
                </h2>

                {/* Description */}
                {featuredVideo.description && (
                  <p
                    className="text-base text-white mb-4 max-w-md line-clamp-2"
                    style={{ fontFamily: 'var(--font-kid-body)' }}
                  >
                    {featuredVideo.description}
                  </p>
                )}

                {/* CTA buttons */}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => router.push(`/my-circle/child/movies/${featuredVideo.id}`)}
                    className="kid-target flex items-center gap-2 px-6 py-3 rounded-kid font-bold text-lg text-white bg-kid-go hover:bg-kid-go-hover transition-colors"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    <Play className="w-6 h-6" fill="currentColor" aria-hidden="true" />
                    Watch now
                  </button>
                  <button
                    onClick={() => setWatchTogetherMovie(featuredVideo)}
                    className="kid-target flex items-center gap-2 px-5 py-3 rounded-kid font-bold text-lg bg-kid-card text-kid-ink border border-kid-line hover:bg-kid-wash transition-colors"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    <Users className="w-5 h-5" aria-hidden="true" />
                    Watch together
                  </button>
                  <button
                    onClick={() => setSelectedMovie(featuredVideo)}
                    className="kid-target flex items-center gap-2 px-5 py-3 rounded-kid font-bold text-lg bg-kid-card text-kid-ink border border-kid-line hover:bg-kid-wash transition-colors"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    More about it
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Empty state when no movies uploaded */}
        {!isLoadingVideos && allVideos.length === 0 && (
          <section className="px-4 py-16 text-center">
            <div className="w-20 h-20 rounded-kid bg-kid-info-wash flex items-center justify-center mx-auto mb-4">
              <Film className="w-10 h-10 text-kid-info" aria-hidden="true" />
            </div>
            <h3 className="text-xl font-bold text-kid-ink mb-1" style={{ fontFamily: 'var(--font-kid-heading)' }}>No movies yet</h3>
            <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>New movies will show up here soon.</p>
          </section>
        )}

        {/* ── COMMONGROUND ORIGINALS ROW ── */}
        {isHomeView && allVideos.length > 0 && (
          <section className="px-4">
            <HorizontalScrollRow
              title="CommonGround Originals"
              items={allVideos}
              showViewAll={false}
              cardClassName="w-36"
              renderCard={(video) => (
                <div className="relative group">
                  <div className="relative rounded-kid overflow-hidden bg-kid-card border-2 border-kid-line group-hover:border-kid-go transition-colors">
                    <button
                      onClick={() => setSelectedMovie(video)}
                      className="w-full focus:outline-none"
                    >
                      <div className="relative aspect-[2/3]">
                        {video.thumbnail ? (
                          <img
                            src={video.thumbnail}
                            alt={video.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-kid-info-wash">
                            <Play className="w-8 h-8 text-kid-info" aria-hidden="true" />
                          </div>
                        )}
                        {/* Originals badge overlay */}
                        <div className="absolute top-2 left-2 z-10">
                          <OriginalsBadge size="sm" />
                        </div>
                        {/* Photo scrim so the title stays legible */}
                        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 to-transparent" />
                        {/* Title over image */}
                        <div className="absolute bottom-2 left-2 right-2">
                          <p className="text-white text-base font-bold line-clamp-1" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                            {video.title}
                          </p>
                        </div>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            />
          </section>
        )}

        {/* ── CONTINUE WATCHING ROW ── */}
        {continueWatching.length > 0 && isHomeView && (
          <section className="px-4">
            <HorizontalScrollRow
              title="Keep watching"
              items={continueWatching}
              onViewAll={() => setSelectedCategory('continue')}
              cardClassName="w-40"
              renderCard={(wp) => {
                const video = allVideos.find(v => v.id === wp.videoId);
                if (!video) return null;
                return (
                  <StreamingMovieCard
                    video={video}
                    onClick={() => setSelectedMovie(video)}
                    progress={wp.progress}
                    isFavorite={favoritesSet.has(video.id)}
                    onWatchTogether={() => setWatchTogetherMovie(video)}
                  />
                );
              }}
            />
          </section>
        )}

        {/* ── GENRE ROWS (Netflix-style) ── Only on home view */}
        {isHomeView && (
          <>
            {(Object.entries(videoCategories) as [VideoCategory, typeof videoCategories[VideoCategory]][]).map(([category, meta]) => {
              const genreVideos = videosByGenre[category];
              if (!genreVideos || genreVideos.length === 0) return null;
              return (
                <section key={category} className="px-4">
                  <HorizontalScrollRow
                    title={meta.name}
                    items={genreVideos}
                    onViewAll={() => setSelectedCategory(category)}
                    cardClassName="w-40"
                    renderCard={(video) => (
                      <StreamingMovieCard
                        video={video}
                        onClick={() => setSelectedMovie(video)}
                        progress={progressMap[video.id]?.progress}
                        isFavorite={favoritesSet.has(video.id)}
                        onWatchTogether={() => setWatchTogetherMovie(video)}
                      />
                    )}
                  />
                </section>
              );
            })}
          </>
        )}

        {/* ── WATCH TOGETHER CTA CARD ── */}
        {isHomeView && (
          <section className="px-4">
            <div className="relative rounded-kid overflow-hidden bg-kid-wash border border-kid-line">
              <div className="flex items-center gap-5 p-6">
                {/* Icon */}
                <div className="flex-shrink-0 w-16 h-16 rounded-kid flex items-center justify-center bg-kid-info">
                  <Popcorn className="w-8 h-8 text-white" aria-hidden="true" />
                </div>

                <div className="flex-1 min-w-0">
                  <h3
                    className="text-xl font-bold mb-1 text-kid-ink"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    Watch with someone
                  </h3>
                  <p
                    className="text-base mb-3 text-kid-muted"
                    style={{ fontFamily: 'var(--font-kid-body)' }}
                  >
                    Pick a movie, then call someone in your circle to watch it with you.
                  </p>
                  <button
                    onClick={() => {
                      // Let the child choose the movie (it used to always be the first one).
                      if (allVideos.length === 1) setWatchTogetherMovie(allVideos[0]);
                      else if (allVideos.length > 1) setChoosingWatchMovie(true);
                    }}
                    className="kid-target inline-flex items-center gap-2 px-5 py-3 rounded-kid text-lg font-bold text-white bg-kid-go hover:bg-kid-go-hover transition-colors"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    <Users className="w-5 h-5" aria-hidden="true" />
                    Watch together
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── FILTERED / SEARCH GRID ── Shown when a category or search is active */}
        {!isHomeView && (
          <section className="px-4">
            <h2 className="text-xl font-bold mb-4 text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
              {filteredVideos.length} {filteredVideos.length === 1 ? 'Movie' : 'Movies'}
            </h2>

            {filteredVideos.length === 0 ? (
              <div className="text-center py-20">
                <div className="w-20 h-20 rounded-kid bg-kid-info-wash flex items-center justify-center mx-auto mb-4">
                  <Film className="w-10 h-10 text-kid-info" aria-hidden="true" />
                </div>
                <p className="text-lg font-medium text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {searchQuery ? "We couldn't find that one. Try another word." : 'Nothing here yet.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {filteredVideos.map(video => (
                  <StreamingMovieCard
                    key={video.id}
                    video={video}
                    onClick={() => setSelectedMovie(video)}
                    progress={progressMap[video.id]?.progress}
                    isFavorite={favoritesSet.has(video.id)}
                    onWatchTogether={() => setWatchTogetherMovie(video)}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <KidBottomNav />

      {/* ── Movie Detail Modal ── */}
      <MovieDetailModal
        video={selectedMovie}
        onClose={() => setSelectedMovie(null)}
        onWatchNow={(v) => router.push(`/my-circle/child/movies/${v.id}`)}
        onWatchTogether={(v) => { setSelectedMovie(null); setWatchTogetherMovie(v); }}
        progress={selectedMovie ? progressMap[selectedMovie.id] : null}
        rating={selectedMovie ? 4.5 - allVideos.indexOf(selectedMovie) * 0.1 : 4.5}
      />

      {/* ── Watch Together: pick a movie ── */}
      {choosingWatchMovie && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'var(--portal-overlay)' }}
          onClick={() => setChoosingWatchMovie(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pick-movie-title"
            className="w-full max-w-lg rounded-t-kid sm:rounded-kid shadow-md overflow-hidden bg-kid-card border border-kid-line"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-5 flex items-center justify-between border-b border-kid-line bg-kid-card">
              <h3 id="pick-movie-title" className="text-xl font-bold text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Pick a movie to watch together
              </h3>
              <button
                onClick={() => setChoosingWatchMovie(false)}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-wash text-kid-ink hover:bg-kid-line"
                aria-label="Close"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-4 max-h-[60vh] overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3">
              {allVideos.map(video => (
                <button
                  key={video.id}
                  onClick={() => {
                    setChoosingWatchMovie(false);
                    setWatchTogetherMovie(video);
                  }}
                  className="kid-target text-left rounded-kid overflow-hidden border border-kid-line bg-kid-card hover:bg-kid-wash transition-colors"
                >
                  <div className="relative aspect-[2/3]">
                    {video.thumbnail ? (
                      <img src={video.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-kid-info-wash">
                        <Play className="w-8 h-8 text-kid-info" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <span
                    className="block px-3 py-2 text-base font-bold text-kid-ink line-clamp-2"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    {video.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Watch Together Contact Picker Modal ── */}
      {watchTogetherMovie && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'var(--portal-overlay)' }}
          onClick={() => setWatchTogetherMovie(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-kid sm:rounded-kid shadow-md overflow-hidden bg-kid-card border border-kid-line"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-5 flex items-center justify-between border-b border-kid-line bg-kid-card">
              <div className="min-w-0">
                <h3 className="text-xl font-bold mb-1 text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                  Watch together
                </h3>
                <p className="text-base truncate max-w-[260px] text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  Who do you want to watch <span className="text-kid-info font-bold">{watchTogetherMovie.title}</span> with?
                </p>
              </div>
              <button
                onClick={() => setWatchTogetherMovie(null)}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-colors bg-kid-wash text-kid-ink hover:bg-kid-line"
                aria-label="Close"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* Contacts List */}
            <div className="p-4 max-h-[60vh] overflow-y-auto scrollbar-hide space-y-3">
              {contacts.length === 0 ? (
                <div className="text-center py-10 px-6">
                  <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                    There's nobody in your circle yet. Ask your parent to add someone.
                  </p>
                </div>
              ) : (
                contacts.map(contact => {
                  const avatarColor = ['bg-kid-go', 'bg-kid-info', 'bg-kid-warm'][contact.display_name.length % 3];

                  return (
                    <button
                      key={contact.contact_id}
                      onClick={() => handleWatchTogetherCall(contact, watchTogetherMovie)}
                      disabled={!contact.can_video_call}
                      className="kid-target w-full flex items-center gap-4 rounded-kid p-4 transition-colors group bg-kid-card border border-kid-line hover:bg-kid-wash disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center ${avatarColor} flex-shrink-0`}>
                        <span className="text-white font-bold text-lg">{contact.display_name.charAt(0).toUpperCase()}</span>
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <h4 className="font-bold text-lg truncate text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                          {contact.display_name}
                        </h4>
                        <p className="text-base capitalize text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                          {contact.relationship?.replace('_', ' ') || 'In your circle'}
                        </p>
                      </div>
                      <div className="w-12 h-12 rounded-full bg-kid-go-wash flex items-center justify-center text-kid-go group-hover:bg-kid-go group-hover:text-white transition-colors">
                        <Video className="w-6 h-6" aria-hidden="true" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-6 border-t border-kid-line bg-kid-card">
              <button
                onClick={() => setWatchTogetherMovie(null)}
                className="kid-target w-full py-4 rounded-kid font-bold text-lg transition-colors bg-kid-wash text-kid-ink hover:bg-kid-line"
                style={{ fontFamily: 'var(--font-kid-body)' }}
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Calling overlay */}
      {isStartingCall && (
        <div className="fixed inset-0 bg-kid-cream flex items-center justify-center z-[60]" role="status">
          <div className="text-center space-y-6 px-6">
            <div className="w-24 h-24 rounded-full bg-kid-go flex items-center justify-center mx-auto">
              <Video className="w-12 h-12 text-white" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-kid-ink mb-2" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Calling…
              </h2>
              <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                Getting the movie ready for you both.
              </p>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
        .scrollbar-hide::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  );
}
