'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import {
  X,
  Film,
  BookOpen,
  Play,
  Search,
  Sparkles,
  Clock,
  BookMarked,
} from 'lucide-react';
import {
  currentCallSessionId,
  mediaFetch,
  type PlaybackKind,
} from './theater-playback';

// Watch Together offers the KidSpace library only. There is no way to paste a
// link (YouTube or any other): a selection is a library title id, and the
// server refuses links too (POST /kidcoms/theater/validate-content always
// answers "library_only"; playback only starts from a title id).
export const ALLOW_OPEN_YOUTUBE = false;

/** A pick from the library: which title, never where its file lives. */
export interface SelectedContent {
  kind: PlaybackKind;
  id: string;
  title: string;
}

interface LibraryVideo {
  id: string;
  title: string;
  thumbnail: string;
  duration?: string;
  description: string;
}

interface LibraryBook {
  id: string;
  title: string;
  cover: string;
  pages?: number;
  author?: string;
}

interface ContentLibraryProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (content: SelectedContent) => void;
  /** The call this library is opened in: the list is filtered for its child. */
  sessionId?: string | null;
}

export function ContentLibrary({ isOpen, onClose, onSelect, sessionId }: ContentLibraryProps) {
  const [activeTab, setActiveTab] = useState<'videos' | 'storybooks'>('videos');
  const [searchQuery, setSearchQuery] = useState('');
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());
  // Titles come from the KidSpace API, already filtered on the server for the
  // child in this call (age band and the titles the parents hid). The list
  // holds details only; nothing in it can be played.
  const [apiVideos, setApiVideos] = useState<LibraryVideo[]>([]);
  const [apiBooks, setApiBooks] = useState<LibraryBook[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const load = async () => {
      setVideosLoading(true);
      const session = currentCallSessionId(sessionId);
      const query = `limit=50${session ? `&session_id=${encodeURIComponent(session)}` : ''}`;
      try {
        const [moviesRes, booksRes] = await Promise.all([
          mediaFetch(`/api/v1/kidspace/movies?${query}`),
          mediaFetch(`/api/v1/kidspace/books?${query}`).catch(() => null),
        ]);
        if (!moviesRes.ok) throw new Error(`movies ${moviesRes.status}`);
        const data = await moviesRes.json();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const videos: LibraryVideo[] = (data.movies || []).map((m: any) => ({
          id: m.id,
          title: m.title,
          thumbnail: m.poster_url || '',
          duration: m.duration_minutes ? `${m.duration_minutes} min` : undefined,
          description: m.description || '',
        }));
        let books: LibraryBook[] = [];
        if (booksRes?.ok) {
          const bookData = await booksRes.json();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          books = (bookData.books || []).map((b: any) => ({
            id: b.id,
            title: b.title,
            cover: b.cover_url || '',
            pages: b.page_count || undefined,
            author: b.author_name || '',
          }));
        }
        if (!cancelled) {
          setApiVideos(videos);
          setApiBooks(books);
        }
      } catch (err) {
        console.error('[Watch Together] library load failed:', err);
        if (!cancelled) {
          setApiVideos([]);
          setApiBooks([]);
        }
      } finally {
        if (!cancelled) setVideosLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, sessionId]);

  if (!isOpen) return null;

  const handleVideoSelect = (video: LibraryVideo) => {
    onSelect({ kind: 'movie', id: video.id, title: video.title });
  };

  const handleStorybookSelect = (book: LibraryBook) => {
    onSelect({ kind: 'book', id: book.id, title: book.title });
  };

  const handleImageError = (id: string) => {
    setImageErrors(prev => new Set(prev).add(id));
  };

  // Filter content based on search
  const filteredVideos = apiVideos.filter(v =>
    v.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredStorybooks = apiBooks.filter(b =>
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
        </div>

        {/* Search (for videos and storybooks) */}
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
        </div>
      </div>
    </div>
  );
}
