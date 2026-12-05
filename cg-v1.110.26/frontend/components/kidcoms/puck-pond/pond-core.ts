/**
 * Puck Pond: air hockey on a frozen pond, for two people on a call.
 *
 * The pond is a stadium seen from above: straight sides at x = ±R joined
 * by two half-circle ends centred on (0, ±L). Each end has a gap in the
 * rim: a goal in a friendly match, a hole in the ice in Keep It In.
 * Player 0 (the host) defends the y > 0 end, player 1 the y < 0 end; each
 * screen is turned so its own end is at the bottom.
 *
 * Calls add 100–300 ms of delay, so nobody can share one puck in real
 * time. Instead whoever's half the stone is on owns it: their device moves
 * it, so their own hits feel instant, and sends its position to the other
 * device. When it slides over the middle line, ownership passes across
 * (`hand` counts the hand-overs, so old messages are ignored). Goals can
 * only happen on the owner's half, so each device keeps the count of goals
 * scored against it and the two never disagree.
 *
 * Pure logic only (no React, no DOM), so it runs under node --test.
 */

export type Role = 0 | 1;
export type Mode = 'match' | 'keep';
export const MODES: Mode[] = ['match', 'keep'];

export const POND = { R: 1, L: 0.75, mouth: 0.34 } as const;
export const PUCK_R = 0.095;
export const PADDLE_R = 0.15;
/** "Help the little one": a wider paddle and a slower stone on their half. */
export const PADDLE_R_HELP = 0.2;
export const MAX_SPEED = 3.0;
export const MAX_SPEED_HELP = 2.0;
export const PADDLE_MAX_SPEED = 9;
export const FRICTION = 0.3; // per second
const WALL_BOUNCE = 0.88;
const PADDLE_BOUNCE = 0.92;
export const WIN_GOALS = 5;
export const KEEP_FEEDS = 10;
export const KEEP_SECONDS = 120;
export const FISH_R = 0.1;
export const FISH_COUNT = 5;
export const FISH_REST_S = 4;

/** Far end of the pond on a player's side: +1 for the host, -1 for the guest. */
export const sideOf = (role: Role): 1 | -1 => (role === 0 ? 1 : -1);
/** The player whose half a point is on. */
export const halfOf = (y: number): Role => (y >= 0 ? 0 : 1);
export const POND_TIP = POND.L + POND.R;

export interface Puck { x: number; y: number; vx: number; vy: number }
export interface Paddle { x: number; y: number; vx: number; vy: number; r: number }
export type PuckEvent =
  | { kind: 'wall'; speed: number }
  | { kind: 'bumper'; speed: number }
  | { kind: 'hit'; speed: number }
  | { kind: 'goal'; end: Role }; // the stone went in `end`'s goal (or hole)

const hyp = Math.hypot;
const clampSpeed = (p: Puck, max: number) => {
  const s = hyp(p.vx, p.vy);
  if (s > max) { p.vx *= max / s; p.vy *= max / s; }
};

/** Where the two posts of an end's mouth stand (on the rim). */
export function postsOf(end: Role, mouth: number = POND.mouth): [number, number][] {
  const cy = sideOf(end) * POND.L;
  const dy = Math.sqrt(POND.R * POND.R - mouth * mouth);
  return [[-mouth, cy + sideOf(end) * dy], [mouth, cy + sideOf(end) * dy]];
}

/** A round thing on the ice the stone bounces off (a snowman). */
export interface Bumper { x: number; y: number; r: number }
export interface StepOpts {
  paddle?: Paddle | null;
  maxSpeed: number;
  /** Is each end's mouth open (false = closed, e.g. an ice shield)? */
  open: [boolean, boolean];
  /** Half-width of each end's mouth (a "wide goal" power makes one wider). */
  mouths?: [number, number];
  bumpers?: Bumper[];
}

/** True when (x, y) is inside the pond, at least `r` from the rim (mouths count as rim). */
export function inside(x: number, y: number, r = 0): boolean {
  if (Math.abs(y) <= POND.L) return Math.abs(x) <= POND.R - r;
  const cy = Math.sign(y) * POND.L;
  return hyp(x, y - cy) <= POND.R - r;
}

