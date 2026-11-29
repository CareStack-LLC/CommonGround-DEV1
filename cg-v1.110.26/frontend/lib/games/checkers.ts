import type { GameDef, Outcome, Player } from './types';

/**
 * Checkers on an 8x8 board. Player 0 starts at the bottom and moves up.
 * Simple rules for kids: diagonal moves, jumps capture, multi-jumps continue
 * with the same piece, reaching the far row makes a king (moves both ways).
 * Captures are optional (friendlier for young players).
 */
export type Piece = { p: Player; king: boolean } | null;
export interface CKState { board: Piece[]; turn: Player; outcome: Outcome; mustContinue: number | null; }
export interface CKMove { from: number; to: number }

const idx = (r: number, c: number) => r * 8 + c;
const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;

function dirs(piece: NonNullable<Piece>): number[] {
  if (piece.king) return [-1, 1];
  return piece.p === 0 ? [-1] : [1];
}

function jumpsFrom(board: Piece[], from: number): number[] {
  const piece = board[from];
  if (!piece) return [];
  const r = Math.floor(from / 8), c = from % 8, out: number[] = [];
  for (const dr of dirs(piece)) for (const dc of [-1, 1]) {
    const mr = r + dr, mc = c + dc, tr = r + 2 * dr, tc = c + 2 * dc;
    if (inside(tr, tc) && board[idx(mr, mc)]?.p === 1 - piece.p && board[idx(tr, tc)] === null) out.push(idx(tr, tc));
  }
  return out;
}

function hasAnyMove(board: Piece[], player: Player): boolean {
  for (let i = 0; i < 64; i++) {
    const piece = board[i];
    if (!piece || piece.p !== player) continue;
    if (jumpsFrom(board, i).length) return true;
    const r = Math.floor(i / 8), c = i % 8;
    for (const dr of dirs(piece)) for (const dc of [-1, 1]) {
      if (inside(r + dr, c + dc) && board[idx(r + dr, c + dc)] === null) return true;
    }
  }
  return false;
}

export const checkers: GameDef<CKState, CKMove> = {
  id: 'checkers',
  title: 'Checkers',
  howTo: 'Move one square diagonally. Jump over a piece to capture it. Reach the other side to become a king.',
  init: () => {
    const board: Piece[] = Array(64).fill(null);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1 && r < 3) board[idx(r, c)] = { p: 1, king: false };
      if ((r + c) % 2 === 1 && r > 4) board[idx(r, c)] = { p: 0, king: false };
    }
    return { board, turn: 0, outcome: null, mustContinue: null };
  },
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, { from, to }, player) {
    if (s.outcome !== null || player !== s.turn) return null;
    if (s.mustContinue !== null && from !== s.mustContinue) return null;
    const piece = s.board[from];
    if (!piece || piece.p !== player || to < 0 || to > 63 || s.board[to] !== null) return null;
    const fr = Math.floor(from / 8), fc = from % 8, tr = Math.floor(to / 8), tc = to % 8;
    const dr = tr - fr, dc = tc - fc;
    const board = s.board.slice();
    let captured = false;
    if (Math.abs(dr) === 1 && Math.abs(dc) === 1 && dirs(piece).includes(dr) && s.mustContinue === null) {
      // simple move
    } else if (Math.abs(dr) === 2 && Math.abs(dc) === 2 && dirs(piece).includes(dr / 2)) {
      const mid = idx(fr + dr / 2, fc + dc / 2);
      if (board[mid]?.p !== 1 - player) return null;
      board[mid] = null;
      captured = true;
    } else {
      return null;
    }
    const becomesKing = !piece.king && ((player === 0 && tr === 0) || (player === 1 && tr === 7));
    board[to] = { p: player, king: piece.king || becomesKing };
    board[from] = null;
    const canContinue = captured && !becomesKing && jumpsFrom(board, to).length > 0;
    const next: Player = canContinue ? player : ((1 - player) as Player);
    const opponentLeft = board.some((x) => x?.p === 1 - player);
    let outcome: Outcome = null;
    if (!opponentLeft) outcome = player;
    else if (!canContinue && !hasAnyMove(board, next)) outcome = player;
    return { board, turn: next, outcome, mustContinue: canContinue ? to : null };
  },
};
