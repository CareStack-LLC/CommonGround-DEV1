import type { GameDef, Player } from './types';

/**
 * Spot It Together: each player sees a different version of the same
 * scene, and you find the differences by describing what you see to each
 * other ("Is there a cat on your floor?"). Tapping a difference on either
 * screen circles it on both. Co-op: done when every difference is found.
 *
 * A scene is a set of spots (the clock, the cat, the kettle…), each drawn
 * in one of a few looks. A round picks a look for every spot and, for the
 * differences, a second look for one player's version. Everything comes
 * from (scene, level, seed), so the same scene plays differently each
 * round and the same round is identical on both devices. The drawings live
 * in components/kidcoms/games/spot-it-scenes.tsx; this file holds only the
 * spots' names, sizes and where they are (in an 800 × 520 picture).
 */

export const SI_SCENES = ['kitchen', 'beach', 'space'] as const;
export type SIScene = (typeof SI_SCENES)[number];
export const SI_LEVELS = ['easy', 'medium', 'hard'] as const;
export type SILevel = (typeof SI_LEVELS)[number];

export const SI_W = 800;
export const SI_H = 520;

export interface SISpot {
  /** "the clock": used in talk prompts, hints and screen-reader labels. */
  name: string;
  /** A question to ask the other player about it. */
  ask: string;
  /** Big spots are easy to see; small ones are for older children. */
  size: 'big' | 'small';
  /** How many looks it has (look 0 is the usual one). */
  looks: number;
  /** Where it is: x, y, width, height. */
  box: [number, number, number, number];
}

export const SI_SPEC: Record<SILevel, { diffs: number; label: string; hint: string; big: number }> = {
  easy: { diffs: 3, label: '3 big ones', hint: 'Ages 5–7', big: 3 },
  medium: { diffs: 5, label: '5 differences', hint: 'Ages 7–9', big: 2 },
  hard: { diffs: 7, label: '7 small ones', hint: 'Ages 9–12', big: 0 },
};

export const SI_SCENE_NAMES: Record<SIScene, string> = { kitchen: 'Busy kitchen', beach: 'Sunny beach', space: 'Space station' };

const s = (name: string, ask: string, size: 'big' | 'small', looks: number, box: [number, number, number, number]): SISpot =>
  ({ name, ask, size, looks, box });

export const SI_SPOTS: Record<SIScene, SISpot[]> = {
  kitchen: [
    s('the window', 'What can you see out of your window?', 'big', 3, [520, 40, 200, 150]),
    s('the clock', 'What time does your clock say?', 'small', 3, [380, 40, 90, 90]),
    s('the cat', 'Is there a cat on your floor? What colour?', 'big', 3, [560, 400, 150, 100]),
    s('the fruit bowl', 'What fruit is in your bowl?', 'big', 3, [140, 300, 140, 80]),
    s('the kettle', 'What colour is your kettle?', 'big', 3, [40, 160, 100, 100]),
    s('the plant', 'Does your plant have flowers?', 'small', 2, [730, 210, 60, 110]),
    s('the pot', 'Is your pot steaming?', 'small', 2, [180, 150, 110, 110]),
    s('the mug', 'Is there a spoon in your mug?', 'small', 2, [310, 320, 60, 60]),
    s('the fish bowl', 'How many fish are in your fish bowl?', 'small', 3, [420, 290, 90, 90]),
    s('the cupboard', 'Is your cupboard door open?', 'big', 2, [30, 20, 200, 110]),
    s('the rug', 'What pattern is on your rug?', 'small', 3, [240, 450, 260, 60]),
    s('the cookie jar', 'Are there cookies in your jar?', 'small', 2, [380, 160, 70, 80]),
  ],
  beach: [
    s('the sun', 'What is your sun doing?', 'big', 3, [620, 20, 140, 140]),
    s('the boat', 'What colour is your boat\'s sail?', 'big', 3, [300, 90, 130, 130]),
    s('the crab', 'Is there a crab? What colour?', 'big', 3, [600, 420, 110, 80]),
    s('the umbrella', 'What colours are on your umbrella?', 'big', 3, [60, 190, 190, 200]),
    s('the sandcastle', 'Does your sandcastle have a flag?', 'small', 2, [400, 330, 140, 120]),
    s('the seagulls', 'How many seagulls are flying?', 'small', 3, [120, 30, 160, 70]),
    s('the beach ball', 'What colour is your beach ball?', 'small', 3, [300, 410, 70, 70]),
    s('the starfish', 'How many starfish can you count?', 'small', 3, [540, 440, 70, 70]),
    s('the kite', 'Is there a kite in your sky?', 'big', 2, [450, 20, 110, 150]),
    s('the towel', 'What pattern is on your towel?', 'small', 3, [60, 420, 200, 80]),
    s('the lighthouse', 'What colour are the stripes on your lighthouse?', 'small', 3, [700, 160, 70, 140]),
    s('the bucket', 'What colour is your bucket?', 'small', 3, [560, 330, 60, 70]),
  ],
  space: [
    s('the planet', 'Does your planet have rings?', 'big', 3, [560, 40, 200, 150]),
    s('the astronaut', 'What colour is the astronaut\'s helmet?', 'big', 3, [90, 250, 150, 200]),
    s('the robot', 'How many antennas does your robot have?', 'big', 3, [580, 300, 140, 190]),
    s('the screen', 'What is on your screen?', 'big', 3, [300, 220, 200, 130]),
    s('the rocket', 'Is your rocket\'s fire on?', 'small', 2, [400, 40, 90, 140]),
    s('the moon', 'How many craters does your moon have?', 'small', 3, [250, 40, 110, 110]),
    s('the lights', 'What colour are your lights?', 'small', 3, [300, 375, 200, 30]),
    s('the floating snack', 'What snack is floating by?', 'small', 3, [500, 210, 70, 70]),
    s('the alien', 'Is there an alien waving at your window?', 'big', 2, [40, 40, 160, 150]),
    s('the plant pod', 'Does your space plant have a flower?', 'small', 2, [250, 410, 60, 90]),
    s('the stars', 'Is there a shooting star?', 'small', 2, [200, 160, 90, 60]),
    s('the flag', 'What is on your flag?', 'small', 3, [730, 220, 60, 80]),
  ],
};

