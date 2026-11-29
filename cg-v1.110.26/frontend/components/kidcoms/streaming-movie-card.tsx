'use client';

import Image from 'next/image';
import { Play, Heart, Clock, Info, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { OriginalsBadge } from './originals-badge';

interface StreamingMovieCardProps {
  video: {
    id: string;
    title: string;
    url: string;
    thumbnail?: string;
    duration?: string;
    description?: string;
    category?: string;
    ageRange?: string;
  };
  onClick: () => void;
  onFavoriteToggle?: () => void;
  className?: string;
  progress?: number; // 0-100 percentage
  isFavorite?: boolean;
  onWatchTogether?: () => void;
  isOriginal?: boolean;
}

export function StreamingMovieCard({
  video,
  onClick,
  onFavoriteToggle,
  className,
  progress,
  isFavorite: initialFavorite,
  onWatchTogether,
  isOriginal = true
}: StreamingMovieCardProps) {
  const [isFavorite, setIsFavorite] = useState(initialFavorite ?? false);
  const [isHovered, setIsHovered] = useState(false);

  const handleFavoriteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsFavorite(!isFavorite);
    onFavoriteToggle?.();
  };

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
          'transition-colors duration-200 hover:border-kid-info'
        )}
      >
        {/* Poster Image - Portrait 2:3 ratio */}
        <div className="relative aspect-[2/3] bg-kid-info-wash">
          {video.thumbnail ? (
            <Image
              src={video.thumbnail}
              alt={video.title}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <Play className="w-16 h-16 text-kid-info" aria-hidden="true" />
            </div>
          )}

          {/* Originals Badge */}
          {isOriginal && (
            <div className="absolute top-2 left-2 z-20">
              <OriginalsBadge size="sm" />
            </div>
          )}

          {/* Photo scrim, only while the play overlay shows, so its text stays legible */}
          <div className={cn(
            'absolute inset-0 bg-black/50 transition-opacity duration-200',
            isHovered ? 'opacity-100' : 'opacity-0'
          )} />

          {/* Progress Bar - Bottom */}
          {progress !== undefined && progress > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-2 bg-kid-line">
              <div
                className="h-full bg-kid-info transition-all duration-300"
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>
          )}

          {/* Hover Overlay - Play & Info */}
          <div className={cn(
            'absolute inset-0 flex flex-col items-center justify-center gap-3',
            'transition-all duration-300',
            isHovered ? 'opacity-100' : 'opacity-0'
          )}>
            {/* Large Play Button */}
            <div className="w-16 h-16 rounded-full bg-kid-info flex items-center justify-center">
              <Play className="w-8 h-8 text-white ml-1" fill="currentColor" />
            </div>

            {/* Watch Together Button */}
            {onWatchTogether && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onWatchTogether();
                }}
                className="px-4 py-2 rounded-full bg-kid-go hover:bg-kid-go-hover text-white text-base font-bold transition-colors flex items-center gap-1.5"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                <Users className="w-5 h-5" aria-hidden="true" />
                Watch Together
              </button>
            )}

            {/* Quick Info */}
            <div className="text-center px-4">
              <div className="text-white font-bold text-base mb-1" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                {video.title}
              </div>
              {video.duration && (
                <div className="flex items-center justify-center gap-1.5 text-white text-base">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  <span style={{ fontFamily: 'var(--font-kid-body)' }}>{video.duration}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Info Section - Below Poster */}
        <div className="p-3 bg-kid-card text-left">
          {/* Title */}
          <h3 className="font-bold text-base text-kid-ink line-clamp-1 mb-1" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {video.title}
          </h3>

          {/* Metadata Row */}
          <div className="flex items-center gap-2 text-base text-kid-muted mb-2">
            {video.duration && (
              <>
                <span>{video.duration}</span>
                {video.ageRange && <span>•</span>}
              </>
            )}
            {video.ageRange && (
              <span className="px-2 py-0.5 rounded-full font-medium bg-kid-wash text-kid-ink">
                {video.ageRange}
              </span>
            )}
          </div>

          {/* Description */}
          {video.description && (
            <p className="text-base text-kid-muted line-clamp-2" style={{ fontFamily: 'var(--font-kid-body)' }}>
              {video.description}
            </p>
          )}

          {/* Progress Indicator Text */}
          {progress !== undefined && progress > 0 && (
            <div className="mt-2 pt-2 border-t border-kid-line">
              <div className="flex items-center justify-between text-base">
                <span className="text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {progress >= 90 ? 'Watched' : 'Keep watching'}
                </span>
                <span className="text-kid-info font-bold">
                  {Math.round(progress)}%
                </span>
              </div>
            </div>
          )}
        </div>
      </button>
    </div>
  );
}
