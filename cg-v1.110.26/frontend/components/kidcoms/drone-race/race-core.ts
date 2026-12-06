/**
 * Solar Sprint: a friendly drone race through solarpunk landscapes.
 * Everything here is pure (no three.js, no DOM), so it can be unit tested
 * and gives the same track on every device.
 *
 * Model
 * - The track is a closed loop (Catmull-Rom spline through seeded control
 *   points). A racer's position is (d, x, y): distance along the loop, and
 *   an offset sideways (x) and up (y) inside a "flight tube" around it.
 * - The drone flies forward by itself; you steer inside the tube. Rings
 *   give a short boost.
 * - Two ways to fly (ControlMode), each player picks their own and can
 *   switch mid-race: 'assist' helps steer towards the rings (your own
 *   steering always counts, the help only fills in), and 'manual' is all
 *   you: no help, sharper handling, and a throttle to speed up or slow down. Obstacles only slow you down (a bump and a wobble):
 *   nobody is ever knocked out.
 * - Each device flies its own drone and sends its (d, x, y) a dozen times a
 *   second; the other drone is drawn from those.
 */

// ── Drones and worlds ─────────────────────────────────────────────────────

export interface DroneSpec {
  id: string;
  name: string;
  tagline: string;
  /** Main body, trim, glow (lights and trail) colours. */
  body: string;
  trim: string;
  glow: string;
  rotors: 4 | 6;
}
/** All drones fly the same: the choice is style, so the race stays fair. */
export const DRONES: DroneSpec[] = [
  { id: 'sunbird', name: 'Sunbird', tagline: 'Solar wings, golden glow', body: '#F5F1E8', trim: '#D4A537', glow: '#FFB547', rotors: 4 },
  { id: 'leafwing', name: 'Leafwing', tagline: 'Grown, not built', body: '#3E8E5A', trim: '#B7E07A', glow: '#4FF2C7', rotors: 4 },
  { id: 'comet', name: 'Comet', tagline: 'Midnight stealth racer', body: '#1D2A44', trim: '#5B6B8C', glow: '#38E1FF', rotors: 4 },
  { id: 'coral', name: 'Coral Six', tagline: 'Six rotors, ocean soul', body: '#F2877C', trim: '#FFE4D6', glow: '#FFFFFF', rotors: 6 },
  { id: 'voltbee', name: 'Volt Bee', tagline: 'Small, striped, speedy', body: '#FFC629', trim: '#1F2328', glow: '#FFE98A', rotors: 4 },
  { id: 'prism', name: 'Prism', tagline: 'Glass body, rainbow trail', body: '#BFD7FF', trim: '#E9E4FF', glow: '#FF7AF0', rotors: 4 },
];
export const DRONE_IDS = DRONES.map((d) => d.id);

export interface BiomeSpec {
  id: string;
  name: string;
  blurb: string;
  sky: [string, string];
  ground: [string, string];
  fog: string;
  sun: string;
  water: boolean;
}
export const BIOMES: BiomeSpec[] = [
  { id: 'garden-city', name: 'Garden City', blurb: 'Green towers, roof gardens and wind turbines', sky: ['#7EC8F2', '#FFE7C2'], ground: ['#6FB45A', '#A8D477'], fog: '#CFE8E6', sun: '#FFF1C9', water: false },
  { id: 'sun-canyon', name: 'Sun Canyon', blurb: 'Red rock mesas and fields of solar mirrors', sky: ['#F49B6C', '#FFD9A0'], ground: ['#D9854F', '#EEC08A'], fog: '#F6CFA6', sun: '#FFE2B0', water: false },
  { id: 'coral-coast', name: 'Coral Coast', blurb: 'Floating gardens, tidal turbines and sea air', sky: ['#5FB8E8', '#D9F3FF'], ground: ['#E8D7A8', '#9FD1A0'], fog: '#CDEBF5', sun: '#FFFFFF', water: true },
];
export const BIOME_IDS = BIOMES.map((b) => b.id);

// ── Random numbers and noise ─────────────────────────────────────────────

export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 2D value noise in about -1..1, the same on every device for a seed. */
export function noise2(seed: number, x: number, z: number): number {
  const hash = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  const u = s(fx), v = s(fz);
  return (a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v) * 2 - 1;
}

