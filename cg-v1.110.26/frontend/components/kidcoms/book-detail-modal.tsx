'use client';

import Image from 'next/image';
import { BookOpen, Check, User, Clock, Layers, Tag, Users } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import type { StorybookContent, BookCategory } from '@/lib/theater-content';
import { bookCategories } from '@/lib/theater-content';
import type { ReadingProgress } from '@/lib/reading-progress';

interface BookDetailModalProps {
  book: StorybookContent | null;
  onClose: () => void;
  onStartReading: (book: StorybookContent) => void;
  /**
   * Optional: if provided, the modal shows a secondary "Read with a
   * grown-up" button. The library page then lets the child pick who to
   * call; the video call opens this book in Theater for both of them.
   * Pass undefined on pages where co-reading is not available.
   */
  onStartReadTogether?: (book: StorybookContent) => void;
  progress?: ReadingProgress | null;
}

export function BookDetailModal({
  book,
  onClose,
  onStartReading,
  onStartReadTogether,
  progress,
}: BookDetailModalProps) {
  if (!book) return null;

  const category = bookCategories[book.category];
  const pages = book.pages || 0;
  const estimatedMinutes = Math.max(1, Math.round(pages * 0.5));
  const progressPercent = progress && progress.totalPages > 0
    ? Math.round((progress.currentPage / progress.totalPages) * 100)
    : 0;
  const isInProgress = progress && progress.currentPage > 0 && !progress.completed;
  const isCompleted = progress?.completed;

  return (
    <Dialog open={!!book} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg p-0 overflow-hidden gap-0 rounded-kid bg-kid-card border-kid-line">
        {/* Cover Image Section */}
        <div className="relative w-full aspect-[16/10] overflow-hidden">
          {book.cover ? (
            <Image
              src={book.cover}
              alt={book.title}
              fill
              className="object-cover"
              sizes="(max-width: 512px) 100vw, 512px"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-kid-wash">
              <BookOpen className="w-16 h-16 text-kid-warm" aria-hidden="true" />
            </div>
          )}

          {/* Photo scrim so the title on the cover stays legible */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />

          {/* Originals badge */}
          <div className="absolute top-4 left-4">
            <OriginalsBadge size="md" />
          </div>

          {/* Completed badge */}
          {isCompleted && (
            <div className="absolute top-4 right-4 px-3 py-1 rounded-full bg-kid-go">
              <span className="text-white text-base font-bold flex items-center gap-1" style={{ fontFamily: 'var(--font-kid-body)' }}>
                <Check className="w-4 h-4" aria-hidden="true" /> Finished
              </span>
            </div>
          )}

          {/* Title overlay at bottom */}
          <div className="absolute bottom-4 left-4 right-4">
            <DialogTitle
              className="text-2xl font-bold text-white"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              {book.title}
            </DialogTitle>
          </div>
        </div>

        {/* Content Section */}
        <div className="p-5 space-y-4">
          {/* Author Row */}
          {book.author && (
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-full flex items-center justify-center bg-kid-warm">
                <User className="w-5 h-5 text-white" aria-hidden="true" />
              </div>
              <div>
                <p className="text-base font-semibold text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {book.author}
                </p>
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  Author
                </p>
              </div>
            </div>
          )}

          {/* Metadata Pills */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Age Range */}
            {book.ageRange && (
              <div className="px-3 py-1 rounded-full bg-kid-wash">
                <span className="text-base font-semibold text-kid-ink">
                  Ages {book.ageRange}
                </span>
              </div>
            )}

            {/* Page Count */}
            {pages > 0 && (
              <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-kid-wash">
                <Layers className="w-4 h-4 text-kid-muted" aria-hidden="true" />
                <span className="text-base font-semibold text-kid-ink">
                  {pages} pages
                </span>
              </div>
            )}

            {/* Read Time */}
            <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-kid-wash">
              <Clock className="w-4 h-4 text-kid-muted" aria-hidden="true" />
              <span className="text-base font-semibold text-kid-ink">
                ~{estimatedMinutes} min
              </span>
            </div>

            {/* Genre */}
            {category && (
              <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-kid-wash">
                <Tag className="w-4 h-4 text-kid-muted" aria-hidden="true" />
                <span className="text-base font-semibold text-kid-ink">
                  {category.name}
                </span>
              </div>
            )}
          </div>

          {/* Description */}
          <DialogDescription
            className="text-base text-kid-muted"
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            {`"${book.title}" is a ${category?.name?.toLowerCase() || 'story'} book${book.author ? ` by ${book.author}` : ''} for ages ${book.ageRange || '5+'}.${pages > 0 ? ` It has ${pages} pages.` : ''}`}
          </DialogDescription>

          {/* Progress bar */}
          {isInProgress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-base font-semibold text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  How far you are
                </span>
                <span className="text-base font-bold text-kid-ink">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden bg-kid-line">
                <div
                  className="h-full rounded-full bg-kid-warm transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                Page {progress!.currentPage} of {progress!.totalPages}
              </p>
            </div>
          )}

          {/* CTA Buttons */}
          <div className="pt-1 space-y-2">
            <button
              onClick={() => onStartReading(book)}
              className="kid-target w-full flex items-center justify-center gap-2 px-6 py-3 rounded-kid font-bold text-lg text-white bg-kid-warm hover:bg-kid-warm-hover transition-colors"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              <BookOpen className="w-6 h-6" aria-hidden="true" />
              {isInProgress ? 'Keep reading' : isCompleted ? 'Read it again' : 'Start reading'}
            </button>
            {onStartReadTogether && (
              <button
                onClick={() => onStartReadTogether(book)}
                className="kid-target w-full flex items-center justify-center gap-2 px-6 py-3 rounded-kid font-semibold text-lg bg-kid-info-wash text-kid-info border border-kid-line hover:border-kid-info transition-colors"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                <Users className="w-6 h-6" aria-hidden="true" />
                Read with a grown-up
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
