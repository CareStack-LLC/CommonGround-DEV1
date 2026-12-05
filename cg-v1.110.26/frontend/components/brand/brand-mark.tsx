/**
 * BrandMark: the CommonGround logo mark.
 *
 * Two parents (teal and ocean blue) with a gold arch between them, over their
 * child (gold). One drawing for every surface: marketing header, auth pages,
 * portals, the favicon (`app/icon.svg`) and the brand page. Keep this file and
 * `app/icon.svg` / `public/brand/icons/logo-glyph.svg` in step.
 *
 * Colours are the brand's bright hues on purpose: the mark is decoration, not
 * text, so the Bright-Is-Decoration rule allows them.
 */

const TEAL = '#3DAA8A';
const OCEAN = '#2D6A8F';
const GOLD = '#F5A623';

export interface BrandMarkProps {
  /** Rendered size in px (square). */
  size?: number;
  /** Draw the rounded mist tile behind the figures (default). Set false inline on coloured surfaces. */
  tile?: boolean;
  /** Accessible name. Omit when the mark sits next to the visible word "CommonGround". */
  title?: string;
  className?: string;
}

export function BrandMark({ size = 40, tile = true, title, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {tile && <rect width="512" height="512" rx="120" fill="#F4F8F7" />}
      {/* Parent (teal) */}
      <circle cx="150" cy="150" r="62" fill={TEAL} />
      <path d="M80 252 Q150 306 220 252" stroke={TEAL} strokeWidth="30" strokeLinecap="round" />
      {/* Parent (ocean blue) */}
      <circle cx="362" cy="150" r="62" fill={OCEAN} />
      <path d="M292 252 Q362 306 432 252" stroke={OCEAN} strokeWidth="30" strokeLinecap="round" />
      {/* The arch that joins them */}
      <path d="M212 168 Q256 92 300 168" stroke={GOLD} strokeWidth="22" strokeLinecap="round" />
      {/* Child (gold) */}
      <circle cx="256" cy="340" r="52" fill={GOLD} />
      <path d="M200 414 Q256 456 312 414" stroke={GOLD} strokeWidth="26" strokeLinecap="round" />
    </svg>
  );
}

/** The wordmark exactly as approved: bold ink "Common", regular sage "Ground", Fraunces. */
export function BrandWordmark({ className = 'text-xl' }: { className?: string }) {
  return (
    <span className={`text-foreground ${className}`} style={{ fontFamily: 'var(--font-serif)' }}>
      <span className="font-bold">Common</span>
      <span className="font-normal text-cg-sage">Ground</span>
    </span>
  );
}
