import type { GameDef, Outcome, Player } from './types';

/** Tic Tac Toe. Player 0 is X and goes first; player 1 is O. */
export type TTTCell = Player | null;
export interface TTTState { board: TTTCell[]; turn: Player; outcome: Outcome; line: number[] }
export interface TTTMove { index: number }

export const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export const ticTacToe: GameDef<TTTState, TTTMove> = {
  id: 'tic-tac-toe',
  title: 'Tic Tac Toe',
  howTo: 'Take turns putting your mark in a square. Get three in a row to win.',
  init: () => ({ board: Array(9).fill(null), turn: 0, outcome: null, line: [] }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    const index = move?.index;
    if (s.outcome !== null || player !== s.turn) return null;
    if (!Number.isInteger(index) || index < 0 || index > 8 || s.board[index] !== null) return null;
    const board = s.board.slice();
    board[index] = player;
    const line = TTT_LINES.find(([a, b, c]) => board[a] === player && board[b] === player && board[c] === player);
    const outcome: Outcome = line ? player : board.every((c) => c !== null) ? 'draw' : null;
    return { board, turn: (1 - player) as Player, outcome, line: line ?? [] };
  },
};
