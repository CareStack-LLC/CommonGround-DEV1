/**
 * River Run: Milo (otter) and Pico (tern) deliver the post down
 * Brightwater's river, together, on a call.
 *
 * Milo swims in three water lanes; Pico flies in the three sky lanes above
 * him. Letters float in the water (only Milo can grab them) or in the sky
 * (only Pico). A letter counts when it reaches a house: both of you must
 * pass through the house's window lane together. Bumping a log, rock,
 * gull or bridge never ends the run: you wobble and drop back, and
 * travelling in the same lane as your partner pulls you level again.
 *
 * Sync (messages of type 'cg-river'): the river is built from a shared
 * seed, so both devices see the same letters and obstacles. Each device
 * moves its own character and reports where it is; grabbed letters are
 * announced so they vanish on both screens; the host decides each
 * delivery from both players' reports at the house.
 *
 * Pure logic only (no React, no DOM), so it runs under node --test.
 */

export type Role = 0 | 1;
export type Level = 'prek' | 'k2' | 'g36';
export type Layer = 'water' | 'sky';
export type Who = 'milo' | 'pico';

export interface LevelSpec {
  id: Level;
  name: string;
  blurb: string;
  speed: number; // metres per second
  bag: number; // letters to deliver
  actions: boolean; // jump / swoop
  bridges: boolean;
  rapids: boolean;
  obstacles: number; // per 40 m chunk
  wideWindows: boolean; // a house window spans two lanes
}

export const LEVELS: LevelSpec[] = [
  { id: 'prek', name: 'Little river', blurb: 'Slow water and big letters. Just change lanes.', speed: 6, bag: 10, actions: false, bridges: false, rapids: false, obstacles: 1, wideWindows: true },
  { id: 'k2', name: 'Busy river', blurb: 'Jump logs, swoop under bridges.', speed: 8.5, bag: 25, actions: true, bridges: true, rapids: false, obstacles: 2, wideWindows: false },
  { id: 'g36', name: 'Rapids', blurb: 'Fast water and rapids. A long post round.', speed: 11, bag: 50, actions: true, bridges: true, rapids: true, obstacles: 3, wideWindows: false },
];
export const LEVEL_IDS = LEVELS.map((l) => l.id);
export const levelOf = (id: Level): LevelSpec => LEVELS.find((l) => l.id === id) ?? LEVELS[1];

export const LANES = 3;
export const LANE_W = 2.4;
export const laneX = (lane: number) => (lane - 1) * LANE_W;
export const CHUNK = 40;
export const START_CLEAR = 60; // metres with nothing in them at the start
export const HOUSE_EVERY = 4; // chunks
export const ACT_S = 0.75; // a jump or swoop
export const HIT_LAG = 5;
export const MAX_LAG = 18;
export const CATCH_UP = 0.6; // m/s on your own
export const PULL = 3.2; // m/s beside your partner
export const PULL_RANGE = 20; // follow in your partner's wake, up to this far behind
export const HIT_GRACE_S = 1.1;
export const LATERAL_SPEED = 10;

export const layerOf = (who: Who): Layer => (who === 'milo' ? 'water' : 'sky');

// ── The river ────────────────────────────────────────────────────────────

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ItemKind = 'letter' | 'log' | 'rock' | 'gull' | 'bridge' | 'house' | 'rapids';
export interface Item {
  id: number;
  z: number;
  kind: ItemKind;
  layer: Layer;
  lane: number; // -1 for things across the whole river
  /** Houses: the bank (−1 left, 1 right) and the window lanes. */
  side?: -1 | 1;
  lanes?: number[];
  look: number; // 0..1, for colours and variety
}

const OBSTACLES: Record<Layer, ItemKind[]> = { water: ['log', 'rock'], sky: ['gull'] };

