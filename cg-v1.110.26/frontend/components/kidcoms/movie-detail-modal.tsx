'use client';

import { useRef, useState, useEffect } from 'react';
import { Play, Pause, Users, Star, Clock, Tag, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { OriginalsBadge } from '@/components/kidcoms/originals-badge';
import type { VideoContent, VideoCategory, videoCategories as VideoCategoriesType } from '@/lib/theater-content';
import { videoCategories } from '@/lib/theater-content';
import type { WatchProgress } from '@/lib/watch-progress';

interface MovieDetailModalProps {
  video: VideoContent | null;
  onClose: () => void;
  onWatchNow: (video: VideoContent) => void;
  onWatchTogether?: (video: VideoContent) => void;
  progress?: WatchProgress | null;
  rating?: number;
  ratingCount?: number;
}

export function MovieDetailModal({
  video,
  onClose,
  onWatchNow,
  onWatchTogether,
  progress,
  rating = 4.5,
  ratingCount = 2400,
}: MovieDetailModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  // Reset play state when video changes
  useEffect(() => {
    setIsPlaying(false);
  }, [video?.id]);

  if (!video) return null;

  const category = videoCategories[video.category];

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const progressPercent = progress ? Math.round(progress.progress) : 0;

  return (
    <Dialog open={!!video} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden gap-0 rounded-kid bg-kid-card border-kid-line">
        {/* Trailer / Video Preview */}
        <div className="relative aspect-video w-full overflow-hidden">
          <video
            ref={videoRef}
            src={video.url}
            poster={video.thumbnail}
            className="w-full h-full object-cover"
            muted
            playsInline
            onEnded={() => setIsPlaying(false)}
          />

          {/* Play/Pause overlay */}
          <button
            onClick={togglePlay}
            className="absolute inset-0 flex items-center justify-center group cursor-pointer"
            aria-label={isPlaying ? 'Pause trailer' : 'Play trailer'}
          >
            <div className={`w-16 h-16 rounded-full flex items-center justify-center transition-opacity duration-200 ${
              isPlaying
                ? 'bg-black/50 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                : 'bg-kid-go'
            }`}>
              {isPlaying ? (
                <Pause className="w-7 h-7 text-white" />
              ) : (
                <Play className="w-7 h-7 text-white fill-white ml-1" />
              )}
            </div>
          </button>

          {/* Originals badge */}
          <div className="absolute top-4 left-4">
            <OriginalsBadge size="md" />
          </div>

          {/* Progress bar if in progress */}
          {progress && progressPercent > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-2 bg-kid-line">
              <div
                className="h-full bg-kid-go"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>

        {/* Content Section */}
        <div className="p-5 space-y-4">
          {/* Title */}
          <DialogTitle
            className="text-2xl font-bold text-kid-ink"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            {video.title}
          </DialogTitle>

          {/* Metadata Row */}
          <div className="flex items-center gap-3 flex-wrap">
            {/* Star Rating */}
            <div className="flex items-center gap-1">
              <Star className="w-5 h-5 text-kid-deco fill-kid-deco" aria-hidden="true" />
              <span className="text-base font-bold text-kid-ink">
                {rating.toFixed(1)}
              </span>
              <span className="text-base text-kid-muted">
                ({ratingCount >= 1000 ? `${(ratingCount / 1000).toFixed(1)}k` : ratingCount})
              </span>
            </div>

            {/* Duration */}
            {video.duration && (
              <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-kid-wash">
                <Clock className="w-4 h-4 text-kid-muted" aria-hidden="true" />
                <span className="text-base font-semibold text-kid-ink">
                  {video.duration}
                </span>
              </div>
            )}

            {/* Age Range */}
            {video.ageRange && (
              <div className="px-3 py-1 rounded-full bg-kid-wash">
                <span className="text-base font-semibold text-kid-ink">
                  Ages {video.ageRange}
                </span>
              </div>
            )}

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
            {video.description || `${video.title} is a ${category?.name?.toLowerCase() || 'fun'} show you can watch.`}
          </DialogDescription>

          {/* Progress indicator */}
          {progress && progressPercent > 0 && (
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2 rounded-full overflow-hidden bg-kid-line">
                <div
                  className="h-full rounded-full bg-kid-go transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="text-base font-semibold text-kid-muted">
                {progressPercent}%
              </span>
            </div>
          )}

          {/* CTA Buttons */}
          <div className="flex items-center gap-3 pt-1">
            <button
              onClick={() => onWatchNow(video)}
              className="kid-target flex-1 flex items-center justify-center gap-2 px-6 py-3 rounded-kid font-bold text-lg text-white bg-kid-go hover:bg-kid-go-hover transition-colors"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              <Play className="w-6 h-6 fill-white" aria-hidden="true" />
              {progress && progressPercent > 0 ? 'Keep watching' : 'Watch now'}
            </button>

            {onWatchTogether && (
              <button
                onClick={() => onWatchTogether(video)}
                className="kid-target flex items-center justify-center gap-2 px-5 py-3 rounded-kid font-semibold text-lg bg-kid-info-wash text-kid-info border border-kid-line hover:border-kid-info transition-colors"
                style={{ fontFamily: 'var(--font-kid-heading)' }}
              >
                <Users className="w-6 h-6" aria-hidden="true" />
                Together
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
