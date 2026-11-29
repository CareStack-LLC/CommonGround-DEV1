'use client';

import Image from 'next/image';
import { User } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AuthorAvatarProps {
  name: string;
  avatar?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  onClick?: () => void;
  className?: string;
}

const SIZES = {
  sm: { container: 'w-16 h-16', text: 'text-base', iconSize: 'w-6 h-6' },
  md: { container: 'w-20 h-20', text: 'text-base', iconSize: 'w-8 h-8' },
  lg: { container: 'w-24 h-24', text: 'text-base', iconSize: 'w-10 h-10' },
  xl: { container: 'w-32 h-32', text: 'text-lg', iconSize: 'w-12 h-12' },
};

export function AuthorAvatar({
  name,
  avatar,
  size = 'md',
  onClick,
  className
}: AuthorAvatarProps) {
  const sizeConfig = SIZES[size];

  // Generate initials from name (first letter of first and last name)
  const getInitials = (fullName: string): string => {
    const words = fullName.trim().split(' ').filter(w => w.length > 0);
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0][0].toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  };

  const initials = getInitials(name);

  // Generate consistent background color based on name
  const getBackgroundColor = (str: string): string => {
    const colors = [
      'bg-kid-warm',
      'bg-kid-go',
      'bg-kid-info',
    ];
    const hash = str.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    return colors[hash % colors.length];
  };

  const bgColor = getBackgroundColor(name);

  const Container = onClick ? 'button' : 'div';

  return (
    <div className={cn('flex flex-col items-center gap-2', className)}>
      {/* Avatar Circle */}
      <Container
        onClick={onClick}
        className={cn(
          sizeConfig.container,
          'rounded-full overflow-hidden border-2 border-kid-line aspect-square',
          'relative flex items-center justify-center',
          onClick && [
            'transition-colors duration-200',
            'hover:border-kid-warm',
          ]
        )}
        aria-label={onClick ? `View ${name}'s books` : undefined}
      >
        {avatar ? (
          // Show avatar image if available
          <Image
            src={avatar}
            alt={name}
            fill
            className="object-cover"
          />
        ) : (
          // Show initials fallback
          <div className={cn(
            'w-full h-full flex items-center justify-center',
            bgColor
          )}>
            <span
              className={cn(
                'font-bold text-white'
              )}
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              {initials}
            </span>
          </div>
        )}
      </Container>

      {/* Author Name */}
      <div className="text-center max-w-[120px]">
        <p
          className={cn(
            sizeConfig.text,
            'font-semibold text-kid-ink truncate'
          )}
          style={{ fontFamily: 'var(--font-kid-body)' }}
          title={name}
        >
          {name}
        </p>
      </div>
    </div>
  );
}
