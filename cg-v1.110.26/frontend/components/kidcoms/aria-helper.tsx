'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

type ARIAMood = 'happy' | 'thinking' | 'cheering' | 'watching' | 'waving';
type ARIAPosition = 'bottom-right' | 'bottom-left' | 'inline' | 'center';

interface ARIAHelperProps {
  message: string;
  /** Kept for callers; ARIA no longer shows mood emoji. */
  mood?: ARIAMood;
  position?: ARIAPosition;
  autoDismiss?: boolean;
  dismissDelay?: number;
  size?: 'sm' | 'md';
  className?: string;
  onDismiss?: () => void;
}

export function ARIAHelper({
  message,
  position = 'bottom-right',
  autoDismiss = true,
  dismissDelay = 4000,
  size = 'sm',
  className,
  onDismiss,
}: ARIAHelperProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    const showTimer = setTimeout(() => setIsVisible(true), 200);
    return () => clearTimeout(showTimer);
  }, []);

  useEffect(() => {
    if (!autoDismiss) return;
    const timer = setTimeout(() => {
      setIsVisible(false);
      setTimeout(() => {
        setIsDismissed(true);
        onDismiss?.();
      }, 400);
    }, dismissDelay);
    return () => clearTimeout(timer);
  }, [autoDismiss, dismissDelay, onDismiss]);

  if (isDismissed) return null;

  const imageSize = size === 'sm' ? 36 : 48;

  const positionClasses: Record<ARIAPosition, string> = {
    'bottom-right': 'fixed bottom-20 right-4 z-40',
    'bottom-left': 'fixed bottom-20 left-4 z-40',
    'inline': 'relative',
    'center': 'flex justify-center',
  };

  return (
    <div
      className={cn(
        positionClasses[position],
        'transition-all duration-400',
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4',
        className
      )}
      onClick={() => {
        setIsVisible(false);
        setTimeout(() => {
          setIsDismissed(true);
          onDismiss?.();
        }, 300);
      }}
    >
      <div className="flex items-end gap-2">
        <div className="flex-shrink-0">
          <Image
            src="/images/Aria.png"
            alt="ARIA"
            width={imageSize}
            height={imageSize}
          />
        </div>
        <div
          className={cn(
            'px-4 py-3 rounded-kid rounded-bl-md shadow-sm max-w-[260px]',
            'bg-kid-card border border-kid-line'
          )}
        >
          <p
            className="text-kid-ink text-base leading-normal"
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            {message}
          </p>
        </div>
      </div>
    </div>
  );
}