/** One small step of the stone: friction, an optional paddle, the rim, the mouths. */
export function stepPuck(p: Puck, dt: number, opts: StepOpts): PuckEvent[] {
  const ev: PuckEvent[] = [];
  const mouths = opts.mouths ?? [POND.mouth, POND.mouth];
  const f = Math.exp(-FRICTION * dt);
  p.vx *= f; p.vy *= f;
  p.x += p.vx * dt; p.y += p.vy * dt;

  const pd = opts.paddle;
  if (pd) {
    const dx = p.x - pd.x, dy = p.y - pd.y;
    const d = hyp(dx, dy), min = PUCK_R + pd.r;
    if (d < min) {
      const nx = d > 1e-6 ? dx / d : 0, ny = d > 1e-6 ? dy / d : 1;
      p.x = pd.x + nx * min; p.y = pd.y + ny * min;
      const rel = (p.vx - pd.vx) * nx + (p.vy - pd.vy) * ny;
      if (rel < 0) {
        p.vx -= (1 + PADDLE_BOUNCE) * rel * nx;
        p.vy -= (1 + PADDLE_BOUNCE) * rel * ny;
        clampSpeed(p, opts.maxSpeed);
        ev.push({ kind: 'hit', speed: hyp(p.vx, p.vy) });
      }
    }
  }

  // Snowmen: a lively bounce.
  for (const b of opts.bumpers ?? []) {
    const dx = p.x - b.x, dy = p.y - b.y, d = hyp(dx, dy), min = PUCK_R + b.r;
    if (d < min && d > 1e-6) {
      const nx = dx / d, ny = dy / d;
      p.x = b.x + nx * min; p.y = b.y + ny * min;
      const vn = p.vx * nx + p.vy * ny;
      if (vn < 0) {
        p.vx -= 2 * vn * nx; p.vy -= 2 * vn * ny;
        // A little kick, so a slow stone doesn't stick to a snowman.
        const sp = hyp(p.vx, p.vy);
        if (sp < 0.8) { p.vx += nx * 0.6; p.vy += ny * 0.6; }
        clampSpeed(p, Math.max(opts.maxSpeed, 0.8));
        ev.push({ kind: 'bumper', speed: -vn });
      }
    }
  }

  // Posts: they are the only thing inside a mouth that can bounce the stone.
  for (const end of [0, 1] as Role[]) {
    for (const [px, py] of postsOf(end, mouths[end])) {
      const dx = p.x - px, dy = p.y - py, d = hyp(dx, dy);
      if (d < PUCK_R && d > 1e-6) {
        const nx = dx / d, ny = dy / d;
        p.x = px + nx * PUCK_R; p.y = py + ny * PUCK_R;
        const vn = p.vx * nx + p.vy * ny;
        if (vn < 0) { p.vx -= (1 + WALL_BOUNCE) * vn * nx; p.vy -= (1 + WALL_BOUNCE) * vn * ny; ev.push({ kind: 'wall', speed: -vn }); }
      }
    }
  }

  if (Math.abs(p.y) <= POND.L) {
    if (Math.abs(p.x) > POND.R - PUCK_R) {
      const s = Math.sign(p.x);
      p.x = s * (POND.R - PUCK_R);
      if (p.vx * s > 0) { ev.push({ kind: 'wall', speed: Math.abs(p.vx) }); p.vx = -p.vx * WALL_BOUNCE; }
    }
  } else {
    const end = halfOf(p.y);
    const cy = Math.sign(p.y) * POND.L;
    const dx = p.x, dy = p.y - cy, d = hyp(dx, dy);
    const inMouth = opts.open[end] && Math.abs(p.x) < mouths[end];
    if (inMouth) {
      if (d > POND.R + PUCK_R) ev.push({ kind: 'goal', end });
    } else if (d > POND.R - PUCK_R) {
      const nx = dx / d, ny = dy / d;
      p.x = nx * (POND.R - PUCK_R); p.y = cy + ny * (POND.R - PUCK_R);
      const vn = p.vx * nx + p.vy * ny;
      if (vn > 0) { p.vx -= (1 + WALL_BOUNCE) * vn * nx; p.vy -= (1 + WALL_BOUNCE) * vn * ny; ev.push({ kind: 'wall', speed: vn }); }
    }
  }
  return ev;
}

