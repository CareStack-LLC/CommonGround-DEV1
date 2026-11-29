'use client';

import { ReactNode } from 'react';
import { KidComsLogo } from '@/components/kidcoms/kidcoms-logo';

interface KidSpaceHeaderProps {
  /** Page title text */
  title: string;
  /** Subtitle text below the title */
  subtitle?: string;
  /** User initial for the avatar circle */
  userInitial?: string;
  /** @deprecated Ignored: the avatar is always a flat sage circle. Kept so old callers compile. */
  avatarGradient?: string;
  /** Extra action buttons shown before the avatar */
  actions?: ReactNode;
  /** Content rendered below the title row (e.g. search bar, pills) */
  children?: ReactNode;
  /** Whether the header should be sticky */
  sticky?: boolean;
  /** Show full KidSpace branding (logo + "KidSpace" text) instead of title */
  showBranding?: boolean;
}

export function KidSpaceHeader({
  title,
  subtitle,
  userInitial,
  actions,
  children,
  sticky = true,
  showBranding = false,
}: KidSpaceHeaderProps) {

  return (
    <header
      className={`${sticky ? 'sticky top-0' : ''} z-40 bg-kid-cream border-b border-kid-line`}
    >
      <div className="px-4 py-3">
        <div className="flex items-center justify-between">
          {/* Left: Logo + Title or Branding */}
          <div className="flex items-center gap-3">
            {showBranding ? (
              <KidComsLogo showText size="md" brandLabel="kidspace" variant="light" />
            ) : (
              <>
                <KidComsLogo showText={false} size="sm" variant="light" />
                <div>
                  <h1
                    className="font-bold text-2xl leading-tight text-kid-ink"
                    style={{ fontFamily: 'var(--portal-font-heading)' }}
                  >
                    {title}
                  </h1>
                  {subtitle && (
                    <p
                      className="text-base text-kid-muted"
                      style={{ fontFamily: 'var(--portal-font-body)' }}
                    >
                      {subtitle}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right: Actions + Avatar */}
          <div className="flex items-center gap-2">
            {actions}
            {userInitial && (
              <div
                className="w-12 h-12 rounded-full bg-kid-go flex items-center justify-center flex-shrink-0"
                aria-hidden="true"
              >
                <span
                  className="text-white font-bold text-lg"
                  style={{ fontFamily: 'var(--portal-font-heading)' }}
                >
                  {userInitial}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Optional extra content below the title row (search, pills, etc.) */}
      {children}
    </header>
  );
}
