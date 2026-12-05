/**
 * Pure rules for Watch Together playback sync (no React, no DOM), so they
 * can be unit tested: where the shared clock is now, when a follower should
 * be corrected, and which of two simultaneous presenters keeps the room.
 */

/** Correct a playing follower only when it is this far (seconds) from the clock. */
export const DRIFT_TOLERANCE_S = 1;
/** While paused nothing moves, so line up more tightly. */
export const PAUSED_TOLERANCE_S = 0.3;
/** Never correct more often than this, so seeking doesn't fight buffering. */
export const MIN_CORRECTION_GAP_MS = 1500;

/**
 * Where the shared clock is now: the last known position plus the time that
 * has passed since it arrived, while playing. Clamped to the video length.
 */
export function expectedPosition(
  position: number,
  isPlaying: boolean,
  receivedAtMs: number,
  nowMs: number,
  duration: number,
): number {
  const elapsed = isPlaying ? Math.max(0, nowMs - receivedAtMs) / 1000 : 0;
  const t = Math.max(0, position + elapsed);
  return duration > 0 ? Math.min(t, duration) : t;
}

/**
 * Whether to jump the local player to the shared position.
 *
 * - The presenter's own player is the clock, so it is never corrected.
 * - A follower that is buffering or mid-seek is left alone: forcing another
 *   seek re-buffers it and it never catches up.
 * - Corrections are rate limited.
 */
export function shouldCorrectDrift(
  local: number,
  target: number,
  opts: {
    following: boolean;
    buffering: boolean;
    sinceLastCorrectionMs: number;
    /** The shared state is paused. */
    paused?: boolean;
    /** A person's explicit play/pause/seek, which applies on every device. */
    command?: boolean;
  },
): boolean {
  const gap = Math.abs(local - target);
  // A person's seek or play applies everywhere, presenter included, once.
  if (opts.command) return gap > PAUSED_TOLERANCE_S;
  if (!opts.following) return false;
  if (opts.buffering) return false;
  if (opts.sinceLastCorrectionMs < MIN_CORRECTION_GAP_MS) return false;
  return gap > (opts.paused ? PAUSED_TOLERANCE_S : DRIFT_TOLERANCE_S);
}

/**
 * Two people picked something at the same moment, so each received the
 * other's `start` while presenting. Exactly one must keep presenting or
 * nobody sends the clock. The lower sender id wins, which both sides compute
 * the same way.
 */
export function keepPresentingOnConflict(myId: string, otherId: string): boolean {
  return myId < otherId;
}