/** Keep a paddle on its owner's half, inside the rim. */
export function clampPaddle(role: Role, x: number, y: number, r: number): [number, number] {
  const s = sideOf(role);
  // Not over the middle line (a little overlap is fine: it feels fairer).
  let yy = s > 0 ? Math.max(r * 0.5, y) : Math.min(-r * 0.5, y);
  let xx = x;
  if (Math.abs(yy) <= POND.L) {
    xx = Math.max(-(POND.R - r), Math.min(POND.R - r, xx));
  } else {
    const cy = Math.sign(yy) * POND.L;
    const dx = xx, dy = yy - cy, d = hyp(dx, dy), max = POND.R - r;
    if (d > max) { xx = (dx / d) * max; yy = cy + (dy / d) * max; }
  }
  return [xx, yy];
}

/** Where a player starts, and where the stone waits after a goal. */
export const homeOf = (role: Role): [number, number] => [0, sideOf(role) * (POND_TIP * 0.62)];
export const serveSpot = (role: Role): [number, number] => [0, sideOf(role) * 0.42];

/** The stone's top speed on a half, slower on the half of a player who gets help. */
export const speedFor = (half: Role, help: Role | null): number => (help === half ? MAX_SPEED_HELP : MAX_SPEED);
export const paddleRFor = (role: Role, help: Role | null): number => (help === role ? PADDLE_R_HELP : PADDLE_R);

// ── Power-ups and snowmen ────────────────────────────────────────────────

export type PowerKind = 'giant' | 'wide' | 'double' | 'shield';
export const POWER_KINDS: PowerKind[] = ['giant', 'wide', 'double', 'shield'];
export type SpawnKind = PowerKind | 'snowmen';
export const SPAWN_KINDS: SpawnKind[] = [...POWER_KINDS, 'snowmen'];
export const POWER_INFO: Record<PowerKind, { name: string; seconds: number; blurb: string }> = {
  giant: { name: 'Giant paddle', seconds: 8, blurb: 'Your paddle is huge!' },
  wide: { name: 'Wide goal', seconds: 8, blurb: 'Their goal got wider!' },
  double: { name: 'Double goal', seconds: 15, blurb: 'Your next goal counts twice!' },
  shield: { name: 'Ice shield', seconds: 6, blurb: 'An ice wall guards your goal!' },
};
export const TOKEN_R = 0.11;
export const TOKEN_LIFE_S = 10;
export const SNOWMAN_R = 0.13;
export const SNOWMEN_LIFE_S = 15;
export const GIANT_SCALE = 1.6;
export const WIDE_MOUTH = 0.5;
/** How long between surprises (seconds), chosen at random in this range. */
export const POWER_GAP_S: [number, number] = [12, 20];
export const SNOWMEN_GAP_S: [number, number] = [22, 34];

/** A spot for a power-up token: on the ice, clear of the goals and the middle line. */
export function tokenSpot(r: () => number): [number, number] {
  for (let i = 0; i < 50; i += 1) {
    const x = (r() * 2 - 1) * 0.7, y = (r() * 2 - 1) * (POND.L + 0.35);
    if (Math.abs(y) > 0.2 && inside(x, y, 0.3)) return [x, y];
  }
  return [0.4, 0.4];
}
/** Two snowmen, one on each half, mirrored so neither player is luckier. */
export function snowmenSpots(r: () => number): Bumper[] {
  const x = (r() * 2 - 1) * 0.55, y = 0.3 + r() * 0.5;
  return [{ x, y, r: SNOWMAN_R }, { x: -x, y: -y, r: SNOWMAN_R }];
}

/** What kind of goal it was (for the cheer). */
export type Shot = 'rocket' | 'bank' | 'plain';
export const ROCKET_SPEED = 2.4;
export function shotOf(speed: number, bounces: number): Shot {
  if (speed >= ROCKET_SPEED) return 'rocket';
  if (bounces > 0) return 'bank';
  return 'plain';
}