export function terrainHeight(seed: number, x: number, z: number): number {
  return noise2(seed, x / 180, z / 180) * 9 + noise2(seed + 7, x / 60, z / 60) * 3;
}

// ── Track ────────────────────────────────────────────────────────────────

export type Vec3 = [number, number, number];
/** Flight tube around the track line, in metres. */
export const TUBE = { x: 6, yMin: -2.5, yMax: 4.5 } as const;
/** Spacing of the precomputed track samples, in metres. */
const DS = 2;

export type ObstacleKind = 'lantern' | 'beam-high' | 'beam-low' | 'wall-left' | 'wall-right';
export interface Ring { d: number; x: number; y: number }
export interface Obstacle { d: number; kind: ObstacleKind; x: number; y: number }
export interface Prop { kind: string; x: number; z: number; s: number; r: number }

export interface Track {
  seed: number;
  biome: string;
  length: number;
  /** Samples every DS metres: position, then forward, right and up vectors. */
  pos: Float32Array;
  fwd: Float32Array;
  right: Float32Array;
  up: Float32Array;
  count: number;
  rings: Ring[];
  obstacles: Obstacle[];
  props: Prop[];
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
const norm = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const trackCache = new Map<string, Track>();

/** Build the loop, its rings, obstacles and scenery for (biome, seed). */
export function buildTrack(biome: string, seed: number): Track {
  const key = `${biome}|${seed}`;
  const hit = trackCache.get(key);
  if (hit) return hit;
  const rand = rng(seed);
  const K = 12;
  const ctrl: Vec3[] = [];
  for (let i = 0; i < K; i += 1) {
    const a = (i / K) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const r = 230 + (rand() - 0.5) * 140;
    const h = 44 + (rand() - 0.5) * (biome === 'sun-canyon' ? 34 : 22);
    ctrl.push([Math.cos(a) * r, h, Math.sin(a) * r]);
  }
  // Dense samples along the spline, then resampled every DS metres.
  const dense: Vec3[] = [];
  const steps = 160;
  for (let i = 0; i < K; i += 1) {
    const p0 = ctrl[(i - 1 + K) % K], p1 = ctrl[i], p2 = ctrl[(i + 1) % K], p3 = ctrl[(i + 2) % K];
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t), catmull(p0[2], p1[2], p2[2], p3[2], t)]);
    }
  }
  const cum = [0];
  for (let i = 1; i <= dense.length; i += 1) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const length = cum[cum.length - 1];
  const count = Math.floor(length / DS);
  const pos = new Float32Array(count * 3);
  let j = 0;
  for (let k = 0; k < count; k += 1) {
    const d = k * DS;
    while (cum[j + 1] < d) j += 1;
    const t = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const a = dense[j], b = dense[(j + 1) % dense.length];
    pos[k * 3] = a[0] + (b[0] - a[0]) * t;
    pos[k * 3 + 1] = a[1] + (b[1] - a[1]) * t;
    pos[k * 3 + 2] = a[2] + (b[2] - a[2]) * t;
  }
  const fwd = new Float32Array(count * 3), right = new Float32Array(count * 3), up = new Float32Array(count * 3);
  for (let k = 0; k < count; k += 1) {
    const n = (k + 1) % count, p = (k - 1 + count) % count;
    const f = norm([pos[n * 3] - pos[p * 3], pos[n * 3 + 1] - pos[p * 3 + 1], pos[n * 3 + 2] - pos[p * 3 + 2]]);
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    fwd.set(f, k * 3); right.set(r, k * 3); up.set(u, k * 3);
  }

  // Rings: a gentle trail to follow, about every 70 m.
  const rings: Ring[] = [];
  let rx = 0, ry = 1;
  for (let d = 60; d < length - 30; d += 62 + rand() * 18) {
    rx = Math.max(-3.5, Math.min(3.5, rx + (rand() - 0.5) * 4));
    ry = Math.max(-1.2, Math.min(3, ry + (rand() - 0.5) * 2.4));
    rings.push({ d, x: rx, y: ry });
  }
  // Obstacles: never close to a ring, and always with a way round.
  const kinds: ObstacleKind[] = ['lantern', 'beam-high', 'beam-low', 'wall-left', 'wall-right'];
  const obstacles: Obstacle[] = [];
  // Halfway between rings, about every other gap after the first few.
  for (let k = 2; k < rings.length - 1; k += 1) {
    if (rand() < 0.45) continue;
    const d = (rings[k].d + rings[k + 1].d) / 2;
    const kind = kinds[Math.floor(rand() * kinds.length)];
    obstacles.push({ d, kind, x: kind === 'lantern' ? (rand() - 0.5) * 6 : 0, y: kind === 'lantern' ? rand() * 3 - 0.5 : 0 });
  }

  // Scenery, kept well clear of the flight tube.
  const props: Prop[] = [];
  const near = (x: number, z: number, clear: number) => {
    for (let k = 0; k < count; k += 5) {
      const dx = pos[k * 3] - x, dz = pos[k * 3 + 2] - z;
      if (dx * dx + dz * dz < clear * clear) return true;
    }
    return false;
  };
  const scatter = (kind: string, n: number, clear: number, spread: number, sMin: number, sMax: number) => {
    let placed = 0;
    for (let tries = 0; placed < n && tries < n * 12; tries += 1) {
      const a = rand() * Math.PI * 2, r = 40 + rand() * spread;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const s = sMin + rand() * (sMax - sMin);
      if (near(x, z, clear + s * 0.6)) continue;
      props.push({ kind, x, z, s, r: rand() * Math.PI * 2 });
      placed += 1;
    }
  };
  if (biome === 'sun-canyon') {
    scatter('mesa', 26, 34, 520, 18, 46);
    scatter('mirror', 220, 16, 480, 2, 3);
    scatter('solar-tower', 2, 60, 200, 1, 1);
    scatter('cactus-tree', 90, 14, 520, 0.8, 1.6);
    scatter('turbine', 8, 30, 520, 1, 1.3);
  } else if (biome === 'coral-coast') {
    scatter('island', 12, 30, 480, 10, 22);
    scatter('float-solar', 60, 16, 480, 4, 7);
    scatter('tidal-turbine', 10, 28, 480, 1, 1.2);
    scatter('sailboat', 14, 16, 520, 0.9, 1.3);
    scatter('palm', 70, 14, 420, 0.8, 1.4);
  } else {
    scatter('tower', 46, 30, 460, 1, 1);
    scatter('turbine', 12, 30, 520, 1, 1.3);
    scatter('tree', 260, 13, 540, 0.8, 1.8);
    scatter('solar-field', 40, 16, 500, 3, 5);
    scatter('island', 6, 34, 380, 8, 14);
  }
  const track: Track = { seed, biome, length, pos, fwd, right, up, count, rings, obstacles, props };
  if (trackCache.size > 6) trackCache.clear();
  trackCache.set(key, track);
  return track;
}

