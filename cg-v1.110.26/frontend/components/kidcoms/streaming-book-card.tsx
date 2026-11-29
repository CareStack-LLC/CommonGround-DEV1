'use client';

import Image from 'next/image';
import { BookOpen, Bookmark, Check, Star, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { StarRating } from '@/components/kidcoms/star-rating';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';

interface StreamingBookCardProps {
  book: {
    id: string;
    title: string;
    url: string;
    cover?: string;
    pages?: number;
    author?: string;
    category?: string;
    ageRange?: string;
    rating?: number;
    ratingCount?: number;
  };
  onClick: () => void;
  onBookmarkToggle?: () => void;
  className?: string;
  progress?: {
    currentPage: number;
    totalPages: number;
    completed: boolean;
  } | null;
  isBookmarked?: boolean;
  isOriginal?: boolean;
}

export function StreamingBookCard({
  book,
  onClick,
  onBookmarkToggle,
  className,
  progress,
  isBookmarked: initialBookmarked,
  isOriginal = true
}: StreamingBookCardProps) {
  const [isBookmarked, setIsBookmarked] = useState(initialBookmarked ?? false);
  const [isHovered, setIsHovered] = useState(false);

  const handleBookmarkClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsBookmarked(!isBookmarked);
    onBookmarkToggle?.();
  };

  const progressPercentage = progress && book.pages
    ? (progress.currentPage / book.pages) * 100
    : 0;

  const rating = book.rating ?? 4.2;

  return (
    <div
      className={cn('group relative', className)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Main Card */}
      <button
        onClick={onClick}
        className={cn(
          'relative w-full rounded-kid overflow-hidden bg-kid-card border border-kid-line',
          'transition-colors duration-200 hover:border-kid-warm'
        )}
      >
        {/* Book Cover - Portrait 2:3 ratio */}
        <div className="relative aspect-[2/3] bg-kid-wash">
          {/* Originals Badge */}
          {isOriginal && (
            <div className="absolute top-2 right-2 z-20">
              <OriginalsBadge size="sm" />
            </div>
          )}

          {book.cover ? (
            <Image
              src={book.cover}
              alt={book.title}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-kid-wash">
              <BookOpen className="w-16 h-16 text-kid-warm" aria-hidden="true" />
            </div>
          )}

          {/* Star Rating — top left */}
          <div className="absolute top-2 left-2 z-20 bg-kid-card rounded-full px-2.5 py-0.5 flex items-center gap-1 border border-kid-line">
            <Star className="w-4 h-4 fill-kid-deco text-kid-deco" strokeWidth={0} aria-hidden="true" />
            <span className="text-kid-ink text-base font-bold" style={{ fontFamily: 'var(--font-kid-body)' }}>
              {rating.toFixed(1)}
            </span>
          </div>

          {/* Continue Reading badge */}
          {progress && progress.currentPage > 0 && !progress.completed && (
            <div className="absolute top-2 right-2 z-20 bg-kid-warm rounded-full px-2.5 py-0.5">
              <span className="text-white text-base font-bold" style={{ fontFamily: 'var(--font-kid-body)' }}>
                Keep reading
              </span>
            </div>
          )}

          {/* Progress Bar - Bottom */}
          {progress && progress.currentPage > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-2 bg-kid-line">
              <div
                className="h-full bg-kid-warm transition-all duration-300"
                style={{ width: `${Math.min(progressPercentage, 100)}%` }}
              />
            </div>
          )}

          {/* Hover Overlay */}
          <div className={cn(
            'absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50',
            'transition-all duration-300',
            isHovered ? 'opacity-100' : 'opacity-0'
          )}>
            <div className="w-16 h-16 rounded-full bg-kid-warm flex items-center justify-center">
              <BookOpen className="w-7 h-7 text-white" strokeWidth={2.5} />
            </div>
            {book.pages && (
              <div className="text-white text-base font-semibold" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {book.pages} pages
              </div>
            )}
          </div>
        </div>

        {/* Info Section */}
        <div className="p-3 bg-kid-card text-left">
          <h3 className="font-bold text-base text-kid-ink line-clamp-1 mb-0.5" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {book.title}
          </h3>

          {book.author && (
            <div className="flex items-center gap-1 text-base text-kid-muted mb-1">
              <User className="w-4 h-4" aria-hidden="true" />
              <span className="line-clamp-1">{book.author}</span>
            </div>
          )}

          {/* Progress Indicator */}
          {progress && progress.currentPage > 0 ? (
            <div className="text-base text-kid-go font-semibold flex items-center gap-1">
              {progress.completed ? (<><Check className="w-4 h-4" aria-hidden="true" /> Finished</>) : `${Math.round(progressPercentage)}% read`}
            </div>
          ) : book.pages ? (
            <div className="text-base text-kid-muted">
              ~{Math.max(1, Math.round(book.pages * 0.5))} min read
            </div>
          ) : null}
        </div>
      </button>
    </div>
  );
}
