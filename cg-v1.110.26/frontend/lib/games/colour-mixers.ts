import type { GameDef, Outcome, Player } from './types';

/**
 * Colour Mixers: a painting with blank patches. Each player holds
 * different paints, so you can only finish it together.
 *
 * - Match (ages 3–5): six colours, three each. Pick a patch, then the
 *   colour it needs. If your partner has it, their pot wiggles.
 * - Mix (ages 5–8): one primary each, plus white. Drop paints into the
 *   shared pot to make the colour ("red and yellow make orange").
 * - Shade (ages 8–12): two paints each. Match exact shades by mixing
 *   amounts; a meter shows how close you are, and close enough counts.
 *
 * Every paint has a shape as well as a colour, for colour-blind players.
 */

export const CM_LEVELS = ['match', 'mix', 'shade'] as const;
export type CMLevel = (typeof CM_LEVELS)[number];
export const CM_LEVEL_LABELS: Record<CMLevel, { label: string; hint: string }> = {
  match: { label: 'Match', hint: 'Ages 3–5' },
  mix: { label: 'Mix', hint: 'Ages 5–8' },
  shade: { label: 'Shade', hint: 'Ages 8–12' },
};

export type Shape = 'circle' | 'triangle' | 'star' | 'leaf' | 'square' | 'heart' | 'diamond';
export interface Paint { id: string; name: string; rgb: [number, number, number]; shape: Shape }

/** Colours for Match. */
export const MATCH_PAINTS: Paint[] = [
  { id: 'red', name: 'Red', rgb: [229, 56, 59], shape: 'circle' },
  { id: 'orange', name: 'Orange', rgb: [247, 127, 0], shape: 'triangle' },
  { id: 'yellow', name: 'Yellow', rgb: [255, 200, 0], shape: 'star' },
  { id: 'green', name: 'Green', rgb: [45, 164, 78], shape: 'leaf' },
  { id: 'blue', name: 'Blue', rgb: [31, 122, 224], shape: 'square' },
  { id: 'purple', name: 'Purple', rgb: [142, 68, 222], shape: 'heart' },
];
/** Paints for Mix and Shade, in pot order [red, yellow, blue, white]. */
export const MIX_PAINTS: Paint[] = [
  { id: 'red', name: 'Red', rgb: [229, 56, 59], shape: 'circle' },
  { id: 'yellow', name: 'Yellow', rgb: [255, 214, 0], shape: 'star' },
  { id: 'blue', name: 'Blue', rgb: [31, 122, 224], shape: 'square' },
  { id: 'white', name: 'White', rgb: [255, 255, 255], shape: 'diamond' },
];
/** Drops of [red, yellow, blue, white]. */
export type Pot = [number, number, number, number];
export const MAX_DROPS = 8;

/**
 * The colour of a pot of paint. Red, yellow and blue mix like paint (red +
 * yellow = orange), using the corners of an RYB colour cube; white lightens.
 */
export function potColour(pot: Pot): [number, number, number] {
  const [r, y, b, w] = pot;
  const total = r + y + b + w;
  if (total === 0) return [255, 255, 255];
  const m = Math.max(r, y, b);
  let rgb: [number, number, number] = [1, 1, 1];
  if (m > 0) {
    const R = r / m, Y = y / m, B = b / m;
    // RYB cube corners (Gossett & Chen), mixed by trilinear interpolation.
    const c = {
      w: [1, 1, 1], r: [0.9, 0.13, 0.13], y: [1, 0.85, 0], b: [0.12, 0.42, 0.85],
      o: [1, 0.5, 0], p: [0.5, 0.15, 0.6], g: [0.1, 0.65, 0.25], k: [0.2, 0.094, 0],
    };
    const mix = (i: number) =>
      c.w[i] * (1 - R) * (1 - Y) * (1 - B) + c.r[i] * R * (1 - Y) * (1 - B) + c.y[i] * (1 - R) * Y * (1 - B) +
      c.b[i] * (1 - R) * (1 - Y) * B + c.o[i] * R * Y * (1 - B) + c.p[i] * R * (1 - Y) * B +
      c.g[i] * (1 - R) * Y * B + c.k[i] * R * Y * B;
    rgb = [mix(0), mix(1), mix(2)];
  }
  const white = w / total;
  const tint = (v: number) => Math.round(255 * (v * (1 - white) + white));
  return [tint(rgb[0]), tint(rgb[1]), tint(rgb[2])];
}

/** 0..1: how close two colours are (1 = the same). */
export function closeness(a: [number, number, number], b: [number, number, number]): number {
  // Weighted RGB distance ("redmean"), a cheap stand-in for how people see colour.
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  const d = Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
  return Math.max(0, 1 - d / 765);
}
/** How close a pot must be to count. */
export const CLOSE_ENOUGH: Record<'mix' | 'shade', number> = { mix: 0.97, shade: 0.93 };

// ── Paintings ────────────────────────────────────────────────────────────

