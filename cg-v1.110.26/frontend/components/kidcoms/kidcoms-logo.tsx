'use client';

import { cn } from '@/lib/utils';
import { BrandMark } from '@/components/brand/brand-mark';

interface KidComsLogoProps {
  className?: string;
  showText?: boolean;
  size?: 'sm' | 'md' | 'lg';
  /** 'dark' renders white text (for dark backgrounds), 'light' renders dark text */
  variant?: 'dark' | 'light';
  /** Which brand text to show: 'commonground' (default) or 'kidspace' */
  brandLabel?: 'commonground' | 'kidspace';
}

const SIZES = {
  sm: { container: 'w-8 h-8', text: 'text-base' },
  md: { container: 'w-10 h-10', text: 'text-lg' },
  lg: { container: 'w-12 h-12', text: 'text-xl' },
};

export function KidComsLogo({ className, showText = true, size = 'md', variant = 'light', brandLabel = 'commonground' }: KidComsLogoProps) {
  const sizeClasses = SIZES[size];

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      {/* CommonGround Logo — same SVG as parent navigation */}
      <div
        className={cn(
          'rounded-xl flex items-center justify-center shadow-md overflow-hidden',
          sizeClasses.container
        )}
      >
        <BrandMark className="w-full h-full" />
      </div>

      {/* Brand Text */}
      {showText && (
        brandLabel === 'kidspace' ? (
          <span
            className={sizeClasses.text}
            style={{ fontFamily: 'var(--portal-font-display, var(--font-serif))' }}
          >
            <span className="font-bold" style={{ color: 'var(--cg-sage)' }}>Kid</span>
            <span className="font-normal" style={{ color: 'var(--cg-slate-light)' }}>Space</span>
          </span>
        ) : (
          <span
            className={cn(
              sizeClasses.text,
              variant === 'dark' ? 'text-white' : 'text-[#2C5F5D]'
            )}
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            <span className="font-bold">Common</span>
            <span className={cn('font-normal', variant === 'dark' ? 'opacity-90' : 'opacity-80')}>Ground</span>
          </span>
        )
      )}
    </div>
  );
}