/** Interpolated sample of the track at distance d (wraps around the loop). */
export function frameAt(track: Track, d: number) {
  const L = track.length;
  const dd = ((d % L) + L) % L;
  const f = dd / DS;
  const i = Math.floor(f) % track.count, n = (i + 1) % track.count, t = f - Math.floor(f);
  const lerp = (arr: Float32Array, k: number) => arr[i * 3 + k] + (arr[n * 3 + k] - arr[i * 3 + k]) * t;
  return {
    pos: [lerp(track.pos, 0), lerp(track.pos, 1), lerp(track.pos, 2)] as Vec3,
    fwd: norm([lerp(track.fwd, 0), lerp(track.fwd, 1), lerp(track.fwd, 2)]),
    right: norm([lerp(track.right, 0), lerp(track.right, 1), lerp(track.right, 2)]),
    up: norm([lerp(track.up, 0), lerp(track.up, 1), lerp(track.up, 2)]),
  };
}

/** World position of a racer at (d, x, y). */
export function worldAt(track: Track, d: number, x: number, y: number): Vec3 {
  const f = frameAt(track, d);
  return [f.pos[0] + f.right[0] * x + f.up[0] * y, f.pos[1] + f.right[1] * x + f.up[1] * y, f.pos[2] + f.right[2] * x + f.up[2] * y];
}

// ── Flight ───────────────────────────────────────────────────────────────

export const CRUISE = 30;
export const BOOST = 13;
const BOOST_TIME = 1.6;
const WOBBLE_TIME = 0.8;
const DRONE_R = 0.8;

