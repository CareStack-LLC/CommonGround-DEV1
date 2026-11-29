'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

/* =============================================================================
   CGButton - CommonGround Button Component
   Organic, rounded buttons with smooth transitions
   ============================================================================= */

interface CGButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'slate';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const CGButton = React.forwardRef<HTMLButtonElement, CGButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const baseClasses =
      'inline-flex items-center justify-center gap-2 font-medium min-h-[44px] transition-colors duration-200 ease-out focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

    const variantClasses = {
      primary:
        'bg-cg-sage text-white hover:bg-cg-sage-dark focus:ring-cg-sage',
      secondary:
        'bg-transparent border-2 border-cg-sage text-cg-sage hover:bg-cg-sage-subtle focus:ring-cg-sage',
      ghost:
        'bg-transparent text-cg-sage hover:bg-cg-sage-subtle focus:ring-cg-sage',
      danger:
        'bg-cg-error text-white hover:bg-cg-error-dark focus:ring-cg-error/50',
      slate:
        'bg-cg-slate text-white hover:bg-cg-slate-dark focus:ring-cg-slate/50',
    };

    const sizeClasses = {
      sm: 'px-3 py-1.5 text-sm rounded-lg',
      md: 'px-5 py-2.5 text-sm rounded-full',
      lg: 'px-8 py-3 text-base rounded-full',
      icon: 'p-2.5 rounded-xl',
    };

    return (
      <button
        ref={ref}
        className={cn(
          baseClasses,
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        {...props}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span className="sr-only">Working…</span>
          </>
        ) : (
          <>
            {leftIcon && <span className="flex-shrink-0" aria-hidden="true">{leftIcon}</span>}
            {children}
            {rightIcon && <span className="flex-shrink-0" aria-hidden="true">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  }
);
CGButton.displayName = 'CGButton';

export { CGButton };