const f = (v: number) => Math.round(v * 10) / 10;
const ell = (cx: number, cy: number, rx: number, ry: number) =>
  `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;
const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
const line = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}`;
const wedge = (cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) => {
  const p = (r: number, a: number) => `${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)}`;
  return `M${p(r0, a0)}L${p(r1, a0)}A${r1} ${r1} 0 0 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z`;
};

export interface Painting { id: string; title: string; patches: string[]; lines: string[] }

export const PAINTINGS: Painting[] = [
  {
    id: 'balloons', title: 'Balloons',
    patches: [ell(150, 180, 70, 90), ell(290, 140, 70, 90), ell(430, 190, 70, 90), ell(570, 140, 70, 90), ell(220, 330, 60, 78), ell(650, 300, 60, 78)],
    lines: [line([[150, 270], [260, 560]]), line([[290, 230], [300, 560]]), line([[430, 280], [360, 560]]), line([[570, 230], [380, 560]]), line([[220, 408], [270, 560]]), line([[650, 378], [400, 560]])],
  },
  {
    id: 'kites', title: 'Kites',
    patches: [
      poly([[180, 60], [260, 160], [180, 160]]), poly([[180, 60], [100, 160], [180, 160]]),
      poly([[180, 160], [260, 160], [180, 300]]), poly([[180, 160], [100, 160], [180, 300]]),
      poly([[560, 120], [660, 240], [560, 240]]), poly([[560, 120], [460, 240], [560, 240]]),
      poly([[560, 240], [660, 240], [560, 400]]), poly([[560, 240], [460, 240], [560, 400]]),
    ],
    lines: [line([[180, 300], [220, 420], [180, 520], [230, 590]]), line([[560, 400], [520, 480], [570, 560], [540, 600]])],
  },
  {
    id: 'window', title: 'Round window',
    patches: [
      ...Array.from({ length: 6 }, (_, i) => wedge(400, 300, 90, 240, (i * Math.PI) / 3 - Math.PI / 2, ((i + 1) * Math.PI) / 3 - Math.PI / 2)),
      ell(400, 300, 90, 90),
    ],
    lines: [],
  },
  {
    id: 'quilt', title: 'Patchwork quilt',
    patches: [
      poly([[130, 90], [310, 90], [310, 270], [130, 270]]), poly([[310, 90], [490, 90], [490, 270], [310, 270]]),
      poly([[490, 90], [670, 90], [670, 270], [490, 270]]), poly([[130, 270], [310, 270], [310, 450], [130, 450]]),
      poly([[310, 270], [490, 270], [490, 450], [310, 450]]), poly([[490, 270], [670, 270], [670, 450], [490, 450]]),
    ],
    lines: [line([[150, 110], [290, 250]]), line([[510, 290], [650, 430]]), line([[400, 110], [400, 250]])],
  },
  {
    id: 'fish', title: 'Rainbow fish',
    patches: [
      'M120 300C160 170 300 150 330 160L330 440C300 450 160 430 120 300Z',
      'M330 160C380 145 430 145 470 155L470 445C430 455 380 455 330 440Z',
      'M470 155C520 170 560 200 590 240L590 360C560 400 520 430 470 445Z',
      poly([[590, 240], [720, 150], [700, 300], [720, 450], [590, 360]]),
      ell(225, 260, 26, 26),
      poly([[380, 150], [460, 70], [470, 155]]),
    ],
    lines: [line([[150, 330], [200, 345]])],
  },
];

// ── Rules ────────────────────────────────────────────────────────────────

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
function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface CMRound {
  /** Paint ids each player holds (from MATCH_PAINTS or MIX_PAINTS). */
  hands: [string[], string[]];
  /** Per patch: the colour it needs (and, for Mix and Shade, one recipe that makes it). */
  targets: { rgb: [number, number, number]; paint?: string; recipe?: Pot }[];
}

const cache = new Map<string, CMRound>();

