import type { GameDef, Outcome, Player } from './types';

/**
 * Jigsaw Together: one shared jigsaw. Either person picks up a loose piece
 * (it glows in their colour on both screens, so you don't both grab it)
 * and puts it in its place. Co-op: done when the picture is whole.
 *
 * The picture is a colouring page, coloured in. The pieces, their tab
 * shapes and the tray order all come from (level, seed), so only numbers
 * are synced.
 */

export const JIGSAW_LEVELS = ['p6', 'p12', 'p20', 'p48'] as const;
export type JigsawLevel = (typeof JIGSAW_LEVELS)[number];
export const JIGSAW_SPEC: Record<JigsawLevel, { cols: number; rows: number; label: string; hint: string }> = {
  p6: { cols: 3, rows: 2, label: '6 pieces', hint: 'Ages 3–5' },
  p12: { cols: 4, rows: 3, label: '12 pieces', hint: 'Ages 5–7' },
  p20: { cols: 5, rows: 4, label: '20 pieces', hint: 'Ages 7–8' },
  p48: { cols: 8, rows: 6, label: '48 pieces', hint: 'Ages 8–12' },
};
export const pieceCount = (level: JigsawLevel) => JIGSAW_SPEC[level].cols * JIGSAW_SPEC[level].rows;

/** Colouring page ids used as jigsaw pictures (checked against the page list in tests). */
export const JIGSAW_PICTURES = [
  'big-fish', 'sun-and-cloud', 'apple', 'cat-face', 'car', 'butterfly', 'flower', 'rocket', 'turtle', 'snail',
  'under-the-sea', 'dinosaur', 'castle', 'space', 'garden', 'train', 'mandala', 'pattern-fish', 'city',
] as const;
const PICTURE_RE = /^[a-z0-9-]{1,40}$/;

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Loose pieces in the tray, shuffled. */
export function trayOrder(level: JigsawLevel, seed: number): number[] {
  const ids = Array.from({ length: pieceCount(level) }, (_, i) => i);
  const rand = rng(seed ^ 0x5bd1e995);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/**
 * Tab direction of every inside edge: +1 sticks out to the right/bottom,
 * -1 to the left/top. Outside edges are flat.
 */
export interface Tabs { h: number[]; v: number[] }
export function tabsFor(level: JigsawLevel, seed: number): Tabs {
  const { cols, rows } = JIGSAW_SPEC[level];
  const rand = rng(seed ^ 0x2545f491);
  // v[r * (cols - 1) + c]: edge between (c, r) and (c + 1, r)
  const v = Array.from({ length: rows * (cols - 1) }, () => (rand() < 0.5 ? -1 : 1));
  // h[r * cols + c]: edge between (c, r) and (c, r + 1)
  const h = Array.from({ length: (rows - 1) * cols }, () => (rand() < 0.5 ? -1 : 1));
  return { h, v };
}

/** Edge shapes of piece i: top, right, bottom, left (0 = flat, ±1 = tab out/in). */
export function pieceEdges(level: JigsawLevel, tabs: Tabs, i: number): [number, number, number, number] {
  const { cols, rows } = JIGSAW_SPEC[level];
  const c = i % cols, r = Math.floor(i / cols);
  const top = r === 0 ? 0 : -tabs.h[(r - 1) * cols + c];
  const bottom = r === rows - 1 ? 0 : tabs.h[r * cols + c];
  const left = c === 0 ? 0 : -tabs.v[r * (cols - 1) + c - 1];
  const right = c === cols - 1 ? 0 : tabs.v[r * (cols - 1) + c];
  return [top, right, bottom, left];
}

export interface JigsawState {
  level: JigsawLevel;
  picture: string;
  seed: number;
  /** Per piece: who put it in place, or null while it's loose. */
  placed: (Player | null)[];
  /** The piece each player is holding, or null. */
  held: [number | null, number | null];
  turn: Player;
  outcome: Outcome;
}
export type JigsawMove =
  | { kind: 'hold'; piece: number | null }
  | { kind: 'place'; piece: number; slot: number }
  | { kind: 'new'; level: JigsawLevel; picture: string; seed: number };

function fresh(level: JigsawLevel, picture: string, seed: number): JigsawState {
  return { level, picture, seed, placed: Array(pieceCount(level)).fill(null), held: [null, null], turn: 0, outcome: null };
}

export const jigsaw: GameDef<JigsawState, JigsawMove> = {
  id: 'jigsaw',
  title: 'Jigsaw Together',
  howTo: 'Pick up a piece and put it where it fits. Work on the picture together.',
  init: (seed) => fresh('p6', JIGSAW_PICTURES[(seed >>> 0) % 10], seed >>> 0),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    const other = (1 - player) as Player;
    const n = s.placed.length;
    const loose = (p: unknown): p is number => Number.isInteger(p) && (p as number) >= 0 && (p as number) < n && s.placed[p as number] === null;
    switch (move?.kind) {
      case 'new':
        if (!(JIGSAW_LEVELS as readonly string[]).includes(move.level)) return null;
        if (typeof move.picture !== 'string' || !PICTURE_RE.test(move.picture)) return null;
        if (!Number.isSafeInteger(move.seed) || move.seed < 0) return null;
        return fresh(move.level, move.picture, move.seed);
      case 'hold': {
        if (s.outcome !== null) return null;
        if (move.piece === null) return s.held[player] === null ? null : { ...s, held: withHeld(s.held, player, null) };
        if (!loose(move.piece) || s.held[other] === move.piece || s.held[player] === move.piece) return null;
        return { ...s, held: withHeld(s.held, player, move.piece) };
      }
      case 'place': {
        if (s.outcome !== null || !loose(move.piece) || s.held[other] === move.piece) return null;
        // Pieces only go where they belong; a wrong spot just bounces back (on the device).
        if (move.slot !== move.piece) return null;
        const placed = s.placed.slice();
        placed[move.piece] = player;
        let held = withHeld(s.held, player, null);
        if (held[other] === move.piece) held = withHeld(held, other, null);
        return { ...s, placed, held, outcome: placed.every((p) => p !== null) ? 'draw' : null };
      }
      default:
        return null;
    }
  },
};

function withHeld(held: [number | null, number | null], p: Player, v: number | null): [number | null, number | null] {
  const out: [number | null, number | null] = [held[0], held[1]];
  out[p] = v;
  return out;
}
