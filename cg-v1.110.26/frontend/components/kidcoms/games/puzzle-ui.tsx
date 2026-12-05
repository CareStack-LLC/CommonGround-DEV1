'use client';

/** Shared bits for the puzzle boards (Word Hunt, Jigsaw Together). */

export const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
export const MUTED = 'text-[var(--portal-muted,var(--muted-foreground))]';
export const SURFACE = 'bg-[var(--portal-surface,var(--card))]';
export const BORDER = 'border-[var(--portal-border,var(--border))]';
export const RING = 'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]';
export const CHIP = `inline-flex min-h-12 items-center gap-2 rounded-2xl border-2 px-4 text-base font-bold ${RING}`;
export const CHIP_ON = 'border-[var(--portal-primary)] bg-[var(--portal-primary)] text-white';
export const CHIP_OFF = `${BORDER} ${SURFACE} ${INK} hover:bg-[var(--portal-surface-hover,var(--muted))]`;
export const PRIMARY = `min-h-12 rounded-2xl bg-[var(--portal-primary)] px-6 py-2 text-lg font-bold text-white hover:bg-[var(--portal-primary-hover)] ${RING}`;

/** Each player's colour (player 0, player 1), as in the board games: green and gold. */
export const PLAYER_RGB = ['61, 170, 138', '245, 166, 35'] as const;
export const PLAYER_COLOUR_NAMES = ['green', 'gold'] as const;

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** A row of choice chips (one pressed). */
export function ChipGroup<T extends string>({
  label, options, value, onChange, disabled,
}: {
  label: string;
  options: { id: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap justify-center gap-2">
      {options.map((o) => (
        <button key={o.id} type="button" disabled={disabled} aria-pressed={value === o.id} onClick={() => onChange(o.id)}
                className={`${CHIP} ${value === o.id ? CHIP_ON : CHIP_OFF} flex-col !gap-0 py-1`}>
          <span>{o.label}</span>
          {o.hint && <span className="text-xs font-semibold opacity-80">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}
