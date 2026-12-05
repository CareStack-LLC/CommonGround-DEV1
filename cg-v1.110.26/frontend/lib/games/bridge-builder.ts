import type { GameDef, Outcome, Player } from './types';

/**
 * Bridge Builder: Milo waits on the left bank, Pico on the right. Lay path
 * tiles across the river so Milo can walk to Pico. Each player holds half
 * the tiles, so you have to talk it through. Co-op: done when the path
 * joins up.
 *
 * The level (grid, rocks, tiles and who holds them) is built on each
 * device from (level, seed); only tile turns and places are synced.
 */

export const BB_LEVELS = ['little', 'middle', 'big'] as const;
export type BBLevel = (typeof BB_LEVELS)[number];
interface Spec { n: number; minPath: number; maxPath: number; rocks: number; extras: number; label: string; hint: string }
export const BB_SPEC: Record<BBLevel, Spec> = {
  little: { n: 3, minPath: 3, maxPath: 5, rocks: 0, extras: 0, label: 'Little river', hint: 'Ages 3–5' },
  middle: { n: 4, minPath: 5, maxPath: 8, rocks: 2, extras: 1, label: 'Wide river', hint: 'Ages 5–8' },
  big: { n: 6, minPath: 9, maxPath: 16, rocks: 5, extras: 3, label: 'Big river', hint: 'Ages 8–12' },
};

/** Sides as bits: north 1, east 2, south 4, west 8. */
export const N = 1, E = 2, S = 4, W = 8;
export type TileKind = 'straight' | 'corner' | 'tee';
const BASE: Record<TileKind, number> = { straight: N | S, corner: N | E, tee: N | E | S };

/** Open sides of a tile turned `rot` quarter turns clockwise. */
export function sidesOf(kind: TileKind, rot: number): number {
  const m = BASE[kind];
  const r = ((rot % 4) + 4) % 4;
  return ((m << r) | (m >> (4 - r))) & 0xf;
}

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

export interface BBTile { kind: TileKind; owner: Player }
export interface BBLayout {
  n: number;
  /** Row of Milo's bank (left of column 0) and Pico's bank (right of the last column). */
  start: number;
  end: number;
  rocks: number[];
  tiles: BBTile[];
  /** The rotations each tile starts in (scrambled). */
  startRot: number[];
  /** One way to solve it (cells of the path, in order): for tests and hints. */
  solution: { cell: number; tile: number; rot: number }[];
}

const DIRS: [number, number, number][] = [[0, -1, N], [1, 0, E], [0, 1, S], [-1, 0, W]];
const OPP: Record<number, number> = { [N]: S, [S]: N, [E]: W, [W]: E };

const cache = new Map<string, BBLayout>();