// ── Fish (Keep It In) ────────────────────────────────────────────────────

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

export interface FishPath { ax: number; ay: number; fx: number; fy: number; px: number; py: number; hue: number }
/** Slow looping paths under the ice; the same on both devices for a seed. */
export function fishPaths(seed: number): FishPath[] {
  const r = rng(seed ^ 0x51f15e);
  return Array.from({ length: FISH_COUNT }, () => ({
    ax: 0.45 + r() * 0.3, ay: POND.L + 0.1 + r() * 0.3,
    fx: 0.12 + r() * 0.16, fy: 0.07 + r() * 0.1,
    px: r() * Math.PI * 2, py: r() * Math.PI * 2, hue: r(),
  }));
}
export function fishAt(f: FishPath, t: number): { x: number; y: number; dir: number } {
  const x = f.ax * Math.sin(f.fx * t * 2 + f.px), y = f.ay * Math.sin(f.fy * t * 2 + f.py);
  const vx = f.ax * f.fx * 2 * Math.cos(f.fx * t * 2 + f.px), vy = f.ay * f.fy * 2 * Math.cos(f.fy * t * 2 + f.py);
  return { x, y, dir: Math.atan2(vy, vx) };
}
/** Fish the stone is touching right now (by index). */
export function fishTouched(paths: FishPath[], t: number, p: Puck): number[] {
  const out: number[] = [];
  paths.forEach((f, i) => { const a = fishAt(f, t); if (hyp(a.x - p.x, a.y - p.y) < PUCK_R + FISH_R) out.push(i); });
  return out;
}

// ── Messages (Daily app-messages, type 'cg-puck') ────────────────────────

export const PUCK_MSG = 'cg-puck';
export type Help = Role | null;
export type PuckMsg =
  | { kind: 'lobby'; ready: boolean }
  | { kind: 'setup'; mode: Mode; help: Help; at: number }
  | { kind: 'go'; game: string; mode: Mode; help: Help; seed: number; serve: Role }
  /** My paddle, plus my own tallies (goals let in, fish fed) so a missed message heals. */
  | { kind: 'pad'; game: string; x: number; y: number; against: number; fed: number }
  /** `by`: who hit the stone last (a power-up goes to them), or null. */
  | { kind: 'puck'; game: string; hand: number; owner: Role; x: number; y: number; vx: number; vy: number; by: Role | null }
  | { kind: 'goal'; game: string; against: number; shot: Shot }
  /** The host puts a power-up token or a pair of snowmen on the ice. */
  | { kind: 'spawn'; game: string; id: number; what: SpawnKind; x: number; y: number }
  /** The stone's owner saw it slide over a token: `to` gets the power. */
  | { kind: 'power'; game: string; id: number; what: PowerKind; to: Role }
  | { kind: 'fed'; game: string; fish: number; fed: number }
  | { kind: 'leave' };

const GAME_ID = /^[A-Za-z0-9]{6,24}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && num(v, lo, hi);
const isRole = (v: unknown): v is Role => v === 0 || v === 1;
const isHelp = (v: unknown): v is Help => v === null || isRole(v);
const isMode = (v: unknown): v is Mode => v === 'match' || v === 'keep';
const isGame = (v: unknown): v is string => typeof v === 'string' && GAME_ID.test(v);
const isShot = (v: unknown): v is Shot => v === 'rocket' || v === 'bank' || v === 'plain';
const isPower = (v: unknown): v is PowerKind => typeof v === 'string' && (POWER_KINDS as string[]).includes(v);
const isSpawn = (v: unknown): v is SpawnKind => typeof v === 'string' && (SPAWN_KINDS as string[]).includes(v);
const SPAN = POND_TIP + 0.5;

