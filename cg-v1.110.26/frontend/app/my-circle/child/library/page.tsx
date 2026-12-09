'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { StreamingBookCard } from '@/components/kidcoms/streaming-book-card';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { AuthorAvatar } from '@/components/kidcoms/author-avatar';
import { HorizontalScrollRow } from '@/components/kidcoms/horizontal-scroll-row';
import { theaterContent, BookCategory, bookCategories, BOOK_COVER_PLACEHOLDER } from '@/lib/theater-content';
import { BookOpen, BookMarked, Search, Trophy, Target, Zap, PenLine } from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
import { ARIAHelper } from '@/components/kidcoms/aria-helper';
import { KidSpaceHeader } from '@/components/kidcoms/kidspace-header';
import { BookDetailModal } from '@/components/kidcoms/book-detail-modal';
import { TogetherCallPicker } from '@/components/kidcoms/together-call-picker';
import type { StorybookContent } from '@/lib/theater-content';

import { getReadingProgress, getReadingStats, getCurrentlyReading, type ReadingProgress, type ReadingStats } from '@/lib/reading-progress';
import { kidspaceFetch } from '@/lib/kidspace-fetch';
import { useChildUser } from '@/hooks/use-child-user';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

// Flat role fills (the "from-/to-" pair keeps older gradient-based callers flat too)
const AVATAR_COLORS = [
  'from-kid-go to-kid-go bg-kid-go',
  'from-kid-info to-kid-info bg-kid-info',
  'from-kid-warm to-kid-warm bg-kid-warm',
];

// Derive unique authors from books
function getAuthors(books: typeof theaterContent.storybooks) {
  // Hardcoded popular authors as requested
  return [
    {
      name: 'Ayanna S Clark',
      avatar: '/kidsComms/posters/authors/ayaanasclark.jpg',
      bookCount: books.filter(b => b.author?.includes('Ayanna')).length || 1
    },
    {
      name: 'Alice Fayes',
      avatar: '/kidsComms/posters/authors/alicefayes.jpg',
      bookCount: 1
    },
    {
      name: 'Trevor Smith',
      avatar: '/kidsComms/posters/authors/trevorsmith.jpg',
      bookCount: 1
    }
  ];
}

/** A book as the KidSpace API returns it. */
interface ApiBook {
  id: string;
  title: string;
  pdf_url?: string | null;
  cover_url?: string | null;
  page_count?: number | null;
  author_name?: string | null;
  author?: { name?: string | null } | null;
  genre_name?: string | null;
  age_min?: number | null;
  age_max?: number | null;
}

const EMPTY_STATS: ReadingStats = { booksRead: 0, booksCompleted: 0, pagesRead: 0, streak: 0, lastReadDate: null };
const NO_BOOKS_IN_PROGRESS: ReadingProgress[] = [];

