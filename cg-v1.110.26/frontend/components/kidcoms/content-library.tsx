'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import {
  X,
  Film,
  BookOpen,
  Youtube,
  Play,
  Search,
  Sparkles,
  Clock,
  BookMarked,
} from 'lucide-react';
import {
  theaterContent,
  VideoContent,
  StorybookContent,
  isValidYouTubeUrl,
} from '@/lib/theater-content';
import { kidspaceFetch } from '@/lib/kidspace-fetch';

type ContentType = 'video' | 'pdf' | 'youtube';

// Children can't paste arbitrary YouTube links into a call: only the curated,
// age-filtered library is offered. Re-enable only with a parent-approved
// allowlist of videos/channels.
const ALLOW_OPEN_YOUTUBE = false;

interface SelectedContent {
  type: ContentType;
  url: string;
  title: string;
}

interface ContentLibraryProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (content: SelectedContent) => void;
}

export function ContentLibrary({ isOpen, onClose, onSelect }: ContentLibraryProps) {
  const [activeTab, setActiveTab] = useState<'videos' | 'storybooks' | 'youtube'>('videos');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeError, setYoutubeError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());
  // Movies come from the KidSpace API (streamed via Mux), not bundled files.
  // Mux titles are handed to the player as "mux:<playbackId>"; the player
  // renders <MuxPlayer> for those and keeps the same Watch-Together sync.
  const [apiVideos, setApiVideos] = useState<VideoContent[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const load = async () => {
      setVideosLoading(true);
      try {
        const base = process.env.NEXT_PUBLIC_API_URL || '';
        const res = await kidspaceFetch(`${base}/api/v1/kidspace/movies?limit=50`);
        if (!res.ok) throw new Error(`movies ${res.status}`);
        const data = await res.json();
        const items = data.movies || data || [];
        const mapped: VideoContent[] = items.map((m: any) => ({
          id: m.id,
          title: m.title,
          // Mux titles → "mux:<id>"; direct-served fall back to their URL.
          url:
            m.playback_provider === 'mux' && m.mux_playback_id
              ? `mux:${m.mux_playback_id}`
              : m.video_url || '',
          thumbnail: m.poster_url || '',
          duration: m.duration_minutes ? `${m.duration_minutes} min` : undefined,
          description: m.description || '',
          category: 'family',
          ageRange: m.age_min && m.age_max ? `${m.age_min}-${m.age_max}` : '3-12',
        }));
        if (!cancelled) setApiVideos(mapped.filter((v) => v.url));
      } catch (err) {
        console.error('[Watch Together] movie load failed:', err);
        if (!cancelled) setApiVideos([]);
      } finally {
        if (!cancelled) setVideosLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleVideoSelect = (video: VideoContent) => {
    onSelect({
      type: 'video',
      url: video.url,
      title: video.title,
    });
  };

  const handleStorybookSelect = (book: StorybookContent) => {
    onSelect({
      type: 'pdf',
      url: book.url,
      title: book.title,
    });
  };

  const handleYoutubeSubmit = () => {
    if (!youtubeUrl.trim()) {
      setYoutubeError('Please enter a YouTube URL');
      return;
    }

    if (!isValidYouTubeUrl(youtubeUrl)) {
      setYoutubeError('Invalid YouTube URL. Please enter a valid YouTube video link.');
      return;
    }

    onSelect({
      type: 'youtube',
      url: youtubeUrl,
      title: 'YouTube Video',
    });
  };

  const handleImageError = (id: string) => {
    setImageErrors(prev => new Set(prev).add(id));
  };

  // Filter content based on search
  const filteredVideos = apiVideos.filter(v =>
    v.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredStorybooks = theaterContent.storybooks.filter(b =>
    b.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Shared with parent call pages: colours come only from --portal-* tokens
  // (with brand fallbacks) so it reads the same light way in both portals.
  const surface = 'var(--portal-surface, #FFFFFF)';
  const pageBg = 'var(--portal-background, #F4F8F7)';
  const line = 'var(--portal-border, #D6ECE8)';
  const ink = 'var(--portal-text-heading, #1E3A4A)';
  const muted = 'var(--portal-text-light, #4E6775)';
  const primary = 'var(--portal-primary, #1C735B)';
  const accent = 'var(--portal-accent, #A04A0A)';

  const tabStyle = (active: boolean) =>
    active
      ? { color: primary, borderBottom: `2px solid ${primary}`, background: surface }
      : { color: muted, borderBottom: '2px solid transparent' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0"
        style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}
        onClick={onClose}
      />

      {/* Modal */}
      <div
        className="relative w-full max-w-3xl max-h-[85vh] overflow-hidden border"
        style={{
          background: surface,
          borderColor: line,
          borderRadius: 'var(--portal-radius-xl, 1.25rem)',
          boxShadow: 'var(--portal-shadow-xl)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b" style={{ borderColor: line }}>
          <div className="flex items-center gap-4">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{ background: primary }}
            >
              <Sparkles className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xl font-semibold" style={{ color: ink }}>Watch Together</h2>
              <p className="text-sm" style={{ color: muted }}>Pick something to watch or read together</p>
            </div>
          </div>
          <button aria-label="Close"
            onClick={onClose}
            className="p-2.5 rounded-xl transition-colors hover:bg-black/5"
            style={{ color: muted }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b" style={{ borderColor: line, background: pageBg }}>
          <button
            onClick={() => setActiveTab('videos')}
            className="flex-1 flex items-center justify-center space-x-2.5 py-4 transition-colors"
            style={tabStyle(activeTab === 'videos')}
          >
            <Film className="h-5 w-5" aria-hidden="true" />
            <span className="font-medium">Movies</span>
          </button>
          <button
            onClick={() => setActiveTab('storybooks')}
            className="flex-1 flex items-center justify-center space-x-2.5 py-4 transition-colors"
            style={tabStyle(activeTab === 'storybooks')}
          >
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            <span className="font-medium">Storybooks</span>
          </button>
          {ALLOW_OPEN_YOUTUBE && (
          <button
            onClick={() => setActiveTab('youtube')}
            className="flex-1 flex items-center justify-center space-x-2.5 py-4 transition-colors"
            style={tabStyle(activeTab === 'youtube')}
          >
            <Youtube className="h-5 w-5" aria-hidden="true" />
            <span className="font-medium">YouTube</span>
          </button>
          )}
        </div>

        {/* Search (for videos and storybooks) */}
        {activeTab !== 'youtube' && (
          <div className="p-4">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5" style={{ color: muted }} aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search movies and books"
                className="w-full rounded-xl pl-12 pr-4 py-3.5 border focus:outline-none focus:ring-2 transition-colors"
                style={{
                  background: 'var(--portal-input-bg, #FFFFFF)',
                  borderColor: 'var(--portal-input-border, #D6ECE8)',
                  color: ink,
                }}
              />
            </div>
          </div>
        )}

        {/* Content */}
        <div className="p-5 overflow-y-auto max-h-[55vh]">
          {/* Videos Tab */}
          {activeTab === 'videos' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
              {videosLoading ? (
                <div className="col-span-full text-center py-12">
                  <Film className="h-12 w-12 mx-auto mb-3" style={{ color: muted }} aria-hidden="true" />
                  <p style={{ color: muted }}>Loading movies…</p>
                </div>
              ) : filteredVideos.length === 0 ? (
                <div className="col-span-full text-center py-12">
                  <Film className="h-12 w-12 mx-auto mb-3" style={{ color: muted }} aria-hidden="true" />
                  <p style={{ color: muted }}>No movies here yet</p>
                </div>
              ) : (
                filteredVideos.map((video) => (
                  <button
                    key={video.id}
                    onClick={() => handleVideoSelect(video)}
                    className="group relative aspect-[2/3] rounded-xl overflow-hidden border-2 transition-colors hover:border-[var(--portal-primary,#1C735B)]"
                    style={{ background: pageBg, borderColor: line }}
                  >
                    {/* Poster Image or Placeholder */}
                    {video.thumbnail && !imageErrors.has(video.id) ? (
                      <Image
                        src={video.thumbnail}
                        alt={video.title}
                        fill
                        className="object-cover"
                        onError={() => handleImageError(video.id)}
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Film className="h-16 w-16" style={{ color: primary }} aria-hidden="true" />
                      </div>
                    )}

                    {/* Photo scrim so the title stays legible */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    {/* Play Button on Hover */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200">
                      <div className="p-4 rounded-full" style={{ background: primary }}>
                        <Play className="h-8 w-8 text-white fill-white" aria-hidden="true" />
                      </div>
                    </div>

                    {/* Duration Badge */}
                    {video.duration && (
                      <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 bg-black/70 rounded-md">
                        <Clock className="h-3 w-3 text-white" aria-hidden="true" />
                        <span className="text-xs text-white font-medium">{video.duration}</span>
                      </div>
                    )}

                    {/* Title & Description */}
                    <div className="absolute bottom-0 left-0 right-0 p-4 text-left">
                      <h3 className="text-white font-semibold text-lg leading-tight mb-1">
                        {video.title}
                      </h3>
                      {video.description && (
                        <p className="text-white/90 text-xs line-clamp-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          {video.description}
                        </p>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {/* Storybooks Tab */}
          {activeTab === 'storybooks' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
              {filteredStorybooks.length === 0 ? (
                <div className="col-span-full text-center py-12">
                  <BookOpen className="h-12 w-12 mx-auto mb-3" style={{ color: muted }} aria-hidden="true" />
                  <p style={{ color: muted }}>No storybooks here yet</p>
                </div>
              ) : (
                filteredStorybooks.map((book) => (
                  <button
                    key={book.id}
                    onClick={() => handleStorybookSelect(book)}
                    className="group relative aspect-[2/3] rounded-xl overflow-hidden border-2 transition-colors hover:border-[var(--portal-accent,#A04A0A)]"
                    style={{ background: pageBg, borderColor: line }}
                  >
                    {/* Book Cover or Placeholder */}
                    {book.cover && !imageErrors.has(book.id) ? (
                      <Image
                        src={book.cover}
                        alt={book.title}
                        fill
                        className="object-cover"
                        onError={() => handleImageError(book.id)}
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <BookMarked className="h-16 w-16" style={{ color: accent }} aria-hidden="true" />
                      </div>
                    )}

                    {/* Photo scrim so the title stays legible */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    {/* Read Button on Hover */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200">
                      <div className="p-4 rounded-full" style={{ background: accent }}>
                        <BookOpen className="h-8 w-8 text-white" aria-hidden="true" />
                      </div>
                    </div>

                    {/* Pages Badge */}
                    {book.pages && (
                      <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 bg-black/70 rounded-md">
                        <BookOpen className="h-3 w-3 text-white" aria-hidden="true" />
                        <span className="text-xs text-white font-medium">{book.pages} pages</span>
                      </div>
                    )}

                    {/* Title & Author */}
                    <div className="absolute bottom-0 left-0 right-0 p-4 text-left">
                      <h3 className="text-white font-semibold text-lg leading-tight mb-1">
                        {book.title}
                      </h3>
                      {book.author && (
                        <p className="text-white/90 text-xs">by {book.author}</p>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {/* YouTube Tab */}
          {ALLOW_OPEN_YOUTUBE && activeTab === 'youtube' && (
            <div className="space-y-6">
              <div className="text-center mb-6">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
                  style={{ background: primary }}
                >
                  <Youtube className="h-8 w-8 text-white" aria-hidden="true" />
                </div>
                <p className="text-lg" style={{ color: ink }}>
                  Paste a YouTube video URL to watch together
                </p>
              </div>

              <div className="flex space-x-3">
                <input
                  type="text"
                  value={youtubeUrl}
                  onChange={(e) => {
                    setYoutubeUrl(e.target.value);
                    setYoutubeError('');
                  }}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="flex-1 rounded-xl px-5 py-4 border focus:outline-none focus:ring-2 transition-colors"
                  style={{
                    background: 'var(--portal-input-bg, #FFFFFF)',
                    borderColor: 'var(--portal-input-border, #D6ECE8)',
                    color: ink,
                  }}
                />
                <button
                  onClick={handleYoutubeSubmit}
                  className="px-8 py-4 text-white rounded-xl font-medium transition-opacity hover:opacity-90"
                  style={{ background: primary }}
                >
                  Watch
                </button>
              </div>

              {youtubeError && (
                <p className="text-destructive text-sm text-center">{youtubeError}</p>
              )}

              <div className="pt-6 border-t" style={{ borderColor: line }}>
                <p className="text-sm mb-3 text-center" style={{ color: muted }}>
                  Supported formats:
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: pageBg }}>
                    <div className="w-2 h-2 rounded-full" style={{ background: primary }} />
                    <span className="text-sm" style={{ color: muted }}>youtube.com/watch?v=...</span>
                  </div>
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: pageBg }}>
                    <div className="w-2 h-2 rounded-full" style={{ background: primary }} />
                    <span className="text-sm" style={{ color: muted }}>youtu.be/...</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