export interface Flight {
  d: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  boost: number;
  wobble: number;
  rings: number;
  bumps: number;
  topSpeed: number;
  nextRing: number;
  nextObstacle: number;
  lapStart: number;
  laps: number[];
  /** Seconds since the start. */
  time: number;
  finished: boolean;
  /** Distance to fly in all (laps × length, less any head start). */
  goal: number;
}
/** 'assist': the game helps steer. 'manual': the player flies it all. */
export type ControlMode = 'assist' | 'manual';
export const CONTROL_MODES: ControlMode[] = ['assist', 'manual'];
export interface Controls {
  /** Stick or keys, each -1..1 (right and up are positive). */
  steerX: number;
  steerY: number;
  mode: ControlMode;
  /** Manual only: -1 slow down .. 1 speed up (0 = cruise). Ignored when assisted. */
  throttle?: number;
}
/** How much the throttle changes cruise speed (manual), as a fraction. */
export const THROTTLE_RANGE = { slow: 0.35, fast: 0.2 } as const;
/** Sideways / up speeds (m/s) and how quickly the drone answers the stick. */
const HANDLING: Record<ControlMode, { sx: number; sy: number; resp: number }> = {
  assist: { sx: 11, sy: 8, resp: 7 },
  manual: { sx: 13, sy: 10, resp: 11 },
};
export type FlightEvent = 'ring' | 'bump' | 'lap' | 'finish';

/** `lane`: starting offset sideways, so two drones don't start on top of each other. */
export function startFlight(track: Track, laps: number, headStart = 0, lane = 0): Flight {
  const d = Math.max(0, headStart);
  return {
    d, x: Math.max(-TUBE.x, Math.min(TUBE.x, lane)), y: 1, vx: 0, vy: 0, speed: 0, boost: 0, wobble: 0, rings: 0, bumps: 0, topSpeed: 0,
    nextRing: track.rings.findIndex((r) => r.d > d), nextObstacle: track.obstacles.findIndex((o) => o.d > d),
    lapStart: 0, laps: [], time: 0, finished: false, goal: laps * track.length,
  };
}

/** Does the drone at (x, y) touch this obstacle? */
export function hits(o: Obstacle, x: number, y: number): boolean {
  switch (o.kind) {
    case 'lantern': return Math.hypot(x - o.x, y - o.y) < 1.5 + DRONE_R;
    case 'beam-high': return y > 1.2 - DRONE_R;
    case 'beam-low': return y < 1.4 + DRONE_R;
    case 'wall-left': return x < 0.6 + DRONE_R;
    case 'wall-right': return x > -0.6 - DRONE_R;
  }
}

/** Where easy steering aims: the next ring, unless an obstacle comes first. */
function aimPoint(track: Track, f: Flight): [number, number] {
  const ring = track.rings[(f.nextRing + track.rings.length) % track.rings.length];
  const obs = f.nextObstacle >= 0 ? track.obstacles[f.nextObstacle] : undefined;
  const dist = (dd: number) => (((dd - f.d) % track.length) + track.length) % track.length;
  if (obs && dist(obs.d) < 60 && (!ring || dist(obs.d) < dist(ring.d))) {
    switch (obs.kind) {
      case 'beam-high': return [f.x, -1.8];
      case 'beam-low': return [f.x, 3.8];
      // A wall on the left: go right, and the other way round.
      case 'wall-left': return [4.4, f.y];
      case 'wall-right': return [-4.4, f.y];
      default: return [obs.x > 0 ? obs.x - 3.8 : obs.x + 3.8, obs.y];
    }
  }
  return ring ? [ring.x, ring.y] : [0, 1];
}

const clamp1 = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Assisted steering: the player's input plus help in whatever room is left. */
export function assistBlend(player: number, help: number): number {
  const p = clamp1(player);
  return clamp1(p + (1 - Math.abs(p)) * clamp1(help));
}