export default function LibraryPage() {
  const router = useRouter();
  // Read from storage during render; no session or a bad profile → back to sign in.
  const userData = useChildUser<ChildUserData>();
  const isLoading = !userData;
  const [selectedCategory, setSelectedCategory] = useState<BookCategory | 'all' | 'reading'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBook, setSelectedBook] = useState<StorybookContent | null>(null);
  const [readTogetherBook, setReadTogetherBook] = useState<StorybookContent | null>(null);
  // Reading history lives in this device's storage: read it once the child is known.
  const { stats, currentlyReading } = useMemo(
    () => (userData
      ? { stats: getReadingStats(), currentlyReading: getCurrentlyReading() }
      : { stats: EMPTY_STATS, currentlyReading: NO_BOOKS_IN_PROGRESS }),
    [userData],
  );
  const [allBooks, setAllBooks] = useState<StorybookContent[]>([]);
  // Per-book progress for the cards, from this device's reading history, once
  // the child is known and the books have arrived.
  const progressMap = useMemo<Record<string, ReadingProgress | null>>(
    () => (userData ? Object.fromEntries(allBooks.map((b) => [b.id, getReadingProgress(b.id)])) : {}),
    [userData, allBooks],
  );
  const [apiAuthors, setApiAuthors] = useState<{name: string; avatar: string; bookCount: number}[]>([]);


  // Books and the featured author come from the KidSpace API.
  useEffect(() => {
    async function fetchApiContent() {
      try {
        const [booksRes, authorsRes] = await Promise.all([
          kidspaceFetch(`${API_BASE}/api/v1/kidspace/books?limit=200`).catch(() => null),
          kidspaceFetch(`${API_BASE}/api/v1/kidspace/authors/featured`).catch(() => null),
        ]);

        if (booksRes?.ok) {
          const data = await booksRes.json();
          const items = data.books || data || [];
          const catMap: Record<string, BookCategory> = {
            stories: 'fiction', learn: 'educational', fiction: 'fiction', educational: 'educational', fantasy: 'fantasy', adventure: 'adventure',
          };
          const apiBooks: StorybookContent[] = items.map((b: ApiBook) => ({
            id: b.id,
            title: b.title,
            url: b.pdf_url || '',
            cover: b.cover_url || BOOK_COVER_PLACEHOLDER,
            pages: b.page_count || 0,
            author: b.author_name || b.author?.name || '',
            category: catMap[(b.genre_name || 'fiction').toLowerCase()] || 'fiction',
            ageRange: b.age_min && b.age_max ? `${b.age_min}-${b.age_max}` : '3-12',
          }));
          setAllBooks(apiBooks);
        }

        if (authorsRes?.ok) {
          const author = await authorsRes.json();
          if (author?.name) {
            setApiAuthors([{
              name: author.name,
              avatar: author.photo_url || '',
              bookCount: author.books?.length || 1,
            }]);
          }
        }
      } catch (err) {
        console.error("[KidSpace Library] API fetch failed:", err);
      }
    }
    fetchApiContent();
  }, []);

  const books = allBooks;
  const authors = apiAuthors;

  const filteredBooks = books.filter(book => {
    if (selectedCategory === 'reading') {
      if (!currentlyReading.find(p => p.bookId === book.id)) return false;
    } else if (selectedCategory !== 'all' && book.category !== selectedCategory) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return book.title.toLowerCase().includes(q) || book.author?.toLowerCase().includes(q);
    }
    return true;
  });

  const userInitial = userData?.childName?.charAt(0).toUpperCase() || 'K';
  const avatarGradient = AVATAR_COLORS[(userData?.childName?.length || 0) % AVATAR_COLORS.length];

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-center" role="status">
          <div className="w-16 h-16 border-4 border-kid-warm border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <div className="text-xl font-bold text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            Getting your books…
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 bg-kid-cream">
      {/* Header */}
      <KidSpaceHeader
        title="Library"
        subtitle={`${books.length} books to explore`}
        userInitial={userInitial}
        avatarGradient={avatarGradient}
      >
        {/* Search Bar */}
        <div className="px-4 pb-2">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-kid-muted" aria-hidden="true" />
            <input
              type="text"
              placeholder="Find a book or author"
              aria-label="Find a book or author"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 rounded-kid text-lg bg-kid-card border border-kid-line text-kid-ink placeholder:text-kid-muted focus:outline-none focus:ring-2 focus:ring-kid-warm transition-colors"
              style={{ fontFamily: 'var(--font-kid-body)' }}
            />
          </div>
        </div>

        {/* Genre Pills */}
        <div className="px-4 pb-3 overflow-x-auto scrollbar-hide">
          <div className="flex gap-2 min-w-max">
            {[
              { key: 'all', label: 'All books' },
              ...(currentlyReading.length > 0 ? [{ key: 'reading', label: 'Reading now', Icon: BookMarked }] : []),
              ...Object.entries(bookCategories).map(([key, cat]) => ({ key, label: cat.name })),
            ].map(({ key, label, Icon }: { key: string; label: string; Icon?: typeof BookMarked }) => (
              <button
                key={key}
                onClick={() => setSelectedCategory(key as typeof selectedCategory)}
                aria-pressed={selectedCategory === key}
                className={`flex-shrink-0 flex items-center gap-1.5 px-5 py-2 rounded-full text-base font-semibold transition-colors duration-200 border ${selectedCategory === key
                  ? 'bg-kid-warm border-kid-warm text-white'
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

      <main className="space-y-6 pt-4 pb-4">
        {/* Reading Stats card */}
        {stats.booksRead > 0 && (
          <div className="px-4">
            <div className="rounded-kid p-5 bg-kid-wash border border-kid-line">
              <h3
                className="font-bold text-kid-warm mb-3 text-lg flex items-center gap-2"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                <Trophy className="w-5 h-5" aria-hidden="true" /> Your reading
              </h3>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  { icon: <Trophy className="w-5 h-5 text-kid-warm" aria-hidden="true" />, value: stats.booksCompleted, label: 'Finished' },
                  { icon: <Target className="w-5 h-5 text-kid-warm" aria-hidden="true" />, value: stats.pagesRead, label: 'Pages' },
                  { icon: <Zap className="w-5 h-5 text-kid-warm" aria-hidden="true" />, value: stats.streak, label: 'Days in a row' },
                ].map(({ icon, value, label }) => (
                  <div key={label}>
                    <div className="flex items-center justify-center gap-1 mb-1">
                      {icon}
                      <div className="text-2xl font-bold text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                        {value}
                      </div>
                    </div>
                    <div className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Author Spotlight */}
        {selectedCategory === 'all' && !searchQuery && authors.length > 0 && (
          <div className="px-4">
            <h2 className="text-xl font-bold mb-4 text-kid-ink flex items-center gap-2" style={{ fontFamily: 'var(--font-kid-heading)' }}>
              <PenLine className="w-6 h-6 text-kid-warm" aria-hidden="true" /> Meet the authors
            </h2>
            <div className="grid grid-cols-3 gap-3">
              {authors.map((author) => (
                <button
                  key={author.name}
                  onClick={() => setSearchQuery(author.name)}
                  className="rounded-kid p-3 text-center transition-colors duration-200 bg-kid-card border border-kid-line hover:border-kid-warm"
                >
                  <AuthorAvatar
                    name={author.name}
                    avatar={author.avatar}
                    size="lg"
                  />
                  <p className="text-base font-semibold mt-2 line-clamp-1 text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
                    {author.name}
                  </p>
                  <p className="text-base mt-0.5 text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                    {author.bookCount} {author.bookCount === 1 ? 'book' : 'books'}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Continue Reading — horizontal row for books in progress */}
        {selectedCategory === 'all' && !searchQuery && currentlyReading.length > 0 && (
          <div className="px-4">
            <HorizontalScrollRow
              title="Keep reading"
              items={books.filter(b => currentlyReading.find(p => p.bookId === b.id))}
              cardClassName="w-36"
              showViewAll={false}
              renderCard={(book) => (
                <StreamingBookCard
                  book={book}
                  onClick={() => setSelectedBook(book)}
                  progress={progressMap[book.id]}
                />
              )}
            />
          </div>
        )}

        {/* Genre Sections — horizontal scroll rows per category */}
        {selectedCategory === 'all' && !searchQuery ? (
          <>
            {Object.entries(bookCategories).map(([key, cat]) => {
              const genreBooks = books.filter(b => b.category === key);
              if (genreBooks.length === 0) return null;
              return (
                <div key={key} className="px-4">
                  <HorizontalScrollRow
                    title={cat.name}
                    items={genreBooks}
                    onViewAll={() => setSelectedCategory(key as BookCategory)}
                    cardClassName="w-36"
                    renderCard={(book) => (
                      <StreamingBookCard
                        book={book}
                        onClick={() => setSelectedBook(book)}
                        progress={progressMap[book.id]}
                      />
                    )}
                  />
                </div>
              );
            })}
          </>
        ) : (
          /* Filtered / Search / Category View — grid layout */
          <section className="px-4">
            <h2
              className="text-xl font-bold mb-4 text-kid-ink"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              {selectedCategory === 'reading'
                ? 'Reading now'
                : searchQuery
                  ? `${filteredBooks.length} ${filteredBooks.length === 1 ? 'book' : 'books'} found`
                  : bookCategories[selectedCategory as BookCategory]?.name || 'Books'}
            </h2>

            {filteredBooks.length === 0 ? (
              <div className="text-center py-20">
                <div className="w-20 h-20 rounded-kid bg-kid-wash flex items-center justify-center mx-auto mb-4">
                  <BookOpen className="w-10 h-10 text-kid-warm" aria-hidden="true" />
                </div>
                <p className="font-medium text-lg text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {searchQuery ? "We couldn't find that one. Try another word." : allBooks.length === 0 ? 'No books yet' : 'Nothing here yet'}
                </p>
                {allBooks.length === 0 && !searchQuery && (
                  <p className="text-lg mt-2 text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                    New books will show up here soon.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {filteredBooks.map(book => (
                  <StreamingBookCard
                    key={book.id}
                    book={book}
                    onClick={() => setSelectedBook(book)}
                    progress={progressMap[book.id]}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* ARIA Greeting */}
      <ARIAHelper
        message="Pick a book you like and start reading."
        mood="happy"
        position="bottom-right"
        dismissDelay={5000}
      />

      <KidBottomNav />

      {/* Book Detail Modal */}
      <BookDetailModal
        book={selectedBook}
        onClose={() => setSelectedBook(null)}
        onStartReading={(b) => router.push(`/my-circle/child/library/${b.id}`)}
        onStartReadTogether={(b) => {
          setSelectedBook(null);
          setReadTogetherBook(b);
        }}
        progress={selectedBook ? progressMap[selectedBook.id] : null}
      />

      {/* Read with a grown-up: pick who to call; the call opens this book. */}
      <TogetherCallPicker
        media={readTogetherBook ? { type: 'book', id: readTogetherBook.id, title: readTogetherBook.title } : null}
        onClose={() => setReadTogetherBook(null)}
      />

      <style>{`
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
        .scrollbar-hide::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  );
}
