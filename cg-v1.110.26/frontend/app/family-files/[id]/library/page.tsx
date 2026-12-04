'use client';

/**
 * Parent-side library picker.
 *
 * Arrived at with `?childId={id}`; lists every visible KidSpace book and
 * links into the synced parent reader at
 * `/family-files/[id]/read/[bookId]?childId=…`. Kids don't see this
 * route — they browse through `/my-circle/child/library`.
 */

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Users } from 'lucide-react';

import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { mediaFetch } from '@/components/kidcoms/theater-playback';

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
  const searchParams = useSearchParams();
  const familyFileId = params?.id as string;
  const childId = searchParams?.get('childId');

  const [books, setBooks] = useState<ApiBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const bookHref = (bookId: string) => {
    const qs = childId ? `?childId=${encodeURIComponent(childId)}` : '';
    return `/family-files/${familyFileId}/read/${bookId}${qs}`;
  };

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
              Pick a book. Page turns sync to{childId ? ' your child\u2019s screen' : ' the other reader'} automatically.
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
              <Link
                key={book.id}
                href={bookHref(book.id)}
                className="block text-left bg-card border-2 border-border rounded-2xl overflow-hidden hover:border-cg-sage/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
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
                <div className="p-3">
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