const chunkCache = new Map<string, Item[]>();
/** Everything in one 40 m stretch of river; the same on every device for a seed. */
export function chunkItems(seed: number, level: Level, c: number): Item[] {
  const key = `${seed}:${level}:${c}`;
  const hit = chunkCache.get(key);
  if (hit) return hit;
  const spec = levelOf(level);
  const r = rng((seed ^ Math.imul(c + 1, 0x9e3779b1)) >>> 0);
  const z0 = c * CHUNK;
  const items: Item[] = [];
  let n = 0;
  const add = (it: Omit<Item, 'id'>) => items.push({ ...it, id: c * 64 + n++ });
  if (z0 + CHUNK <= START_CLEAR) { chunkCache.set(key, items); return items; }

  // Busy spots: [zFrom, zTo, lane or -1 for all, layer or null for both].
  const taken: [number, number, number, Layer | null][] = [];
  const free = (a: number, b: number, lane: number, layer: Layer | null) =>
    !taken.some(([x, y, l, ly]) => a < y && b > x && (l === -1 || lane === -1 || l === lane) && (ly === null || layer === null || ly === layer));

  if (c % HOUSE_EVERY === 0) {
    const side: -1 | 1 = (c / HOUSE_EVERY) % 2 ? 1 : -1;
    const lanes = spec.wideWindows ? (side < 0 ? [0, 1] : [1, 2]) : [side < 0 ? 0 : 2];
    const z = z0 + 24;
    add({ z, kind: 'house', layer: 'water', lane: -1, side, lanes, look: r() });
    taken.push([z - 12, z + 4, -1, null]); // a clear run-up to the window
  }
  if (spec.rapids && c % 3 === 1) {
    const z = z0 + 6 + r() * 20;
    add({ z, kind: 'rapids', layer: 'water', lane: -1, look: r() });
  }
  if (spec.bridges && r() < 0.3) {
    const z = z0 + 4 + r() * 30;
    if (free(z - 6, z + 6, -1, 'sky')) {
      add({ z, kind: 'bridge', layer: 'sky', lane: -1, look: r() });
      taken.push([z - 6, z + 6, -1, 'sky']);
    }
  }
  // Rows of letters, alternating water and sky so both players have work.
  const rows = 2;
  for (let i = 0; i < rows; i += 1) {
    const layer: Layer = (c + i) % 2 ? 'sky' : 'water';
    const count = 3 + Math.floor(r() * 3);
    for (let tries = 0; tries < 8; tries += 1) {
      const lane = Math.floor(r() * LANES);
      const z = z0 + 2 + r() * (CHUNK - 4 - count * 3);
      if (!free(z - 4, z + count * 3 + 4, lane, layer)) continue;
      for (let k = 0; k < count; k += 1) add({ z: z + k * 3, kind: 'letter', layer, lane, look: r() });
      taken.push([z - 4, z + count * 3 + 4, lane, layer]);
      break;
    }
  }
  // Obstacles: never two in a layer at the same spot, so a lane is always open.
  for (let i = 0; i < spec.obstacles; i += 1) {
    const layer: Layer = r() < 0.6 ? 'water' : 'sky';
    const kinds = OBSTACLES[layer];
    const kind = kinds[Math.floor(r() * kinds.length)];
    for (let tries = 0; tries < 8; tries += 1) {
      const lane = Math.floor(r() * LANES);
      const z = z0 + 4 + r() * (CHUNK - 8); // 8 m clear across chunk edges
      if (!free(z - 7, z + 7, -1, layer) || !free(z - 3, z + 3, lane, null)) continue;
      add({ z, kind, layer, lane, look: r() });
      taken.push([z - 7, z + 7, -1, layer]);
      break;
    }
  }
  const kept = items.filter((it) => it.z >= START_CLEAR).sort((a, b) => a.z - b.z || a.id - b.id);
  chunkCache.set(key, kept);
  if (chunkCache.size > 400) chunkCache.delete(chunkCache.keys().next().value as string);
  return kept;
}

/** Everything with z in [from, to). */
export function itemsBetween(seed: number, level: Level, from: number, to: number): Item[] {
  const out: Item[] = [];
  for (let c = Math.max(0, Math.floor(from / CHUNK)); c * CHUNK < to; c += 1) {
    for (const it of chunkItems(seed, level, c)) if (it.z >= from && it.z < to) out.push(it);
  }
  return out;
}

// ── A runner ─────────────────────────────────────────────────────────────

export interface Runner {
  who: Who;
  lane: number; // where it is heading
  x: number; // where it is (metres across)
  lag: number; // metres behind the river's pace
  act: number; // seconds left of a jump / swoop
  wobble: number; // seconds left of a wobble
  held: number;
  grabbed: number;
  bumps: number;
  pulled: number; // seconds spent being pulled along
  d: number; // how far down the river it is (metres)
  far: number; // the furthest it has been: river behind this is never checked again
}

