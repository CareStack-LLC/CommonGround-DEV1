import type { GameDef, Outcome, Player } from './types';

/** Boxes per side. Lines: horizontal (N+1)*N, vertical N*(N+1). */
export const N = 4;
export interface DBState { h: (Player | null)[]; v: (Player | null)[]; boxes: (Player | null)[]; turn: Player; outcome: Outcome; score: [number, number]; }
export interface DBMove { kind: 'h' | 'v'; index: number }

const boxDone = (s: { h: unknown[]; v: unknown[] }, r: number, c: number) =>
  s.h[r * N + c] !== null && s.h[(r + 1) * N + c] !== null &&
  s.v[r * (N + 1) + c] !== null && s.v[r * (N + 1) + c + 1] !== null;

export const dotsAndBoxes: GameDef<DBState, DBMove> = {
  id: 'dots-and-boxes',
  title: 'Dots and Boxes',
  howTo: 'Take turns drawing a line. Close a box to claim it and go again. Most boxes wins.',
  init: () => ({
    h: Array((N + 1) * N).fill(null), v: Array(N * (N + 1)).fill(null),
    boxes: Array(N * N).fill(null), turn: 0, outcome: null, score: [0, 0],
  }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, { kind, index }, player) {
    if (s.outcome !== null || player !== s.turn) return null;
    const lines = kind === 'h' ? s.h : s.v;
    if (index < 0 || index >= lines.length || lines[index] !== null) return null;
    const next: DBState = { ...s, h: s.h.slice(), v: s.v.slice(), boxes: s.boxes.slice(), score: [...s.score] as [number, number] };
    (kind === 'h' ? next.h : next.v)[index] = player;
    let claimed = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const b = r * N + c;
      if (next.boxes[b] === null && boxDone(next, r, c)) { next.boxes[b] = player; claimed++; }
    }
    next.score[player] += claimed;
    if (next.boxes.every((b) => b !== null)) {
      next.outcome = next.score[0] === next.score[1] ? 'draw' : next.score[0] > next.score[1] ? 0 : 1;
    }
    next.turn = claimed > 0 ? player : ((1 - player) as Player);
    return next;
  },
};