/** Advance one frame. Returns what happened, for sounds and flashes. */
export function stepFlight(track: Track, f: Flight, c: Controls, dt: number): FlightEvent[] {
  const ev: FlightEvent[] = [];
  if (f.finished) return ev;
  dt = Math.min(dt, 0.05);
  f.time += dt;
  let sx = clamp1(c.steerX), sy = clamp1(c.steerY);
  const manual = c.mode === 'manual';
  if (!manual) {
    // Help towards the next ring (or round the next obstacle). The player's
    // own steering always counts: the help only fills in what they leave.
    const [ax, ay] = aimPoint(track, f);
    sx = assistBlend(sx, clamp1((ax - f.x) * 0.8));
    sy = assistBlend(sy, clamp1((ay - f.y) * 0.8));
  }
  const th = manual ? clamp1(c.throttle ?? 0) : 0;
  const cruise = CRUISE * (1 + (th >= 0 ? th * THROTTLE_RANGE.fast : th * THROTTLE_RANGE.slow));
  const target = (cruise + (f.boost > 0 ? BOOST : 0)) * (f.wobble > 0 ? 0.7 : 1);
  f.speed += Math.sign(target - f.speed) * Math.min(Math.abs(target - f.speed), (f.speed < target ? 14 : 24) * dt);
  f.topSpeed = Math.max(f.topSpeed, f.speed);
  const h = HANDLING[c.mode] ?? HANDLING.assist;
  const k = Math.min(1, dt * h.resp);
  f.vx += (sx * h.sx - f.vx) * k;
  f.vy += (sy * h.sy - f.vy) * k;
  f.x = Math.max(-TUBE.x, Math.min(TUBE.x, f.x + f.vx * dt));
  f.y = Math.max(TUBE.yMin, Math.min(TUBE.yMax, f.y + f.vy * dt));
  f.boost = Math.max(0, f.boost - dt);
  f.wobble = Math.max(0, f.wobble - dt);
  const before = f.d;
  f.d += f.speed * dt;

  const L = track.length;
  // Rings and obstacles are checked as their distance is passed (they repeat each lap).
  const crossed = (at: number) => {
    const lapBase = Math.floor(before / L) * L;
    for (const base of [lapBase, lapBase + L]) if (before < base + at && f.d >= base + at) return true;
    return false;
  };
  if (track.rings.length && f.nextRing >= 0) {
    const r = track.rings[f.nextRing];
    if (crossed(r.d)) {
      if (Math.hypot(f.x - r.x, f.y - r.y) < 2.6) { f.rings += 1; f.boost = BOOST_TIME; ev.push('ring'); }
      f.nextRing = (f.nextRing + 1) % track.rings.length;
    }
  }
  if (track.obstacles.length && f.nextObstacle >= 0) {
    const o = track.obstacles[f.nextObstacle];
    if (crossed(o.d)) {
      if (hits(o, f.x, f.y)) { f.bumps += 1; f.speed *= 0.55; f.wobble = WOBBLE_TIME; f.boost = 0; ev.push('bump'); }
      f.nextObstacle = (f.nextObstacle + 1) % track.obstacles.length;
    }
  }
  if (Math.floor(f.d / L) > Math.floor(before / L)) {
    f.laps.push(f.time - f.lapStart);
    f.lapStart = f.time;
    ev.push('lap');
  }
  if (f.d >= f.goal) {
    f.finished = true;
    if (!ev.includes('lap')) f.laps.push(f.time - f.lapStart);
    ev.push('finish');
  }
  return ev;
}

// ── Results ──────────────────────────────────────────────────────────────

export interface RaceResult { time: number; best: number; rings: number; bumps: number; top: number }
export interface Award { title: string; detail: string }

/**
 * Awards for both racers: everyone gets at least one. Ties go to both.
 * Returns [awards for player 0, awards for player 1].
 */
export function awards(a: RaceResult, b: RaceResult): [Award[], Award[]] {
  const out: [Award[], Award[]] = [[], []];
  const give = (better: (x: RaceResult, y: RaceResult) => number, title: string, detail: (r: RaceResult) => string) => {
    const c = better(a, b);
    if (c <= 0) out[0].push({ title, detail: detail(a) });
    if (c >= 0) out[1].push({ title, detail: detail(b) });
  };
  give((x, y) => x.time - y.time, 'First across the line', (r) => `${r.time.toFixed(1)} seconds`);
  give((x, y) => y.rings - x.rings, 'Ring collector', (r) => `${r.rings} rings`);
  give((x, y) => x.bumps - y.bumps, 'Smooth flyer', (r) => (r.bumps === 0 ? 'Not a single bump!' : `Only ${r.bumps} bump${r.bumps === 1 ? '' : 's'}`));
  give((x, y) => x.best - y.best, 'Fastest lap', (r) => `${r.best.toFixed(1)} seconds`);
  give((x, y) => Math.round(y.top) - Math.round(x.top), 'Top speed', (r) => `${Math.round(r.top * 3.6)} km/h`);
  for (const k of [0, 1] as const) if (out[k].length === 0) out[k].push({ title: 'Never gave up', detail: 'Flew all the way to the end' });
  return out;
}