/** Who holds which paints, and what colour each patch needs. Same on every device. */
export function buildRound(level: CMLevel, painting: number, seed: number): CMRound {
  const key = `${level}|${painting}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rand = rng(seed);
  const count = PAINTINGS[painting].patches.length;
  let round: CMRound;
  if (level === 'match') {
    const ids = shuffle(MATCH_PAINTS.map((p) => p.id), rand);
    const hands: [string[], string[]] = [ids.slice(0, 3), ids.slice(3)];
    // Alternate the two hands so both people are needed, then shuffle.
    const need = shuffle(Array.from({ length: count }, (_, i) => hands[i % 2][Math.floor(i / 2) % 3]), rand);
    round = { hands, targets: need.map((id) => ({ rgb: MATCH_PAINTS.find((p) => p.id === id)!.rgb, paint: id })) };
  } else {
    let hands: [string[], string[]];
    let recipes: Pot[];
    if (level === 'mix') {
      // One primary each, plus white; targets use one or two drops of each.
      const [a, b] = shuffle([0, 1, 2], rand);
      hands = [[MIX_PAINTS[a].id, 'white'], [MIX_PAINTS[b].id, 'white']];
      const pot = (pa: number, pb: number, w: number): Pot => {
        const out: Pot = [0, 0, 0, w];
        out[a] += pa;
        out[b] += pb;
        return out;
      };
      recipes = [pot(1, 0, 0), pot(0, 1, 0), pot(1, 1, 0), pot(1, 0, 1), pot(0, 1, 1), pot(1, 1, 1), pot(2, 1, 0), pot(1, 2, 0)];
    } else {
      // Two paints each; targets need amounts from both people.
      const ids = shuffle([0, 1, 2, 3], rand);
      hands = [[MIX_PAINTS[ids[0]].id, MIX_PAINTS[ids[1]].id], [MIX_PAINTS[ids[2]].id, MIX_PAINTS[ids[3]].id]];
      recipes = [
        [2, 1, 0, 0], [1, 2, 0, 0], [0, 2, 1, 0], [0, 1, 2, 0], [2, 0, 1, 0], [1, 0, 2, 0], [1, 1, 0, 2], [0, 1, 1, 2],
        [1, 0, 1, 2], [2, 1, 0, 1], [0, 2, 1, 1], [1, 0, 2, 1], [1, 1, 1, 3], [2, 2, 0, 1],
      ];
    }
    const picked = shuffle(recipes, rand).slice(0, count);
    while (picked.length < count) picked.push(recipes[picked.length % recipes.length]);
    round = { hands, targets: picked.map((recipe) => ({ rgb: potColour(recipe), recipe })) };
  }
  if (cache.size > 30) cache.clear();
  cache.set(key, round);
  return round;
}

export interface CMState {
  level: CMLevel;
  painting: number;
  seed: number;
  /** Per patch: who painted it, or null. */
  filled: (Player | null)[];
  /** The patch you're both working on. */
  sel: number | null;
  /** The shared mixing pot: drops of [red, yellow, blue, white]. */
  pot: Pot;
  turn: Player;
  outcome: Outcome;
}
export type CMMove =
  | { kind: 'select'; patch: number }
  | { kind: 'drop'; paint: string }
  | { kind: 'empty' }
  | { kind: 'paint' }
  | { kind: 'new'; level: CMLevel; painting: number; seed: number };

function fresh(level: CMLevel, painting: number, seed: number): CMState {
  return { level, painting, seed, filled: PAINTINGS[painting].patches.map(() => null), sel: null, pot: [0, 0, 0, 0], turn: 0, outcome: null };
}
function fill(s: CMState, player: Player): CMState {
  const filled = s.filled.slice();
  filled[s.sel!] = player;
  return { ...s, filled, sel: null, pot: [0, 0, 0, 0], outcome: filled.every((v) => v !== null) ? 'draw' : null };
}

export const colourMixers: GameDef<CMState, CMMove> = {
  id: 'colour-mixers',
  title: 'Colour Mixers',
  howTo: 'Pick a patch and paint it the colour it needs. You each hold different paints, so work together.',
  init: (seed) => fresh('match', (seed >>> 0) % PAINTINGS.length, seed >>> 0),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    if (move?.kind === 'new') {
      if (!(CM_LEVELS as readonly string[]).includes(move.level)) return null;
      if (!Number.isInteger(move.painting) || move.painting < 0 || move.painting >= PAINTINGS.length) return null;
      if (!Number.isSafeInteger(move.seed) || move.seed < 0) return null;
      return fresh(move.level, move.painting, move.seed);
    }
    if (s.outcome !== null) return null;
    const round = buildRound(s.level, s.painting, s.seed);
    switch (move?.kind) {
      case 'select': {
        const p = move.patch;
        if (!Number.isInteger(p) || p < 0 || p >= s.filled.length || s.filled[p] !== null || s.sel === p) return null;
        return { ...s, sel: p, pot: [0, 0, 0, 0] };
      }
      case 'drop': {
        if (s.sel === null || typeof move.paint !== 'string' || !round.hands[player].includes(move.paint)) return null;
        if (s.level === 'match') {
          // The right colour paints the patch; any other does nothing.
          return round.targets[s.sel].paint === move.paint ? fill(s, player) : null;
        }
        const i = MIX_PAINTS.findIndex((p) => p.id === move.paint);
        if (i < 0 || s.pot.reduce((a, b) => a + b, 0) >= MAX_DROPS) return null;
        const pot = s.pot.slice() as Pot;
        pot[i] += 1;
        return { ...s, pot };
      }
      case 'empty':
        if (s.pot.every((v) => v === 0)) return null;
        return { ...s, pot: [0, 0, 0, 0] };
      case 'paint': {
        if (s.level === 'match' || s.sel === null || s.pot.every((v) => v === 0)) return null;
        const c = closeness(potColour(s.pot), round.targets[s.sel].rgb);
        return c >= CLOSE_ENOUGH[s.level] ? fill(s, player) : null;
      }
      default:
        return null;
    }
  },
};
