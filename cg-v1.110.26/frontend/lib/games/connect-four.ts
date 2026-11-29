import type { GameDef, Outcome, Player } from './types';

export const COLS = 7;
export const ROWS = 6;
export type Cell = Player | null;
export interface C4State { board: Cell[]; turn: Player; outcome: Outcome; last: number | null; }
export interface C4Move { col: number }

const at = (r: number, c: number) => r * COLS + c;

function winnerAt(board: Cell[], idx: number): boolean {
  const p = board[idx];
  if (p === null) return false;
  const r0 = Math.floor(idx / COLS), c0 = idx % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[at(r, c)] === p) {
        n++; r += dr * s; c += dc * s;
      }
    }
    if (n >= 4) return true;
  }
  return false;
}

export const connectFour: GameDef<C4State, C4Move> = {
  id: 'connect-four',
  title: 'Four in a Row',
  howTo: 'Take turns dropping a disc. Get four in a row — across, up, or slanted — to win.',
  init: () => ({ board: Array(ROWS * COLS).fill(null), turn: 0, outcome: null, last: null }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, { col }, player) {
    if (s.outcome !== null || player !== s.turn || col < 0 || col >= COLS) return null;
    let row = -1;
    for (let r = ROWS - 1; r >= 0; r--) if (s.board[at(r, col)] === null) { row = r; break; }
    if (row < 0) return null;
    const board = s.board.slice();
    const idx = at(row, col);
    board[idx] = player;
    const outcome: Outcome = winnerAt(board, idx) ? player : board.every((c) => c !== null) ? 'draw' : null;
    return { board, turn: (1 - player) as Player, outcome, last: idx };
  },
};
