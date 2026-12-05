'use client';

/**
 * Parent-side library picker.
 *
 * Arrived at with `?childId={id}` from the child's row on the Family File.
 * "Read together" starts a KidComs video call with that child and opens the
 * book in Theater on both screens (the call page reads `?book=`). Reading
 * together only happens inside a call. The cover opens a solo preview at
 * `/family-files/[id]/read/[bookId]`. Kids don't see this route: they browse
 * through `/my-circle/child/library`.
 */

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Loader2, Users, Video } from 'lucide-react';

import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { mediaFetch } from '@/components/kidcoms/theater-playback';
import { kidcomsAPI } from '@/lib/api';

interface ApiBook {
  id: string;
  title: string;
  author_name?: string | null;
  description?: string | null;
  cover_url?: string | null;
  page_count?: number;
  is_featured?: boolean;
}

function LibraryContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileId = params?.id as string;
  const childId = searchParams?.get('childId');

  const [books, setBooks] = useState<ApiBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [startingBookId, setStartingBookId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Signed-in parents only. With a child, the server filters the list
        // for that child (age band and hidden titles).
        const res = await mediaFetch(
          `/api/v1/kidspace/books?limit=200${childId ? `&child_id=${encodeURIComponent(childId)}` : ''}`,
        );
        if (!res.ok) throw new Error('API error');
        const data = await res.json();
        if (cancelled) return;
        const items: ApiBook[] = data.books || data || [];
        // Featured first, then alphabetical.
        items.sort((a, b) => {
          if ((b.is_featured ? 1 : 0) !== (a.is_featured ? 1 : 0))
            return (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0);
          return a.title.localeCompare(b.title);
        });
        setBooks(items);
      } catch {
        if (!cancelled) setError("We couldn't load the library. Check your connection and refresh the page.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [childId]);

  const previewHref = (bookId: string) => {
    const qs = childId ? `?childId=${encodeURIComponent(childId)}` : '';
    return `/family-files/${familyFileId}/read/${bookId}${qs}`;
  };

  /** Start a video call with the child; the call opens this book in Theater. */
  async function readTogether(book: ApiBook) {
    if (!childId || startingBookId) return;
    setStartingBookId(book.id);
    setCallError(null);
    try {
      const session = await kidcomsAPI.createSession({
        family_file_id: familyFileId,
        child_id: childId,
        session_type: 'video_call',
      });
      router.push(
        `/family-files/${familyFileId}/kidcoms/session/${session.id}?book=${encodeURIComponent(book.id)}`,
      );
    } catch (err) {
      console.error('Error starting read-together call:', err);
      setCallError("We couldn't start the video call. Check your connection and try again.");
      setStartingBookId(null);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <div className="max-w-5xl mx-auto px-4 py-6">
        <header className="flex items-center gap-3 mb-6">
          <Link
            href={`/family-files/${familyFileId}`}
            className="h-11 w-11 flex items-center justify-center rounded-xl hover:bg-muted"
            aria-label="Back to Family File"
          >
            <ArrowLeft className="h-5 w-5 text-muted-foreground" />
          </Link>
          <div>
            <h1
              className="text-2xl font-bold text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Read together
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {childId
                ? 'Pick a book. We’ll start a video call and open it on both screens, so you turn the pages together.'
                : 'Pick a book to read on your own.'}
            </p>
          </div>
        </header>

        {!childId && (
          <div className="mb-4 p-4 rounded-xl bg-cg-amber-subtle border border-cg-amber-subtle text-sm text-foreground flex items-center gap-2">
            <Users className="h-4 w-4 flex-shrink-0" />
            No child selected, so books open for reading on your own. To read
            with a child, start from that child on the Family File page.
          </div>
        )}

        {callError && (
          <div role="alert" className="mb-4 p-4 rounded-xl bg-cg-error-subtle border border-cg-error-subtle text-sm text-cg-error-dark">
            {callError}
          </div>
        )}

        {error ? (
          <div role="alert" className="p-6 rounded-xl bg-cg-error-subtle border border-cg-error-subtle text-cg-error-dark">
            {error}
          </div>
        ) : books === null ? (
          <div role="status" className="py-16 text-center text-muted-foreground text-sm">
            Loading the library…
          </div>
        ) : books.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground text-sm">
            No books yet. When KidSpace books are added, they show up here for you to read together.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {books.map((book) => (
              <div
                key={book.id}
                className="flex flex-col bg-card border-2 border-border rounded-2xl overflow-hidden hover:border-cg-sage/40 transition-colors"
              >
                <Link
                  href={previewHref(book.id)}
                  className="block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-inset"
                  aria-label={`${childId ? 'Preview' : 'Read'} ${book.title}`}
                >
                  <div className="relative w-full aspect-[2/3] bg-muted">
                    {book.cover_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={book.cover_url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <BookOpen className="w-10 h-10 text-muted-foreground" />
                      </div>
                    )}
                    {book.is_featured && (
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-xs font-bold bg-cg-amber text-white">
                        Featured
                      </div>
                    )}
                  </div>
                  <div className="p-3 pb-2">
                    <h3 className="text-sm font-bold text-foreground truncate">
                      {book.title}
                    </h3>
                    {book.author_name && (
                      <p className="text-sm text-muted-foreground truncate">
                        by {book.author_name}
                      </p>
                    )}
                  </div>
                </Link>
                {childId && (
                  <div className="px-3 pb-3 mt-auto">
                    <button
                      type="button"
                      onClick={() => readTogether(book)}
                      disabled={!!startingBookId}
                      className="w-full min-h-11 flex items-center justify-center gap-1.5 rounded-xl bg-cg-sage text-white text-sm font-semibold hover:bg-cg-sage-dark transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                      aria-label={`Read ${book.title} together on a video call`}
                    >
                      {startingBookId === book.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Video className="h-4 w-4" aria-hidden="true" />
                      )}
                      {startingBookId === book.id ? 'Calling…' : 'Read together'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function FamilyLibraryPage() {
  return (
    <ProtectedRoute>
      <LibraryContent />
    </ProtectedRoute>
  );
}