// ── Messages (Daily app-messages, type 'cg-race') ────────────────────────

export const RACE_MSG = 'cg-race';
export type RaceMsg =
  | { kind: 'lobby'; drone: string; ready: boolean; gift: boolean; mode?: ControlMode }
  | { kind: 'setup'; biome: string; laps: number; at: number }
  | { kind: 'go'; race: string; biome: string; seed: number; laps: number; gifts: [boolean, boolean] }
  | { kind: 'pose'; race: string; d: number; x: number; y: number; s: number }
  | { kind: 'done'; race: string; result: RaceResult }
  | { kind: 'leave' };

export const MAX_LAPS = 3;
const RACE_ID = /^[A-Za-z0-9]{6,24}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** Read a message from the other device; null for anything malformed. */
export function readRaceMsg(raw: unknown): RaceMsg | null {
  if (!isObj(raw) || raw.type !== RACE_MSG || raw.v !== 1) return null;
  switch (raw.kind) {
    case 'lobby':
      if (typeof raw.drone !== 'string' || !DRONE_IDS.includes(raw.drone) || typeof raw.ready !== 'boolean' || typeof raw.gift !== 'boolean') return null;
      // `mode` is newer: older devices leave it out, which is fine.
      if (raw.mode !== undefined && !CONTROL_MODES.includes(raw.mode as ControlMode)) return null;
      return raw.mode === undefined
        ? { kind: 'lobby', drone: raw.drone, ready: raw.ready, gift: raw.gift }
        : { kind: 'lobby', drone: raw.drone, ready: raw.ready, gift: raw.gift, mode: raw.mode as ControlMode };
    case 'setup':
      if (typeof raw.biome !== 'string' || !BIOME_IDS.includes(raw.biome) || !Number.isInteger(raw.laps) || !num(raw.laps, 1, MAX_LAPS) || !Number.isSafeInteger(raw.at) || (raw.at as number) < 0) return null;
      return { kind: 'setup', biome: raw.biome, laps: raw.laps as number, at: raw.at as number };
    case 'go': {
      const g = raw.gifts;
      if (typeof raw.race !== 'string' || !RACE_ID.test(raw.race) || typeof raw.biome !== 'string' || !BIOME_IDS.includes(raw.biome)) return null;
      if (!Number.isSafeInteger(raw.seed) || (raw.seed as number) < 0 || !Number.isInteger(raw.laps) || !num(raw.laps, 1, MAX_LAPS)) return null;
      if (!Array.isArray(g) || g.length !== 2 || !g.every((x) => typeof x === 'boolean')) return null;
      return { kind: 'go', race: raw.race, biome: raw.biome, seed: raw.seed as number, laps: raw.laps as number, gifts: [g[0], g[1]] };
    }
    case 'pose':
      if (typeof raw.race !== 'string' || !RACE_ID.test(raw.race)) return null;
      if (!num(raw.d, 0, 100000) || !num(raw.x, -TUBE.x, TUBE.x) || !num(raw.y, TUBE.yMin, TUBE.yMax) || !num(raw.s, 0, 100)) return null;
      return { kind: 'pose', race: raw.race, d: raw.d, x: raw.x, y: raw.y, s: raw.s };
    case 'done': {
      const r = raw.result;
      if (typeof raw.race !== 'string' || !RACE_ID.test(raw.race) || !isObj(r)) return null;
      if (!num(r.time, 0, 3600) || !num(r.best, 0, 3600) || !Number.isInteger(r.rings) || !num(r.rings, 0, 1000) || !Number.isInteger(r.bumps) || !num(r.bumps, 0, 1000) || !num(r.top, 0, 100)) return null;
      return { kind: 'done', race: raw.race, result: { time: r.time as number, best: r.best as number, rings: r.rings as number, bumps: r.bumps as number, top: r.top as number } };
    }
    case 'leave':
      return { kind: 'leave' };
    default:
      return null;
  }
}

export function raceMsg(m: RaceMsg): Record<string, unknown> {
  return { type: RACE_MSG, v: 1, ...m };
}

/** Head start given to a racer whose partner gifted one, in metres. */
export const HEAD_START = 60;