/** Build the level for (level, seed). Same answer on every device. */
export function buildLayout(level: BBLevel, seed: number): BBLayout {
  const key = `${level}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = BB_SPEC[level];
  const { n } = spec;
  const rand = rng(seed);
  let path: number[] = [];
  let start = 0, end = 0;
  // A random walk from Milo's bank to Pico's, within the length limits.
  for (let attempt = 0; attempt < 400 && path.length === 0; attempt += 1) {
    start = Math.floor(rand() * n);
    end = Math.floor(rand() * n);
    const seen = new Set<number>();
    const walk: number[] = [];
    // A step budget keeps a bad start from searching for ages; we just try again.
    let budget = 4000;
    const dfs = (x: number, y: number): boolean => {
      if ((budget -= 1) < 0) return false;
      const c = y * n + x;
      seen.add(c);
      walk.push(c);
      if (x === n - 1 && y === end && walk.length >= spec.minPath) return true;
      if (walk.length < spec.maxPath) {
        // Fisher-Yates, not sort(): sort order differs between browsers.
        const order = DIRS.slice();
        for (let i = order.length - 1; i > 0; i -= 1) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        for (const [dx, dy] of order) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n || seen.has(ny * n + nx)) continue;
          if (dfs(nx, ny)) return true;
        }
      }
      walk.pop();
      return false;
    };
    if (dfs(0, start)) path = walk.slice();
  }
  // The sides each path cell needs open.
  const needs = path.map((c, k) => {
    const x = c % n, y = Math.floor(c / n);
    const side = (other: number | null, edge: number) => {
      if (other === null) return edge;
      const ox = other % n, oy = Math.floor(other / n);
      return DIRS.find(([dx, dy]) => x + dx === ox && y + dy === oy)![2];
    };
    return side(k === 0 ? null : path[k - 1], W) | side(k === path.length - 1 ? null : path[k + 1], E);
  });
  const kindFor = (mask: number): { kind: TileKind; rot: number } => {
    for (const kind of ['straight', 'corner'] as TileKind[]) {
      for (let rot = 0; rot < 4; rot += 1) if (sidesOf(kind, rot) === mask) return { kind, rot };
    }
    return { kind: 'tee', rot: 0 };
  };
  const solved = needs.map(kindFor);
  const extraKinds: TileKind[] = ['corner', 'straight', 'tee'];
  const all: { kind: TileKind; rot: number; cell: number | null }[] = [
    ...solved.map((s, k) => ({ ...s, cell: path[k] })),
    ...Array.from({ length: spec.extras }, (_, k) => ({ kind: extraKinds[k % 3], rot: 0, cell: null })),
  ];
  // Shuffle the tiles, then deal them out in turn so each player holds half.
  for (let i = all.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const tiles: BBTile[] = all.map((t, i) => ({ kind: t.kind, owner: (i % 2) as Player }));
  const startRot = all.map((t) => {
    // Start each tile turned the wrong way (where that means anything).
    let r = Math.floor(rand() * 4);
    if (t.kind !== 'tee' && sidesOf(t.kind, r) === sidesOf(t.kind, t.rot)) r = (r + 1) % 4;
    return r;
  });
  const solution = all
    .map((t, tile) => ({ cell: t.cell, tile, rot: t.rot }))
    .filter((s): s is { cell: number; tile: number; rot: number } => s.cell !== null)
    .sort((a, b) => path.indexOf(a.cell) - path.indexOf(b.cell));
  const free = Array.from({ length: n * n }, (_, c) => c).filter((c) => !path.includes(c));
  const rocks: number[] = [];
  for (let k = 0; k < spec.rocks && free.length > 0; k += 1) rocks.push(free.splice(Math.floor(rand() * free.length), 1)[0]);
  const layout = { n, start, end, rocks: rocks.sort((a, b) => a - b), tiles, startRot, solution };
  if (cache.size > 30) cache.clear();
  cache.set(key, layout);
  return layout;
}

/** Cells on Milo's way, in order, if the tiles join his bank to Pico's; otherwise null. */
export function pathAcross(layout: BBLayout, rot: number[], at: number[]): number[] | null {
  const { n, start, end } = layout;
  const tileAt = new Map<number, number>();
  at.forEach((c, t) => { if (c >= 0) tileAt.set(c, t); });
  const open = (c: number) => {
    const t = tileAt.get(c);
    return t === undefined ? 0 : sidesOf(layout.tiles[t].kind, rot[t]);
  };
  const first = start * n;
  if (!(open(first) & W)) return null;
  const prev = new Map<number, number>([[first, -1]]);
  const queue = [first];
  while (queue.length) {
    const c = queue.shift()!;
    const x = c % n, y = Math.floor(c / n);
    if (x === n - 1 && y === end && open(c) & E) {
      const out: number[] = [];
      for (let k = c; k !== -1; k = prev.get(k)!) out.unshift(k);
      return out;
    }
    for (const [dx, dy, side] of DIRS) {
      if (!(open(c) & side)) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const nc = ny * n + nx;
      if (prev.has(nc) || !(open(nc) & OPP[side])) continue;
      prev.set(nc, c);
      queue.push(nc);
    }
  }
  return null;
}

export interface BBState {
  level: BBLevel;
  seed: number;
  /** Quarter turns of each tile. */
  rot: number[];
  /** The cell each tile sits on, or -1 while it's in its owner's hand. */
  at: number[];
  turn: Player;
  /** 'draw' once Milo can reach Pico (finished together). */
  outcome: Outcome;
}
export type BBMove =
  | { kind: 'turn'; tile: number }
  | { kind: 'place'; tile: number; cell: number }
  | { kind: 'lift'; tile: number }
  | { kind: 'new'; level: BBLevel; seed: number };

function fresh(level: BBLevel, seed: number): BBState {
  const l = buildLayout(level, seed);
  return { level, seed, rot: l.startRot.slice(), at: l.tiles.map(() => -1), turn: 0, outcome: null };
}

function settle(s: BBState): BBState {
  const done = pathAcross(buildLayout(s.level, s.seed), s.rot, s.at) !== null;
  return { ...s, outcome: done ? 'draw' : null };
}

export const bridgeBuilder: GameDef<BBState, BBMove> = {
  id: 'bridge-builder',
  title: 'Bridge Builder',
  howTo: 'Lay your tiles so Milo can walk across the river to Pico. You each have half the tiles.',
  init: (seed) => fresh('little', seed >>> 0),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    if (move?.kind === 'new') {
      if (!(BB_LEVELS as readonly string[]).includes(move.level) || !Number.isSafeInteger(move.seed) || move.seed < 0) return null;
      return fresh(move.level, move.seed);
    }
    if (s.outcome !== null) return null;
    const l = buildLayout(s.level, s.seed);
    const t = (move as { tile?: unknown })?.tile;
    if (!Number.isInteger(t) || (t as number) < 0 || (t as number) >= l.tiles.length) return null;
    const tile = t as number;
    switch (move.kind) {
      case 'turn': {
        // Your own tiles in your hand; any tile once it's on the river.
        if (s.at[tile] < 0 && l.tiles[tile].owner !== player) return null;
        const rot = s.rot.slice();
        rot[tile] = (rot[tile] + 1) % 4;
        return settle({ ...s, rot });
      }
      case 'place': {
        const c = move.cell;
        if (l.tiles[tile].owner !== player || s.at[tile] >= 0) return null;
        if (!Number.isInteger(c) || c < 0 || c >= l.n * l.n || l.rocks.includes(c) || s.at.includes(c)) return null;
        const at = s.at.slice();
        at[tile] = c;
        return settle({ ...s, at });
      }
      case 'lift': {
        if (s.at[tile] < 0) return null;
        const at = s.at.slice();
        at[tile] = -1;
        return { ...s, at };
      }
      default:
        return null;
    }
  },
};
