import { checkers } from './checkers';
import { connectFour } from './connect-four';
import { dotsAndBoxes } from './dots-and-boxes';
import { memoryMatch } from './memory-match';
import { ticTacToe } from './tic-tac-toe';
import type { GameDef } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GAMES: Record<string, GameDef<any, any>> = {
  [connectFour.id]: connectFour,
  [checkers.id]: checkers,
  [dotsAndBoxes.id]: dotsAndBoxes,
  [memoryMatch.id]: memoryMatch,
  [ticTacToe.id]: ticTacToe,
};
export type { GameDef, Player, Outcome } from './types';
