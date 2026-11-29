'use client';

import { useEffect, useState, useCallback } from 'react';
import { getAccessToken } from '@/lib/api';
import {
  Film, BookOpen, Users2, Tag, Plus, Loader2, Trash2, Edit3,
  X, RefreshCw, CheckCircle, AlertTriangle, Star, Upload,
  Eye, EyeOff, Trophy, Clock, BookOpenCheck,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

type Tab = 'movies' | 'books' | 'authors';

// Preset genres — no custom creation needed
const MOVIE_GENRES = [
  { value: 'commonground_originals', label: '🌟 CommonGround Originals' },
  { value: 'comedy', label: '😂 Comedy' },
  { value: 'adventure', label: '🚀 Adventure' },
  { value: 'educational', label: '🎓 Educational' },
  { value: 'animation', label: '✨ Animation' },
  { value: 'action', label: '⚡ Action' },
  { value: 'family', label: '👨‍👩‍👧‍👦 Family' },
];

const BOOK_GENRES = [
  { value: 'fiction', label: '📚 Stories' },
  { value: 'educational', label: '🔬 Learn' },
  { value: 'fantasy', label: '🦄 Fantasy' },
  { value: 'adventure', label: '🗺️ Adventure' },
];

interface Movie {
  id: string;
  title: string;
  description: string;
  duration: number;
  age_range_min: number;
  age_range_max: number;
  genre_id: string;
  genre_name?: string;
  trailer_url: string;
  video_url: string;
  poster_url: string;
  is_featured: boolean;
  is_visible: boolean;
  view_count: number;
  total_minutes_watched: number;
  created_at: string;
}

interface Book {
  id: string;
  title: string;
  description: string;
  author_id: string;
  author_name?: string;
  page_count: number;
  age_range_min: number;
  age_range_max: number;
  genre_id: string;
  genre_name?: string;
  pdf_url: string;
  cover_url: string;
  is_featured: boolean;
  is_visible: boolean;
  read_count: number;
  total_pages_turned: number;
  created_at: string;
}

interface Author {
  id: string;
  name: string;
  bio: string;
  photo_url: string;
  showcase_book_id: string;
  is_featured: boolean;
  created_at: string;
}

interface Genre {
  id: string;
  name: string;
  emoji: string;
  description: string;
  movie_count: number;
  book_count: number;
  created_at: string;
}

const TABS: { key: Tab; label: string; icon: React.ElementType }[] = [
  { key: 'movies', label: 'Movies', icon: Film },
  { key: 'books', label: 'Books', icon: BookOpen },
  { key: 'authors', label: 'Authors', icon: Users2 },
];

export default function MediaLibraryPage() {
  const [activeTab, setActiveTab] = useState<Tab>('movies');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Data
  const [movies, setMovies] = useState<Movie[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);

  // Modals
  const [showMovieModal, setShowMovieModal] = useState(false);
  const [showBookModal, setShowBookModal] = useState(false);
  const [showAuthorModal, setShowAuthorModal] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [editingAuthor, setEditingAuthor] = useState<Author | null>(null);
  const [saving, setSaving] = useState(false);

  // Inline genre editing
  const [newGenreName, setNewGenreName] = useState('');
  const [newGenreEmoji, setNewGenreEmoji] = useState('');
  const [newGenreDesc, setNewGenreDesc] = useState('');
  const [addingGenre, setAddingGenre] = useState(false);

  // Movie form
  const [movieTitle, setMovieTitle] = useState('');
  const [movieDesc, setMovieDesc] = useState('');
  const [movieDuration, setMovieDuration] = useState('');
  const [movieAgeMin, setMovieAgeMin] = useState('3');
  const [movieAgeMax, setMovieAgeMax] = useState('12');
  const [movieGenreId, setMovieGenreId] = useState('');
  const [movieTrailerUrl, setMovieTrailerUrl] = useState('');
  const [movieFeatured, setMovieFeatured] = useState(false);
  const [movieVisible, setMovieVisible] = useState(true);
  const [movieVideoFile, setMovieVideoFile] = useState<File | null>(null);
  const [moviePosterFile, setMoviePosterFile] = useState<File | null>(null);

  // Book form
  const [bookTitle, setBookTitle] = useState('');
  const [bookDesc, setBookDesc] = useState('');
  const [bookAuthorId, setBookAuthorId] = useState('');
  const [bookPageCount, setBookPageCount] = useState('');
  const [bookAgeMin, setBookAgeMin] = useState('3');
  const [bookAgeMax, setBookAgeMax] = useState('12');
  const [bookGenreId, setBookGenreId] = useState('');
  const [bookFeatured, setBookFeatured] = useState(false);
  const [bookVisible, setBookVisible] = useState(true);
  const [bookPdfFile, setBookPdfFile] = useState<File | null>(null);
  const [bookCoverFile, setBookCoverFile] = useState<File | null>(null);

  // Author form
  const [authorName, setAuthorName] = useState('');
  const [authorBio, setAuthorBio] = useState('');
  const [authorShowcaseBookId, setAuthorShowcaseBookId] = useState('');
  const [authorFeatured, setAuthorFeatured] = useState(false);
  const [authorPhotoFile, setAuthorPhotoFile] = useState<File | null>(null);

  const getToken = () => getAccessToken() || '';

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(''), 4000);
  };

  const fetchData = useCallback(async () => {
    try {
      setError('');
      const headers = { Authorization: `Bearer ${getToken()}` };

      const [moviesRes, booksRes, authorsRes, genresRes] = await Promise.all([
        fetch(`${API_BASE}/api/v1/kidspace/admin/movies`, { headers }),
        fetch(`${API_BASE}/api/v1/kidspace/admin/books`, { headers }),
        fetch(`${API_BASE}/api/v1/kidspace/admin/authors`, { headers }),
        fetch(`${API_BASE}/api/v1/kidspace/admin/genres`, { headers }),
      ]);

      if (moviesRes.ok) { const d = await moviesRes.json(); setMovies(Array.isArray(d) ? d : d.movies || []); }
      if (booksRes.ok) { const d = await booksRes.json(); setBooks(Array.isArray(d) ? d : d.books || []); }
      if (authorsRes.ok) { const d = await authorsRes.json(); setAuthors(Array.isArray(d) ? d : d.authors || []); }
      if (genresRes.ok) { const d = await genresRes.json(); setGenres(Array.isArray(d) ? d : d.genres || []); }
    } catch (err) {
      console.error('Failed to load media data:', err);
      setError('We couldn’t load media data. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount/refetch; the loader only sets state after its first await
    fetchData();
  }, [fetchData]);

  // ---- Movie handlers ----
  const resetMovieForm = () => {
    setMovieTitle(''); setMovieDesc(''); setMovieDuration(''); setMovieAgeMin('3'); setMovieAgeMax('12');
    setMovieGenreId(''); setMovieTrailerUrl(''); setMovieFeatured(false); setMovieVisible(true);
    setMovieVideoFile(null); setMoviePosterFile(null); setEditingMovie(null);
  };

  const openMovieCreate = () => { resetMovieForm(); setShowMovieModal(true); };

  const openMovieEdit = (m: Movie) => {
    setEditingMovie(m); setMovieTitle(m.title); setMovieDesc(m.description || '');
    setMovieDuration(String(m.duration || '')); setMovieAgeMin(String(m.age_range_min || 3));
    setMovieAgeMax(String(m.age_range_max || 12)); setMovieGenreId(m.genre_id || '');
    setMovieTrailerUrl(m.trailer_url || ''); setMovieFeatured(m.is_featured);
    setMovieVisible(m.is_visible); setMovieVideoFile(null); setMoviePosterFile(null);
    setShowMovieModal(true);
  };

  const handleSaveMovie = async () => {
    try {
      setSaving(true);
      const formData = new FormData();
      formData.append('title', movieTitle);
      formData.append('description', movieDesc);
      formData.append('duration_minutes', movieDuration);
      formData.append('age_min', movieAgeMin);
      formData.append('age_max', movieAgeMax);
      // Skip genre_id (FK can fail if genres not seeded) — send genre_name instead
      if (movieGenreId) formData.append('genre_name', movieGenreId);
      formData.append('trailer_url', movieTrailerUrl);
      formData.append('is_featured', String(movieFeatured));
      formData.append('is_visible', String(movieVisible));
      if (movieVideoFile) formData.append('video', movieVideoFile);
      if (moviePosterFile) formData.append('poster', moviePosterFile);

      const url = editingMovie
        ? `${API_BASE}/api/v1/kidspace/admin/movies/${editingMovie.id}`
        : `${API_BASE}/api/v1/kidspace/admin/movies`;

      const res = await fetch(url, {
        method: editingMovie ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: formData,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error(`[SuperAdmin] Movie save failed (${res.status}):`, errBody);
        throw new Error(`Failed to save movie (${res.status}): ${errBody.slice(0, 200)}`);
      }
      const saved = await res.json();
      console.log('[SuperAdmin] Movie saved:', { id: saved.id, video_url: saved.video_url, poster_url: saved.poster_url });
      if (!saved.video_url && movieVideoFile) console.warn('[SuperAdmin] ⚠️ Video file was attached but video_url is null — upload may have failed');
      if (!saved.poster_url && moviePosterFile) console.warn('[SuperAdmin] ⚠️ Poster file was attached but poster_url is null — upload may have failed');
      setShowMovieModal(false); resetMovieForm();
      showSuccess(editingMovie ? 'Movie updated' : 'Movie added');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) {
      console.error('Save movie failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMovie = async (id: string) => {
    if (!confirm('Delete this movie?')) return;
    try {
      await fetch(`${API_BASE}/api/v1/kidspace/admin/movies/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` },
      });
      showSuccess('Movie deleted');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) { console.error('Delete movie failed:', err); }
  };

  // ---- Book handlers ----
  const resetBookForm = () => {
    setBookTitle(''); setBookDesc(''); setBookAuthorId(''); setBookPageCount('');
    setBookAgeMin('3'); setBookAgeMax('12'); setBookGenreId('');
    setBookFeatured(false); setBookVisible(true);
    setBookPdfFile(null); setBookCoverFile(null); setEditingBook(null);
  };

  const openBookCreate = () => { resetBookForm(); setShowBookModal(true); };

  const openBookEdit = (b: Book) => {
    setEditingBook(b); setBookTitle(b.title); setBookDesc(b.description || '');
    setBookAuthorId(b.author_id || ''); setBookPageCount(String(b.page_count || ''));
    setBookAgeMin(String(b.age_range_min || 3)); setBookAgeMax(String(b.age_range_max || 12));
    setBookGenreId(b.genre_id || ''); setBookFeatured(b.is_featured); setBookVisible(b.is_visible);
    setBookPdfFile(null); setBookCoverFile(null); setShowBookModal(true);
  };

  const handleSaveBook = async () => {
    try {
      setSaving(true);
      const formData = new FormData();
      formData.append('title', bookTitle);
      formData.append('description', bookDesc);
      if (bookAuthorId) formData.append('author_id', bookAuthorId);
      formData.append('page_count', bookPageCount);
      formData.append('age_min', bookAgeMin);
      formData.append('age_max', bookAgeMax);
      // Skip genre_id FK — send genre_name instead
      if (bookGenreId) formData.append('genre_name', bookGenreId);
      formData.append('is_featured', String(bookFeatured));
      formData.append('is_visible', String(bookVisible));
      if (bookPdfFile) formData.append('pdf', bookPdfFile);
      if (bookCoverFile) formData.append('cover', bookCoverFile);

      const url = editingBook
        ? `${API_BASE}/api/v1/kidspace/admin/books/${editingBook.id}`
        : `${API_BASE}/api/v1/kidspace/admin/books`;

      const res = await fetch(url, {
        method: editingBook ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: formData,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error(`[SuperAdmin] Book save failed (${res.status}):`, errBody);
        throw new Error(`Failed to save book (${res.status}): ${errBody.slice(0, 200)}`);
      }
      const saved = await res.json();
      console.log('[SuperAdmin] Book saved:', { id: saved.id, pdf_url: saved.pdf_url, cover_url: saved.cover_url });
      if (!saved.pdf_url && bookPdfFile) console.warn('[SuperAdmin] ⚠️ PDF file was attached but pdf_url is null — upload may have failed');
      if (!saved.cover_url && bookCoverFile) console.warn('[SuperAdmin] ⚠️ Cover file was attached but cover_url is null — upload may have failed');
      setShowBookModal(false); resetBookForm();
      showSuccess(editingBook ? 'Book updated' : 'Book added');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) {
      console.error('[SuperAdmin] Save book failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBook = async (id: string) => {
    if (!confirm('Delete this book?')) return;
    try {
      await fetch(`${API_BASE}/api/v1/kidspace/admin/books/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` },
      });
      showSuccess('Book deleted');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) { console.error('Delete book failed:', err); }
  };

  // ---- Author handlers ----
  const resetAuthorForm = () => {
    setAuthorName(''); setAuthorBio(''); setAuthorShowcaseBookId('');
    setAuthorFeatured(false); setAuthorPhotoFile(null); setEditingAuthor(null);
  };

  const openAuthorCreate = () => { resetAuthorForm(); setShowAuthorModal(true); };

  const openAuthorEdit = (a: Author) => {
    setEditingAuthor(a); setAuthorName(a.name); setAuthorBio(a.bio || '');
    setAuthorShowcaseBookId(a.showcase_book_id || ''); setAuthorFeatured(a.is_featured);
    setAuthorPhotoFile(null); setShowAuthorModal(true);
  };

  const handleSaveAuthor = async () => {
    try {
      setSaving(true);
      const formData = new FormData();
      formData.append('name', authorName);
      formData.append('bio', authorBio);
      if (authorShowcaseBookId) formData.append('showcase_book_id', authorShowcaseBookId);
      formData.append('is_featured', String(authorFeatured));
      if (authorPhotoFile) formData.append('photo', authorPhotoFile);

      const url = editingAuthor
        ? `${API_BASE}/api/v1/kidspace/admin/authors/${editingAuthor.id}`
        : `${API_BASE}/api/v1/kidspace/admin/authors`;

      const res = await fetch(url, {
        method: editingAuthor ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: formData,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error(`[SuperAdmin] Author save failed (${res.status}):`, errBody);
        throw new Error(`Failed to save author (${res.status}): ${errBody.slice(0, 200)}`);
      }
      const saved = await res.json();
      console.log('[SuperAdmin] Author saved:', { id: saved.id, photo_url: saved.photo_url });
      if (!saved.photo_url && authorPhotoFile) console.warn('[SuperAdmin] ⚠️ Photo was attached but photo_url is null');
      setShowAuthorModal(false); resetAuthorForm();
      showSuccess(editingAuthor ? 'Author updated' : 'Author added');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) {
      console.error('[SuperAdmin] Save author failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAuthor = async (id: string) => {
    if (!confirm('Delete this author?')) return;
    try {
      await fetch(`${API_BASE}/api/v1/kidspace/admin/authors/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` },
      });
      showSuccess('Author deleted');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) { console.error('Delete author failed:', err); }
  };

  // ---- Genre handlers ----
  const handleAddGenre = async () => {
    if (!newGenreName.trim()) return;
    try {
      setAddingGenre(true);
      const res = await fetch(`${API_BASE}/api/v1/kidspace/admin/genres`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ name: newGenreName, emoji: newGenreEmoji || '🎬', description: newGenreDesc }),
      });
      if (!res.ok) throw new Error('We couldn’t add genre. Try again.');
      setNewGenreName(''); setNewGenreEmoji(''); setNewGenreDesc('');
      showSuccess('Genre added');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) {
      console.error('Add genre failed:', err);
    } finally {
      setAddingGenre(false);
    }
  };

  const handleDeleteGenre = async (id: string) => {
    if (!confirm('Delete this genre?')) return;
    try {
      await fetch(`${API_BASE}/api/v1/kidspace/admin/genres/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` },
      });
      showSuccess('Genre deleted');
      await (() => { setLoading(true); return fetchData(); })();
    } catch (err) { console.error('Delete genre failed:', err); }
  };

  // Find top items for badges
  const topMovie = movies.length > 0 ? movies.reduce((max, m) => m.view_count > max.view_count ? m : max, movies[0]) : null;
  const topBook = books.length > 0 ? books.reduce((max, b) => b.read_count > max.read_count ? b : max, books[0]) : null;

  const inputCls = "w-full px-3 py-2 bg-cg-slate/20 border border-zinc-700/60 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50";
  const labelCls = "text-xs text-muted-foreground uppercase tracking-wider font-medium block mb-1.5";

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Media Library</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Manage KidSpace movies, books, authors & genres</p>
        </div>
        <button type="button" aria-label="Refresh"
          onClick={() => { setLoading(true); fetchData(); }}
          disabled={loading}
          className="p-2 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-muted hover:text-white transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {successMessage && (
        <div className="bg-emerald-500/10 border border-cg-sage/20 rounded-xl px-4 py-3 flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" aria-hidden="true" />
          <span className="text-sm text-emerald-300">{successMessage}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" aria-hidden="true" />
          <span className="text-sm text-red-300">{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-1">
        {TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-2 flex-1 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
              activeTab === tab.key
                ? 'bg-cg-sage/15 text-cg-sage-light shadow-sm'
                : 'text-cg-slate-muted hover:bg-cg-slate/20 hover:text-white'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-4 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="animate-pulse bg-cg-slate/20 rounded-lg h-32" />
          ))}
        </div>
      ) : (
        <>
          {/* ============ MOVIES TAB ============ */}
          {activeTab === 'movies' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button onClick={openMovieCreate} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors">
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add Movie
                </button>
              </div>

              {movies.length === 0 ? (
                <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl py-16 text-center">
                  <Film className="w-10 h-10 text-[#3A5A6A] mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">No movies yet</p>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {movies.map(movie => (
                    <div key={movie.id} className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden group">
                      <div className="relative aspect-[2/3] bg-cg-slate/15">
                        {movie.poster_url ? (
                          <img src={movie.poster_url} alt={movie.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Film className="w-10 h-10 text-[#3A5A6A]" aria-hidden="true" />
                          </div>
                        )}
                        {topMovie && topMovie.id === movie.id && topMovie.view_count > 0 && (
                          <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/90 text-xs font-bold text-black">
                            <Trophy className="w-3 h-3" aria-hidden="true" /> Most Played
                          </div>
                        )}
                        <div className="absolute top-2 right-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button aria-label="Edit" onClick={() => openMovieEdit(movie)} className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80 transition-colors">
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button aria-label="Delete" onClick={() => handleDeleteMovie(movie.id)} className="p-1.5 rounded-lg bg-black/60 text-red-400 hover:bg-black/80 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="p-3 space-y-1.5">
                        <h3 className="text-sm font-medium text-white line-clamp-1">{movie.title}</h3>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" />{movie.duration}m</span>
                          <span className="flex items-center gap-1"><Eye className="w-3 h-3" aria-hidden="true" />{movie.view_count}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-cg-slate-strong">
                          <span>{movie.total_minutes_watched} min watched</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============ BOOKS TAB ============ */}
          {activeTab === 'books' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button onClick={openBookCreate} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors">
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add Book
                </button>
              </div>

              {books.length === 0 ? (
                <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl py-16 text-center">
                  <BookOpen className="w-10 h-10 text-[#3A5A6A] mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">No books yet</p>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {books.map(book => (
                    <div key={book.id} className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden group">
                      <div className="relative aspect-[2/3] bg-cg-slate/15">
                        {book.cover_url ? (
                          <img src={book.cover_url} alt={book.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <BookOpen className="w-10 h-10 text-[#3A5A6A]" aria-hidden="true" />
                          </div>
                        )}
                        {topBook && topBook.id === book.id && topBook.read_count > 0 && (
                          <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/90 text-xs font-bold text-black">
                            <Trophy className="w-3 h-3" aria-hidden="true" /> Most Read
                          </div>
                        )}
                        <div className="absolute top-2 right-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button aria-label="Edit" onClick={() => openBookEdit(book)} className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80 transition-colors">
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button aria-label="Delete" onClick={() => handleDeleteBook(book.id)} className="p-1.5 rounded-lg bg-black/60 text-red-400 hover:bg-black/80 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="p-3 space-y-1.5">
                        <h3 className="text-sm font-medium text-white line-clamp-1">{book.title}</h3>
                        <p className="text-xs text-muted-foreground">{book.author_name || 'Unknown author'}</p>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><BookOpenCheck className="w-3 h-3" aria-hidden="true" />{book.read_count} reads</span>
                          <span>{book.total_pages_turned} pages</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============ AUTHORS TAB ============ */}
          {activeTab === 'authors' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button onClick={openAuthorCreate} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors">
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add Author
                </button>
              </div>

              {authors.length === 0 ? (
                <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl py-16 text-center">
                  <Users2 className="w-10 h-10 text-[#3A5A6A] mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">No authors yet</p>
                </div>
              ) : (
                <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl divide-y divide-zinc-800/40">
                  {authors.map(author => (
                    <div key={author.id} className="flex items-center gap-4 px-5 py-4 hover:bg-cg-slate/10 transition-colors">
                      <div className="w-12 h-12 rounded-full bg-cg-slate/20 flex-shrink-0 overflow-hidden">
                        {author.photo_url ? (
                          <img src={author.photo_url} alt={author.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-cg-slate-strong text-lg font-bold">
                            {author.name.charAt(0)}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-white">{author.name}</span>
                          {author.is_featured && (
                            <span className="flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">
                              <Star className="w-3 h-3" aria-hidden="true" /> Featured
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{author.bio || 'No bio'}</p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button aria-label="Edit" onClick={() => openAuthorEdit(author)} className="p-1.5 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-cg-slate-tint transition-colors">
                          <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button aria-label="Delete" onClick={() => handleDeleteAuthor(author.id)} className="p-1.5 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-red-400 transition-colors">
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Genres tab removed — using preset genres */}
        </>
      )}

      {/* ============ MOVIE MODAL ============ */}
      {showMovieModal && (
        <Dialog open onOpenChange={(open) => { if (!open) { setShowMovieModal(false); resetMovieForm(); } }}>
<DialogContent className="w-full max-w-2xl bg-zinc-900 border border-cg-slate/20 rounded-xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold text-white">{editingMovie ? 'Edit Movie' : 'Add Movie'}</DialogTitle>
<DialogDescription className="sr-only">Movie details shown in the KidSpace library.</DialogDescription>
              
            </div>

            <div className="space-y-3">
              <div><label className={labelCls}>Title</label><input aria-label="Title" value={movieTitle} onChange={e => setMovieTitle(e.target.value)} placeholder="Movie title" className={inputCls} /></div>
              <div><label className={labelCls}>Description</label><textarea aria-label="Description" value={movieDesc} onChange={e => setMovieDesc(e.target.value)} placeholder="Movie description" rows={3} className={`${inputCls} resize-y`} /></div>
              <div className="grid grid-cols-3 gap-3">
                <div><label className={labelCls}>Duration (min)</label><input aria-label="Duration (min)" type="number" value={movieDuration} onChange={e => setMovieDuration(e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Age Min</label><input aria-label="Age Min" type="number" value={movieAgeMin} onChange={e => setMovieAgeMin(e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Age Max</label><input aria-label="Age Max" type="number" value={movieAgeMax} onChange={e => setMovieAgeMax(e.target.value)} className={inputCls} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Genre</label>
                  <select aria-label="Genre" value={movieGenreId} onChange={e => setMovieGenreId(e.target.value)} className={inputCls}>
                    <option value="">Select genre...</option>
                    {MOVIE_GENRES.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
                  </select>
                </div>
                <div><label className={labelCls}>Trailer URL</label><input aria-label="Trailer URL" value={movieTrailerUrl} onChange={e => setMovieTrailerUrl(e.target.value)} placeholder="https://" className={inputCls} /></div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Video File (.mp4)</label>
                  <label className="flex items-center gap-2 px-3 py-2.5 bg-cg-slate/20 border border-zinc-700/60 rounded-lg cursor-pointer hover:border-zinc-600/60 transition-colors">
                    <Upload className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-cg-slate-muted truncate">{movieVideoFile ? movieVideoFile.name : 'Choose video...'}</span>
                    <input type="file" accept="video/mp4" className="hidden" onChange={e => setMovieVideoFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
                <div>
                  <label className={labelCls}>Poster Image</label>
                  <label className="flex items-center gap-2 px-3 py-2.5 bg-cg-slate/20 border border-zinc-700/60 rounded-lg cursor-pointer hover:border-zinc-600/60 transition-colors">
                    <Upload className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-cg-slate-muted truncate">{moviePosterFile ? moviePosterFile.name : 'Choose image...'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={e => setMoviePosterFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={movieFeatured} onChange={e => setMovieFeatured(e.target.checked)} className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500/30" />
                  <span className="text-sm text-cg-slate-tint">Featured</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={movieVisible} onChange={e => setMovieVisible(e.target.checked)} className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500/30" />
                  <span className="text-sm text-cg-slate-tint">Visible</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-cg-slate/20">
              <button onClick={() => { setShowMovieModal(false); resetMovieForm(); }} className="px-4 py-2 rounded-lg text-sm text-cg-slate-muted hover:text-white hover:bg-cg-slate/20 transition-colors">Cancel</button>
              <button onClick={handleSaveMovie} disabled={saving || !movieTitle.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle className="w-4 h-4" aria-hidden="true" />}
                {editingMovie ? 'Update Movie' : 'Add Movie'}
              </button>
            </div>
          </DialogContent>
</Dialog>
      )}

      {/* ============ BOOK MODAL ============ */}
      {showBookModal && (
        <Dialog open onOpenChange={(open) => { if (!open) { setShowBookModal(false); resetBookForm(); } }}>
<DialogContent className="w-full max-w-2xl bg-zinc-900 border border-cg-slate/20 rounded-xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold text-white">{editingBook ? 'Edit Book' : 'Add Book'}</DialogTitle>
<DialogDescription className="sr-only">Book details shown in the KidSpace library.</DialogDescription>
              
            </div>

            <div className="space-y-3">
              <div><label className={labelCls}>Title</label><input aria-label="Title" value={bookTitle} onChange={e => setBookTitle(e.target.value)} placeholder="Book title" className={inputCls} /></div>
              <div>
                <label className={labelCls}>Author</label>
                <select aria-label="Author" value={bookAuthorId} onChange={e => setBookAuthorId(e.target.value)} className={inputCls}>
                  <option value="">Select author...</option>
                  {authors.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div><label className={labelCls}>Description</label><textarea aria-label="Description" value={bookDesc} onChange={e => setBookDesc(e.target.value)} placeholder="Book description" rows={3} className={`${inputCls} resize-y`} /></div>
              <div className="grid grid-cols-3 gap-3">
                <div><label className={labelCls}>Page Count</label><input aria-label="Page Count" type="number" value={bookPageCount} onChange={e => setBookPageCount(e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Age Min</label><input aria-label="Age Min" type="number" value={bookAgeMin} onChange={e => setBookAgeMin(e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Age Max</label><input aria-label="Age Max" type="number" value={bookAgeMax} onChange={e => setBookAgeMax(e.target.value)} className={inputCls} /></div>
              </div>
              <div>
                <label className={labelCls}>Genre</label>
                <select aria-label="Genre" value={bookGenreId} onChange={e => setBookGenreId(e.target.value)} className={inputCls}>
                  <option value="">Select genre...</option>
                  {BOOK_GENRES.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>PDF File</label>
                  <label className="flex items-center gap-2 px-3 py-2.5 bg-cg-slate/20 border border-zinc-700/60 rounded-lg cursor-pointer hover:border-zinc-600/60 transition-colors">
                    <Upload className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-cg-slate-muted truncate">{bookPdfFile ? bookPdfFile.name : 'Choose PDF...'}</span>
                    <input type="file" accept=".pdf" className="hidden" onChange={e => setBookPdfFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
                <div>
                  <label className={labelCls}>Cover Image</label>
                  <label className="flex items-center gap-2 px-3 py-2.5 bg-cg-slate/20 border border-zinc-700/60 rounded-lg cursor-pointer hover:border-zinc-600/60 transition-colors">
                    <Upload className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-cg-slate-muted truncate">{bookCoverFile ? bookCoverFile.name : 'Choose image...'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={e => setBookCoverFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={bookFeatured} onChange={e => setBookFeatured(e.target.checked)} className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500/30" />
                  <span className="text-sm text-cg-slate-tint">Featured</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={bookVisible} onChange={e => setBookVisible(e.target.checked)} className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500/30" />
                  <span className="text-sm text-cg-slate-tint">Visible</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-cg-slate/20">
              <button onClick={() => { setShowBookModal(false); resetBookForm(); }} className="px-4 py-2 rounded-lg text-sm text-cg-slate-muted hover:text-white hover:bg-cg-slate/20 transition-colors">Cancel</button>
              <button onClick={handleSaveBook} disabled={saving || !bookTitle.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle className="w-4 h-4" aria-hidden="true" />}
                {editingBook ? 'Update Book' : 'Add Book'}
              </button>
            </div>
          </DialogContent>
</Dialog>
      )}

      {/* ============ AUTHOR MODAL ============ */}
      {showAuthorModal && (
        <Dialog open onOpenChange={(open) => { if (!open) { setShowAuthorModal(false); resetAuthorForm(); } }}>
<DialogContent className="w-full max-w-lg bg-zinc-900 border border-cg-slate/20 rounded-xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold text-white">{editingAuthor ? 'Edit Author' : 'Add Author'}</DialogTitle>
<DialogDescription className="sr-only">Author details for books in the KidSpace library.</DialogDescription>
              
            </div>

            <div className="space-y-3">
              <div><label className={labelCls}>Name</label><input aria-label="Name" value={authorName} onChange={e => setAuthorName(e.target.value)} placeholder="Author name" className={inputCls} /></div>
              <div><label className={labelCls}>Bio</label><textarea aria-label="Bio" value={authorBio} onChange={e => setAuthorBio(e.target.value)} placeholder="Author bio" rows={4} className={`${inputCls} resize-y`} /></div>
              <div>
                <label className={labelCls}>Photo</label>
                <label className="flex items-center gap-2 px-3 py-2.5 bg-cg-slate/20 border border-zinc-700/60 rounded-lg cursor-pointer hover:border-zinc-600/60 transition-colors">
                  <Upload className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                  <span className="text-sm text-cg-slate-muted truncate">{authorPhotoFile ? authorPhotoFile.name : 'Choose photo...'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={e => setAuthorPhotoFile(e.target.files?.[0] || null)} />
                </label>
              </div>
              <div>
                <label className={labelCls}>Showcase Book</label>
                <select aria-label="Showcase Book" value={authorShowcaseBookId} onChange={e => setAuthorShowcaseBookId(e.target.value)} className={inputCls}>
                  <option value="">Select book...</option>
                  {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={authorFeatured} onChange={e => setAuthorFeatured(e.target.checked)} className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-violet-500 focus:ring-violet-500/30" />
                <span className="text-sm text-cg-slate-tint">Featured Author</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-cg-slate/20">
              <button onClick={() => { setShowAuthorModal(false); resetAuthorForm(); }} className="px-4 py-2 rounded-lg text-sm text-cg-slate-muted hover:text-white hover:bg-cg-slate/20 transition-colors">Cancel</button>
              <button onClick={handleSaveAuthor} disabled={saving || !authorName.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle className="w-4 h-4" aria-hidden="true" />}
                {editingAuthor ? 'Update Author' : 'Add Author'}
              </button>
            </div>
          </DialogContent>
</Dialog>
      )}
    </div>
  );
}
