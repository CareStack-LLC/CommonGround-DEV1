'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { CGButton } from './cg-button';

const linkPrimary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-cg-sage px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-cg-sage-dark focus:outline-none focus:ring-2 focus:ring-cg-sage focus:ring-offset-2';
const linkGhost =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium text-cg-sage transition-colors hover:bg-cg-sage-subtle focus:outline-none focus:ring-2 focus:ring-cg-sage focus:ring-offset-2';

/* =============================================================================
   CGEmptyState - Empty state placeholder
   Consistent empty states across all modules
   ============================================================================= */

interface CGEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick?: () => void;
    href?: string;
  };
  secondaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
  };
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function CGEmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  size = 'md',
  className,
}: CGEmptyStateProps) {
  const sizeClasses = {
    sm: 'py-8',
    md: 'py-12',
    lg: 'py-16',
  };

  const iconSizes = {
    sm: 'w-10 h-10',
    md: 'w-14 h-14',
    lg: 'w-20 h-20',
  };

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center px-4',
        sizeClasses[size],
        className
      )}
    >
      {/* Icon */}
      <div
        aria-hidden="true"
        className={cn(
          'flex items-center justify-center text-muted-foreground mb-4',
          iconSizes[size]
        )}
      >
        {icon}
      </div>

      {/* Text */}
      <h3 className="text-lg font-semibold text-foreground mb-1">{title}</h3>
      {description && (
        <p className="text-sm text-muted-foreground max-w-sm mb-6">
          {description}
        </p>
      )}

      {/* Actions */}
      {(action || secondaryAction) && (
        <div className="flex items-center gap-3">
          {/* CGButton always renders a <button>, so href actions need a real link to navigate. */}
          {action && (action.href ? (
            <Link href={action.href} className={linkPrimary}>
              {action.label}
            </Link>
          ) : (
            <CGButton type="button" variant="primary" onClick={action.onClick}>
              {action.label}
            </CGButton>
          ))}
          {secondaryAction && (secondaryAction.href ? (
            <Link href={secondaryAction.href} className={linkGhost}>
              {secondaryAction.label}
            </Link>
          ) : (
            <CGButton type="button" variant="ghost" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </CGButton>
          ))}
        </div>
      )}
    </div>
  );
}
