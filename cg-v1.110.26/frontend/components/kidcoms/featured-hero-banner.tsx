'use client';

import Image from 'next/image';
import { Play, Heart, Info, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StarRating } from './star-rating';
import { useState } from 'react';

interface FeaturedContent {
  id: string;
  title: string;
  cover?: string;
  description?: string;
  duration?: number; // minutes for videos
  pages?: number; // for books
  rating?: number; // 0-5
  ratingCount?: number;
  category?: string;
  type: 'video' | 'book';
}

interface FeaturedHeroBannerProps {
  content: FeaturedContent;
  badge?: string; // "Trending", "New", "Continue", etc.
  onPlay: () => void;
  onFavorite?: () => void;
  isFavorite?: boolean;
  onWatchTogether?: () => void;
  onMoreInfo?: () => void;
  className?: string;
}

export function FeaturedHeroBanner({
  content,
  badge = 'Featured',
  onPlay,
  onFavorite,
  isFavorite: initialFavorite = false,
  onWatchTogether,
  onMoreInfo,
  className
}: FeaturedHeroBannerProps) {
  const [isFavorite, setIsFavorite] = useState(initialFavorite);

  const handleFavoriteClick = () => {
    setIsFavorite(!isFavorite);
    onFavorite?.();
  };

  // Format duration for display
  const formatDuration = (minutes: number): string => {
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60);
      const mins = minutes % 60;
      return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    }
    return `${minutes}m`;
  };

  return (
    <div
      className={cn(
        'relative w-full rounded-kid overflow-hidden bg-kid-ink',
        'aspect-[3/4] sm:aspect-[16/9]',
        className
      )}
    >
      {/* Background Image */}
      {content.cover && (
        <>
          <Image
            src={content.cover}
            alt={content.title}
            fill
            className="object-cover"
            priority
            sizes="100vw"
          />
          {/* Photo scrim so the white text stays readable */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent" />
        </>
      )}

      {/* Content Overlay - Bottom Left */}
      <div className="absolute inset-0 flex flex-col justify-end p-4 sm:p-8 lg:p-10">
        <div className="max-w-2xl">
          {/* Badge */}
          <div className="flex items-center gap-2 mb-2">
            <div className="px-3 py-1 bg-kid-info rounded-full flex items-center gap-1.5">
              <span className="text-white font-bold text-base" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                {badge}
              </span>
            </div>

            {content.category && (
              <div className="px-3 py-1 bg-kid-card rounded-full">
                <span className="text-kid-ink font-semibold text-base" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {content.category}
                </span>
              </div>
            )}
          </div>

          {/* Title */}
          <h2
            className="text-3xl md:text-4xl lg:text-5xl font-bold text-white mb-2"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            {content.title}
          </h2>

          {/* Metadata Row */}
          <div className="flex items-center gap-4 mb-3">
            {/* Rating */}
            {content.rating !== undefined && (
              <StarRating
                rating={content.rating}
                count={content.ratingCount}
                size="md"
                showCount={false}
              />
            )}

            {/* Duration or Pages */}
            {content.type === 'video' && content.duration && (
              <span className="text-white text-base font-medium" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {formatDuration(content.duration)}
              </span>
            )}

            {content.type === 'book' && content.pages && (
              <span className="text-white text-base font-medium" style={{ fontFamily: 'var(--font-kid-body)' }}>
                {content.pages} pages
              </span>
            )}

            {/* Review Count */}
            {content.ratingCount && content.ratingCount > 0 && (
              <span className="text-white/90 text-base" style={{ fontFamily: 'var(--font-kid-body)' }}>
                ({content.ratingCount >= 1000 ? `${(content.ratingCount / 1000).toFixed(1)}k` : content.ratingCount} reviews)
              </span>
            )}
          </div>

          {/* Description */}
          {content.description && (
            <p
              className="text-white text-base md:text-lg mb-4 line-clamp-2 max-w-xl"
              style={{ fontFamily: 'var(--font-kid-body)' }}
            >
              {content.description}
            </p>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Primary CTA */}
            <button
              onClick={onPlay}
              className={cn(
                'kid-target flex items-center gap-2 px-6 rounded-kid',
                'bg-kid-go text-white font-bold text-lg',
                'hover:bg-kid-go-hover transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black'
              )}
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              <Play className="w-6 h-6 fill-current" aria-hidden="true" />
              <span>{content.type === 'video' ? 'Watch' : 'Read'}</span>
            </button>

            {/* Watch Together CTA */}
            {onWatchTogether && content.type === 'video' && (
              <button
                onClick={onWatchTogether}
                className={cn(
                  'kid-target flex items-center gap-2 px-6 rounded-kid',
                  'bg-kid-info text-white font-bold text-lg',
                  'hover:bg-kid-go transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black'
                )}
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                <Users className="w-6 h-6" aria-hidden="true" />
                <span>Watch Together</span>
              </button>
            )}

            {/* Info Button */}
            <button
              onClick={onMoreInfo}
              className={cn(
                'kid-target flex items-center gap-2 px-6 rounded-kid',
                'bg-kid-card text-kid-ink font-bold text-lg',
                'hover:bg-kid-wash transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black'
              )}
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              <Info className="w-6 h-6" aria-hidden="true" />
              <span>About it</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
