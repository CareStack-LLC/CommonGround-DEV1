import type { GameDef, Outcome, Player } from './types';

/**
 * Word Hunt: a shared word search. Both people hunt at the same time; a
 * word you find is circled in your colour on both screens. Co-op: the
 * puzzle is done when every word is found.
 *
 * The grid is never sent. Both devices build it from (level, theme, seed),
 * so the synced state is tiny and only holds ids and numbers.
 */

export const WH_LEVELS = ['easy', 'medium', 'hard'] as const;
export type WHLevel = (typeof WH_LEVELS)[number];

interface LevelSpec { size: number; count: number; maxLen: number; dirs: [number, number][]; label: string; hint: string }
const ACROSS: [number, number] = [1, 0];
const DOWN: [number, number] = [0, 1];
export const WH_LEVEL_SPEC: Record<WHLevel, LevelSpec> = {
  easy: { size: 6, count: 4, maxLen: 6, dirs: [ACROSS], label: 'Easy', hint: 'Ages 6–7' },
  medium: { size: 9, count: 7, maxLen: 8, dirs: [ACROSS, DOWN], label: 'Medium', hint: 'Ages 7–9' },
  hard: {
    size: 12, count: 12, maxLen: 10, label: 'Hard', hint: 'Ages 9–12',
    dirs: [ACROSS, DOWN, [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]],
  },
};

export const WH_THEMES = ['animals', 'ocean', 'space', 'food', 'nature', 'sports'] as const;
export type WHTheme = (typeof WH_THEMES)[number];
export const WH_THEME_LABELS: Record<WHTheme, string> = {
  animals: 'Animals', ocean: 'Ocean', space: 'Space', food: 'Food', nature: 'Nature', sports: 'Sports',
};

export const WORDS: Record<WHTheme, string[]> = {
  animals: ['CAT', 'DOG', 'COW', 'PIG', 'FOX', 'OWL', 'BEE', 'HEN', 'BEAR', 'LION', 'FROG', 'DUCK', 'GOAT', 'DEER', 'MOLE', 'SEAL', 'ZEBRA', 'TIGER', 'HORSE', 'SHEEP', 'MOUSE', 'PANDA', 'KOALA', 'CAMEL', 'RABBIT', 'MONKEY', 'TURTLE', 'PARROT', 'GIRAFFE', 'PENGUIN', 'HEDGEHOG', 'KANGAROO', 'ELEPHANT', 'CROCODILE'],
  ocean: ['SEA', 'EEL', 'RAY', 'FISH', 'CRAB', 'WAVE', 'SAND', 'SHIP', 'REEF', 'TIDE', 'SHELL', 'WHALE', 'SQUID', 'CORAL', 'SHARK', 'BEACH', 'OTTER', 'ANCHOR', 'DOLPHIN', 'OCTOPUS', 'SEAWEED', 'LOBSTER', 'JELLYFISH', 'STARFISH', 'SEAHORSE'],
  space: ['SUN', 'SKY', 'MOON', 'STAR', 'MARS', 'ORBIT', 'COMET', 'EARTH', 'VENUS', 'ALIEN', 'SPACE', 'PLANET', 'ROCKET', 'GALAXY', 'SATURN', 'METEOR', 'JUPITER', 'NEPTUNE', 'ECLIPSE', 'ASTEROID', 'TELESCOPE', 'ASTRONAUT'],
  food: ['PIE', 'JAM', 'EGG', 'PEA', 'RICE', 'CAKE', 'SOUP', 'CORN', 'PEAR', 'BREAD', 'APPLE', 'GRAPE', 'LEMON', 'MANGO', 'PASTA', 'PIZZA', 'HONEY', 'BANANA', 'CARROT', 'CHEESE', 'COOKIE', 'MUFFIN', 'NOODLE', 'TOMATO', 'PANCAKE', 'SANDWICH', 'BROCCOLI'],
  nature: ['SUN', 'MUD', 'TREE', 'LEAF', 'RAIN', 'WIND', 'SNOW', 'ROCK', 'POND', 'SEED', 'CLOUD', 'RIVER', 'GRASS', 'STORM', 'FLOWER', 'FOREST', 'BRANCH', 'GARDEN', 'MEADOW', 'RAINBOW', 'MOUNTAIN', 'BUTTERFLY', 'WATERFALL'],
  sports: ['RUN', 'BAT', 'NET', 'BALL', 'GOAL', 'SWIM', 'KICK', 'JUMP', 'RACE', 'SKATE', 'TEAM', 'DANCE', 'TENNIS', 'SOCCER', 'HOCKEY', 'CYCLING', 'RUGBY', 'CRICKET', 'BASEBALL', 'FOOTBALL', 'SKIPPING', 'GYMNASTICS', 'BASKETBALL'],
};

