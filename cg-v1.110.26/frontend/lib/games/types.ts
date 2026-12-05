/**
 * Two-player turn-based games, as pure functions so every device computes
 * the same result. The host device validates moves with `applyMove`; other
 * devices only render the state the host broadcasts.
 */
export type Player = 0 | 1;
export type Outcome = Player | 'draw' | null;

export interface GameDef<S, M> {
  id: string;
  title: string;
  /** How to play, in a sentence a 7-year-old can follow. */
  howTo: string;
  init(seed: number): S;
  /** Returns the next state, or null if the move isn't allowed. */
  applyMove(state: S, move: M, player: Player): S | null;
  turn(state: S): Player;
  outcome(state: S): Outcome;
  /**
   * A move the game makes on its own after a short pause (for example,
   * Memory Match turning two unmatched cards back over). Only the host
   * applies it, so it happens even if the player whose turn it is has
   * closed the game.
   */
  autoMove?(state: S): { move: M; player: Player } | null;
}