export const SI_MAX_SPOTS = 16;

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
function shuffle<T>(arr: T[], r: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export interface SIRound {
  /** The spots that differ (indexes into SI_SPOTS[scene]). */
  diffs: number[];
  /** The look of every spot in each player's version: [host's, guest's]. */
  looks: [number[], number[]];
}

const cache = new Map<string, SIRound>();
/** The round for (scene, level, seed). Same answer on every device. */
export function buildRound(scene: SIScene, level: SILevel, seed: number): SIRound {
  const key = `${scene}|${level}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spots = SI_SPOTS[scene];
  const spec = SI_SPEC[level];
  const r = rng(seed);
  const order = shuffle(spots.map((_, i) => i), r);
  // Easy wants big spots; hard wants small ones first, then big to make up the number.
  const big = order.filter((i) => spots[i].size === 'big');
  const small = order.filter((i) => spots[i].size === 'small');
  const pool = level === 'easy' ? [...big, ...small] : level === 'hard' ? [...small, ...big] : [...big.slice(0, spec.big), ...small, ...big.slice(spec.big)];
  const diffs = pool.slice(0, spec.diffs).sort((a, b) => a - b);
  const a = spots.map((sp) => Math.floor(r() * sp.looks));
  const b = a.slice();
  for (const i of diffs) {
    const n = spots[i].looks;
    b[i] = (a[i] + 1 + Math.floor(r() * (n - 1))) % n;
  }
  // Half the time the guest has the "usual" picture instead.
  const looks: [number[], number[]] = r() < 0.5 ? [a, b] : [b, a];
  const round = { diffs, looks };
  cache.set(key, round);
  return round;
}

/** Which spot is at (x, y) in the picture: the smallest box that holds the point. */
export function spotAt(scene: SIScene, x: number, y: number): number | null {
  let best: number | null = null, area = Infinity;
  SI_SPOTS[scene].forEach((sp, i) => {
    const [bx, by, w, h] = sp.box;
    if (x >= bx && x <= bx + w && y >= by && y <= by + h && w * h < area) { best = i; area = w * h; }
  });
  return best;
}

export interface SIState {
  scene: SIScene;
  level: SILevel;
  seed: number;
  /** Differences found so far, and who found each. */
  found: number[];
  finders: Player[];
  turn: Player;
  outcome: 'draw' | null;
}

export type SIMove =
  | { kind: 'tap'; spot: number }
  | { kind: 'new'; scene: SIScene; level: SILevel; seed: number };

function fresh(scene: SIScene, level: SILevel, seed: number): SIState {
  return { scene, level, seed, found: [], finders: [], turn: 0, outcome: null };
}

export const spotIt: GameDef<SIState, SIMove> = {
  id: 'spot-it',
  title: 'Spot It Together',
  howTo: 'Your pictures are a little different. Tell each other what you see, and tap the things that are different.',
  init: (seed) => fresh('kitchen', 'easy', seed >>> 0),
  turn: (st) => st.turn,
  outcome: (st) => st.outcome,
  applyMove(st, move, player) {
    if (move?.kind === 'new') {
      if (!(SI_SCENES as readonly string[]).includes(move.scene) || !(SI_LEVELS as readonly string[]).includes(move.level)) return null;
      if (!Number.isSafeInteger(move.seed) || move.seed < 0) return null;
      return fresh(move.scene, move.level, move.seed);
    }
    if (move?.kind !== 'tap' || st.outcome !== null) return null;
    const spot = move.spot;
    if (!Number.isInteger(spot) || spot < 0 || spot >= SI_SPOTS[st.scene].length) return null;
    const round = buildRound(st.scene, st.level, st.seed);
    if (!round.diffs.includes(spot) || st.found.includes(spot)) return null;
    const found = [...st.found, spot];
    return {
      ...st, found, finders: [...st.finders, player],
      outcome: found.length === round.diffs.length ? 'draw' : null,
    };
  },
};