export function startRunner(who: Who): Runner {
  return { who, lane: 1, x: 0, lag: 0, act: 0, wobble: 0, held: 0, grabbed: 0, bumps: 0, pulled: 0, d: 0, far: 0 };
}

export function steer(r: Runner, dir: -1 | 1) {
  r.lane = Math.max(0, Math.min(LANES - 1, r.lane + dir));
}
export function act(r: Runner, level: Level): boolean {
  if (!levelOf(level).actions || r.act > 0) return false;
  r.act = ACT_S;
  return true;
}

/** The lane a runner is in now (nearest to where it is, not where it's heading). */
export const laneNow = (r: Runner) => Math.max(0, Math.min(LANES - 1, Math.round(r.x / LANE_W + 1)));

/** Does this thing bump this runner (in its lane, at its height)? */
export function bumps(it: Item, r: Runner): boolean {
  const layer = layerOf(r.who);
  if (it.layer !== layer) return false;
  if (it.kind === 'bridge') return r.act <= 0; // swoop under
  if (it.lane !== laneNow(r)) return false;
  if (it.kind === 'log') return r.act <= 0; // jump over
  if (it.kind === 'gull') return r.act <= 0; // swoop below
  return it.kind === 'rock';
}

export type RunEvent = { kind: 'grab'; item: number } | { kind: 'bump'; item: number } | { kind: 'door'; item: number; inLane: boolean };

/**
 * Move a runner on by `dt`. `pos` is where the river's pace has got to
 * (the runner is `lag` metres behind it); `taken` holds letters already
 * grabbed by anyone; `mate` is the partner's lane and position, if near.
 */
export function stepRunner(
  r: Runner, seed: number, level: Level, pos: number, dt: number,
  taken: Set<number>, mate: { lane: number; d: number } | null,
): RunEvent[] {
  const ev: RunEvent[] = [];
  const before = r.d;
  // Across: glide towards the lane.
  const tx = laneX(r.lane), dx = tx - r.x, step = LATERAL_SPEED * dt;
  r.x = Math.abs(dx) <= step ? tx : r.x + Math.sign(dx) * step;
  r.act = Math.max(0, r.act - dt);
  r.wobble = Math.max(0, r.wobble - dt);
  // Catching up, faster beside your partner.
  const pulled = !!mate && r.lag > 0.3 && mate.lane === laneNow(r) && mate.d > before - 1 && mate.d - before < PULL_RANGE;
  if (pulled) r.pulled += dt;
  r.lag = Math.max(0, r.lag - (pulled ? PULL : CATCH_UP) * dt);
  const after = Math.max(before, pos - r.lag);
  r.d = after;
  const from = Math.max(before, r.far);
  r.far = Math.max(r.far, after);
  for (const it of from < after ? itemsBetween(seed, level, from, after) : []) {
    if (it.kind === 'letter') {
      if (it.layer === layerOf(r.who) && it.lane === laneNow(r) && !taken.has(it.id)) {
        taken.add(it.id);
        r.held += 1; r.grabbed += 1;
        ev.push({ kind: 'grab', item: it.id });
      }
    } else if (it.kind === 'house') {
      ev.push({ kind: 'door', item: it.id, inLane: (it.lanes ?? []).includes(laneNow(r)) });
    } else if (it.kind !== 'rapids' && r.wobble <= 0 && bumps(it, r)) {
      r.lag = Math.min(MAX_LAG, r.lag + HIT_LAG);
      r.d = Math.max(0, pos - r.lag);
      r.wobble = HIT_GRACE_S;
      r.bumps += 1;
      ev.push({ kind: 'bump', item: it.id });
    }
  }
  return ev;
}

// ── Deliveries (decided by the host) ─────────────────────────────────────

export interface DoorReport { inLane: boolean; held: number }
export interface Delivery { ok: boolean; took: [number, number] }
/** Both reports in (or the partner is away): did the letters go through? */
export function decideDelivery(host: DoorReport, guest: DoorReport | null, solo: boolean): Delivery {
  if (solo) return { ok: host.inLane && host.held > 0, took: [host.inLane ? host.held : 0, 0] };
  const both = !!guest && host.inLane && guest.inLane;
  const n = host.held + (guest?.held ?? 0);
  if (!both || n === 0) return { ok: false, took: [0, 0] };
  return { ok: true, took: [host.held, guest!.held] };
}