/**
 * Filler letters must never spell something unkind by accident. Any of
 * these, in any direction, is broken up by changing a filler letter.
 */
export const WH_BLOCKED = [
  'ASS', 'SEX', 'FUK', 'FUC', 'FCK', 'SHIT', 'DICK', 'COCK', 'CUM', 'TIT', 'PISS', 'DAMN', 'HELL', 'KILL', 'DIE',
  'DEAD', 'GUN', 'POO', 'POOP', 'CRAP', 'SUCK', 'HATE', 'NAZI', 'FAG', 'SLUT', 'WHORE', 'BITCH', 'PENIS', 'PORN',
  'BUTT', 'FAT', 'UGLY', 'DUMB', 'STUPID', 'NUDE', 'BOOB', 'WTF', 'HOE', 'JERK', 'IDIOT', 'LOSER',
];
const ALL_DIRS: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]];
/** Common letters, so the grid looks like words; vowels a bit rarer to make fewer accidental words. */
const FILLER = 'BCDFGHJKLMNPRSTVWYZBCDGHKLMNPRSTAEIOU';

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

export interface PlacedWord { word: string; start: number; end: number; cells: number[] }
export interface WHPuzzle { size: number; letters: string; words: PlacedWord[] }

/**
 * The first blocked word in the grid, as its cells, skipping ones made only
 * of real puzzle words (SHELL contains HELL; that one is fine).
 */
function scanBlocked(grid: string[], size: number, fixed: Set<number>): number[] | null {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      for (const [dx, dy] of ALL_DIRS) {
        let s = '';
        const cells: number[] = [];
        for (let k = 0; k < 6; k += 1) {
          const cx = x + dx * k, cy = y + dy * k;
          if (cx < 0 || cy < 0 || cx >= size || cy >= size) break;
          s += grid[cy * size + cx];
          cells.push(cy * size + cx);
          if (s.length >= 3 && WH_BLOCKED.includes(s) && !cells.every((c) => fixed.has(c))) return cells.slice();
        }
      }
    }
  }
  return null;
}

const cache = new Map<string, WHPuzzle>();