/** Read a message from the other device; null for anything malformed. */
export function readPuckMsg(raw: unknown): PuckMsg | null {
  if (!isObj(raw) || raw.type !== PUCK_MSG || raw.v !== 1) return null;
  switch (raw.kind) {
    case 'lobby':
      return typeof raw.ready === 'boolean' ? { kind: 'lobby', ready: raw.ready } : null;
    case 'setup':
      if (!isMode(raw.mode) || !isHelp(raw.help) || !Number.isSafeInteger(raw.at) || (raw.at as number) < 0) return null;
      return { kind: 'setup', mode: raw.mode, help: raw.help, at: raw.at as number };
    case 'go':
      if (!isGame(raw.game) || !isMode(raw.mode) || !isHelp(raw.help) || !isRole(raw.serve)) return null;
      if (!Number.isSafeInteger(raw.seed) || (raw.seed as number) < 0) return null;
      return { kind: 'go', game: raw.game, mode: raw.mode, help: raw.help, seed: raw.seed as number, serve: raw.serve };
    case 'pad':
      if (!isGame(raw.game) || !num(raw.x, -2, 2) || !num(raw.y, -SPAN, SPAN) || !int(raw.against, 0, 99) || !int(raw.fed, 0, 999)) return null;
      return { kind: 'pad', game: raw.game, x: raw.x, y: raw.y, against: raw.against, fed: raw.fed };
    case 'puck':
      if (!isGame(raw.game) || !int(raw.hand, 0, 1e9) || !isRole(raw.owner)) return null;
      if (!num(raw.x, -2, 2) || !num(raw.y, -SPAN, SPAN) || !num(raw.vx, -10, 10) || !num(raw.vy, -10, 10)) return null;
      if (!(raw.by === null || isRole(raw.by))) return null;
      return { kind: 'puck', game: raw.game, hand: raw.hand, owner: raw.owner, x: raw.x, y: raw.y, vx: raw.vx, vy: raw.vy, by: raw.by };
    case 'goal':
      if (!isGame(raw.game) || !int(raw.against, 0, 99) || !isShot(raw.shot)) return null;
      return { kind: 'goal', game: raw.game, against: raw.against, shot: raw.shot };
    case 'spawn':
      if (!isGame(raw.game) || !int(raw.id, 0, 1e6) || !isSpawn(raw.what) || !num(raw.x, -1, 1) || !num(raw.y, -SPAN, SPAN)) return null;
      return { kind: 'spawn', game: raw.game, id: raw.id, what: raw.what, x: raw.x, y: raw.y };
    case 'power':
      if (!isGame(raw.game) || !int(raw.id, 0, 1e6) || !isPower(raw.what) || !isRole(raw.to)) return null;
      return { kind: 'power', game: raw.game, id: raw.id, what: raw.what, to: raw.to };
    case 'fed':
      if (!isGame(raw.game) || !int(raw.fish, 0, FISH_COUNT - 1) || !int(raw.fed, 0, 999)) return null;
      return { kind: 'fed', game: raw.game, fish: raw.fish, fed: raw.fed };
    case 'leave':
      return { kind: 'leave' };
    default:
      return null;
  }
}

export function puckMsg(m: PuckMsg): Record<string, unknown> {
  return { type: PUCK_MSG, v: 1, ...m };
}

/** Round to keep messages small (well under Daily's 4 KB). */
export const r3 = (v: number) => Math.round(v * 1000) / 1000;

// ── Ownership ────────────────────────────────────────────────────────────

/**
 * Each device's view of who moves the stone. `apply` takes the other
 * device's 'puck' message and says whether to use it: a newer hand-over
 * always wins; the current owner ignores echoes of its own hand.
 */
export interface Ownership { hand: number; owner: Role }
export function acceptPuck(own: Ownership, me: Role, m: { hand: number; owner: Role }): boolean {
  if (m.hand < own.hand) return false;
  if (m.hand === own.hand && own.owner === me) return false;
  return true;
}
/** After a step on the owner's device: has the stone crossed to the other half? */
export function crossed(me: Role, p: Puck): boolean {
  return halfOf(p.y) !== me;
}

/** Score as each player sees it: goals scored BY [host, guest]. */
export function scores(againstHost: number, againstGuest: number): [number, number] {
  return [againstGuest, againstHost];
}
export function matchOver(s: [number, number]): Role | null {
  if (s[0] >= WIN_GOALS) return 0;
  if (s[1] >= WIN_GOALS) return 1;
  return null;
}