// ── Messages (Daily app-messages, type 'cg-river') ───────────────────────

export const RIVER_MSG = 'cg-river';
export type RiverMsg =
  | { kind: 'lobby'; ready: boolean }
  | { kind: 'setup'; level: Level; milo: Role; at: number }
  | { kind: 'go'; game: string; level: Level; milo: Role; seed: number }
  | { kind: 'me'; game: string; d: number; x: number; lane: number; act: boolean; held: number; grabbed: number; wobble: boolean }
  | { kind: 'grab'; game: string; item: number }
  | { kind: 'door'; game: string; house: number; inLane: boolean; held: number }
  | { kind: 'deliver'; game: string; house: number; ok: boolean; took: [number, number]; total: number }
  | { kind: 'leave' };

const GAME_ID = /^[A-Za-z0-9]{6,24}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && num(v, lo, hi);
const isRole = (v: unknown): v is Role => v === 0 || v === 1;
const isLevel = (v: unknown): v is Level => typeof v === 'string' && (LEVEL_IDS as string[]).includes(v);
const isGame = (v: unknown): v is string => typeof v === 'string' && GAME_ID.test(v);
const MAX_D = 1e6, MAX_ITEM = 1e8;

/** Read a message from the other device; null for anything malformed. */
export function readRiverMsg(raw: unknown): RiverMsg | null {
  if (!isObj(raw) || raw.type !== RIVER_MSG || raw.v !== 1) return null;
  switch (raw.kind) {
    case 'lobby':
      return typeof raw.ready === 'boolean' ? { kind: 'lobby', ready: raw.ready } : null;
    case 'setup':
      if (!isLevel(raw.level) || !isRole(raw.milo) || !Number.isSafeInteger(raw.at) || (raw.at as number) < 0) return null;
      return { kind: 'setup', level: raw.level, milo: raw.milo, at: raw.at as number };
    case 'go':
      if (!isGame(raw.game) || !isLevel(raw.level) || !isRole(raw.milo) || !Number.isSafeInteger(raw.seed) || (raw.seed as number) < 0) return null;
      return { kind: 'go', game: raw.game, level: raw.level, milo: raw.milo, seed: raw.seed as number };
    case 'me':
      if (!isGame(raw.game) || !num(raw.d, -100, MAX_D) || !num(raw.x, -LANE_W * 2, LANE_W * 2) || !int(raw.lane, 0, LANES - 1)) return null;
      if (typeof raw.act !== 'boolean' || typeof raw.wobble !== 'boolean' || !int(raw.held, 0, 999) || !int(raw.grabbed, 0, 9999)) return null;
      return { kind: 'me', game: raw.game, d: raw.d, x: raw.x, lane: raw.lane, act: raw.act, held: raw.held, grabbed: raw.grabbed, wobble: raw.wobble };
    case 'grab':
      if (!isGame(raw.game) || !int(raw.item, 0, MAX_ITEM)) return null;
      return { kind: 'grab', game: raw.game, item: raw.item };
    case 'door':
      if (!isGame(raw.game) || !int(raw.house, 0, MAX_ITEM) || typeof raw.inLane !== 'boolean' || !int(raw.held, 0, 999)) return null;
      return { kind: 'door', game: raw.game, house: raw.house, inLane: raw.inLane, held: raw.held };
    case 'deliver': {
      const t = raw.took;
      if (!isGame(raw.game) || !int(raw.house, 0, MAX_ITEM) || typeof raw.ok !== 'boolean' || !int(raw.total, 0, 9999)) return null;
      if (!Array.isArray(t) || t.length !== 2 || !t.every((n) => int(n, 0, 999))) return null;
      return { kind: 'deliver', game: raw.game, house: raw.house, ok: raw.ok, took: [t[0], t[1]], total: raw.total };
    }
    case 'leave':
      return { kind: 'leave' };
    default:
      return null;
  }
}

export function riverMsg(m: RiverMsg): Record<string, unknown> {
  return { type: RIVER_MSG, v: 1, ...m };
}