/** Build the puzzle for (level, theme, seed). Same answer on every device. */
export function buildPuzzle(level: WHLevel, theme: WHTheme, seed: number): WHPuzzle {
  const key = `${level}|${theme}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = WH_LEVEL_SPEC[level];
  const { size } = spec;
  const rand = rng(seed);
  const pool = WORDS[theme].filter((w) => w.length >= 3 && w.length <= Math.min(spec.maxLen, size));
  // Shuffle the theme's words.
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const grid: string[] = Array(size * size).fill('');
  const words: PlacedWord[] = [];
  // Pick at random, then place the picked words longest first (they're
  // hardest to fit); the rest of the pool stands by in case one won't fit.
  const picked = pool.slice(0, spec.count).sort((x, y) => y.length - x.length);
  const order = [...picked, ...pool.slice(spec.count)];
  for (const word of order) {
    if (words.length >= spec.count) break;
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const [dx, dy] = spec.dirs[Math.floor(rand() * spec.dirs.length)];
      const x0 = Math.floor(rand() * size), y0 = Math.floor(rand() * size);
      const x1 = x0 + dx * (word.length - 1), y1 = y0 + dy * (word.length - 1);
      if (x1 < 0 || y1 < 0 || x1 >= size || y1 >= size) continue;
      const cells: number[] = [];
      let ok = true;
      for (let k = 0; k < word.length; k += 1) {
        const c = (y0 + dy * k) * size + (x0 + dx * k);
        if (grid[c] !== '' && grid[c] !== word[k]) { ok = false; break; }
        cells.push(c);
      }
      if (!ok) continue;
      // Crossing is fine, but not a word hiding inside another one.
      if (words.some((w) => cells.every((c) => w.cells.includes(c)))) continue;
      cells.forEach((c, k) => { grid[c] = word[k]; });
      words.push({ word, start: cells[0], end: cells[cells.length - 1], cells });
      break;
    }
  }
  const fixed = new Set(words.flatMap((w) => w.cells));
  for (let i = 0; i < grid.length; i += 1) if (grid[i] === '') grid[i] = FILLER[Math.floor(rand() * FILLER.length)];
  for (let guard = 0; guard < 500; guard += 1) {
    const bad = scanBlocked(grid, size, fixed);
    if (!bad) break;
    const free = bad.find((c) => !fixed.has(c))!;
    grid[free] = FILLER[(FILLER.indexOf(grid[free]) + 7) % FILLER.length];
  }
  // Words in reading order for the list.
  words.sort((a, b) => a.word.localeCompare(b.word));
  const puzzle = { size, letters: grid.join(''), words };
  if (cache.size > 30) cache.clear();
  cache.set(key, puzzle);
  return puzzle;
}

/** The cells on the straight line from a to b, or null if it isn't straight. */
export function lineCells(size: number, a: number, b: number): number[] | null {
  const ax = a % size, ay = Math.floor(a / size), bx = b % size, by = Math.floor(b / size);
  const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
  const len = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  if (!(ax === bx || ay === by || Math.abs(bx - ax) === Math.abs(by - ay))) return null;
  const out: number[] = [];
  for (let k = 0; k <= len; k += 1) out.push((ay + dy * k) * size + (ax + dx * k));
  return out;
}

export interface WHState {
  level: WHLevel;
  theme: WHTheme;
  seed: number;
  /** Indices into the puzzle's words, in the order they were found. */
  found: number[];
  /** Who found each word in `found`. */
  finders: Player[];
  turn: Player;
  outcome: Outcome;
}
export type WHMove =
  | { kind: 'find'; a: number; b: number }
  | { kind: 'new'; level: WHLevel; theme: WHTheme; seed: number };

export const wordHunt: GameDef<WHState, WHMove> = {
  id: 'word-hunt',
  title: 'Word Hunt',
  howTo: 'Find the hidden words together. Drag from the first letter to the last, or tap both ends.',
  init: (seed) => ({ level: 'easy', theme: 'animals', seed: seed >>> 0, found: [], finders: [], turn: 0, outcome: null }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    if (move?.kind === 'new') {
      if (!(WH_LEVELS as readonly string[]).includes(move.level) || !(WH_THEMES as readonly string[]).includes(move.theme)) return null;
      if (!Number.isSafeInteger(move.seed) || move.seed < 0) return null;
      return { level: move.level, theme: move.theme, seed: move.seed, found: [], finders: [], turn: 0, outcome: null };
    }
    if (move?.kind !== 'find' || s.outcome !== null) return null;
    const p = buildPuzzle(s.level, s.theme, s.seed);
    const n = p.size * p.size;
    if (!Number.isInteger(move.a) || !Number.isInteger(move.b) || move.a < 0 || move.b < 0 || move.a >= n || move.b >= n) return null;
    const i = p.words.findIndex((w) => (w.start === move.a && w.end === move.b) || (w.start === move.b && w.end === move.a));
    if (i < 0 || s.found.includes(i)) return null;
    const found = [...s.found, i];
    const finders = [...s.finders, player];
    return { ...s, found, finders, outcome: found.length === p.words.length ? 'draw' : null };
  },
};
