/**
 * Play-together protocol over Daily app-messages (`type: 'cg-game'`).
 * Pure and dependency-free so it can be unit tested with node:test.
 *
 * Model
 * - Players: the two smallest Daily session ids in the call. The smallest
 *   is the host (player 0, goes first); the next is the guest (player 1).
 *   Anyone else watches. Both devices compute this from the same
 *   participant list, so they agree without a handshake.
 * - The host owns the game. It checks every move with the pure rules in
 *   lib/games and broadcasts the full state as
 *   `{ kind: 'state', epoch, seq, host, state }`.
 * - `epoch` is a random id the host picks when it starts or restarts a game
 *   (or takes over as host). A guest accepts a state with a different epoch
 *   whatever its seq, and a higher seq within the same epoch. This makes a
 *   host restart, a reload or a host change heal instead of freezing.
 * - `host` is the sender's session id: a guest only accepts states from the
 *   host it computed, so a stale host can't overwrite the game.
 * - `move` carries the epoch it was made in, so a move against an old game
 *   is never applied to a new one.
 * - `invite` asks the other device to open the same game. `leave` says the
 *   sender closed the game; the other side shows "<name> left the game".
 *
 * Validation is strict: unknown kinds, unknown game ids, bad epochs or
 * malformed states are dropped. Peer-provided strings are never rendered;
 * names come from the call's own participant list.
 */

export const GAME_MSG_TYPE = 'cg-game';

/** Two-player games that run inside a call (ids match lib/games). */
export const SHARED_GAME_IDS = [
  'tic-tac-toe', 'connect-four', 'checkers', 'dots-and-boxes', 'memory-match', 'question-jar', 'story-stones',
  'word-hunt', 'jigsaw', 'bridge-builder', 'colour-mixers', 'drone-race', 'puck-pond', 'river-run', 'spot-it',
] as const;
export type SharedGameId = (typeof SHARED_GAME_IDS)[number];

export function isSharedGameId(v: unknown): v is SharedGameId {
  return typeof v === 'string' && (SHARED_GAME_IDS as readonly string[]).includes(v);
}

/**
 * Map a requested game id (for example a Goodnight call's calm game) to a
 * shared game, or null to show the game list.
 */
export function resolveGameId(id: string | null | undefined): SharedGameId | null {
  if (!id) return null;
  if (id === 'memory-game') return 'memory-match';
  // TODO(draw-together): Goodnight's 'drawing-pad' should open the shared
  // "Draw together" board once it lands; until then show the game list.
  return isSharedGameId(id) ? id : null;
}

type PlainObject = Record<string, unknown>;

export type GameMsg =
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'hello' }
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'move'; epoch: string; move: PlainObject }
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'state'; epoch: string; seq: number; host: string; state: PlainObject }
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'reset'; epoch: string }
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'invite' }
  | { type: typeof GAME_MSG_TYPE; game: SharedGameId; kind: 'leave' };

const EPOCH_RE = /^[A-Za-z0-9]{6,32}$/;
const SESSION_RE = /^[A-Za-z0-9_-]{1,128}$/;

function isPlainObject(v: unknown): v is PlainObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isEpoch(v: unknown): v is string {
  return typeof v === 'string' && EPOCH_RE.test(v);
}

export function makeEpoch(rand: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 12; i++) out += Math.floor(rand() * 36).toString(36);
  return out;
}

/** Parse an incoming app-message. Returns null for anything not well formed. */
export function parseGameMsg(data: unknown): GameMsg | null {
  if (!isPlainObject(data) || data.type !== GAME_MSG_TYPE || !isSharedGameId(data.game)) return null;
  const game = data.game;
  switch (data.kind) {
    case 'hello':
    case 'invite':
    case 'leave':
      return { type: GAME_MSG_TYPE, game, kind: data.kind };
    case 'reset':
      return isEpoch(data.epoch) ? { type: GAME_MSG_TYPE, game, kind: 'reset', epoch: data.epoch } : null;
    case 'move':
      if (!isEpoch(data.epoch) || !isPlainObject(data.move)) return null;
      return { type: GAME_MSG_TYPE, game, kind: 'move', epoch: data.epoch, move: data.move };
    case 'state': {
      const { epoch, seq, host, state } = data;
      if (!isEpoch(epoch) || typeof host !== 'string' || !SESSION_RE.test(host)) return null;
      if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
      if (!isPlainObject(state) || !isPlausibleState(game, state)) return null;
      return { type: GAME_MSG_TYPE, game, kind: 'state', epoch, seq, host, state };
    }
    default:
      return null;
  }
}

// ── State shape checks (a guest renders only what passes these) ──────────

const isPlayer = (v: unknown) => v === 0 || v === 1;
const isCell = (v: unknown) => v === null || isPlayer(v);
const isOutcome = (v: unknown) => v === null || v === 'draw' || isPlayer(v);
const cells = (v: unknown, n: number, ok: (x: unknown) => boolean) => Array.isArray(v) && v.length === n && v.every(ok);
const isIndexList = (v: unknown, max: number, n: number) =>
  Array.isArray(v) && v.length <= n && v.every((x) => Number.isInteger(x) && x >= 0 && x < max);
const isScore = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 0);

/** Board sizes; kept in step with lib/games (the tests check against init()). */
export const SHAPES = { ticTacToe: 9, connectFour: 42, checkers: 64, dotsLines: 20, dotsBoxes: 16, memoryCards: 16, storyStones: 9 } as const;
/** Upper bounds for ids into the talk games' own lists (the components also check). */
const MAX_CARD_ID = 1000;
const MAX_STONE_ID = 100;
const QJ_BANDS = ['little', 'middle', 'big'];
const QJ_TOPICS = ['all', 'silly', 'favourites', 'today', 'imagine'];
const isCount = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const WH_LEVELS = ['easy', 'medium', 'hard'];
const WH_THEMES = ['animals', 'ocean', 'space', 'food', 'nature', 'sports'];
/** Word Hunt has at most this many words; jigsaw piece counts per level. */
const MAX_WORDS = 20;
const JIGSAW_PIECES: Record<string, number> = { p6: 6, p12: 12, p20: 20, p48: 48 };
const PAGE_ID_RE = /^[a-z0-9-]{1,40}$/;
const BB_LEVELS = ['little', 'middle', 'big'];
/** Bridge Builder: at most 16 path tiles + 3 spares, on a grid of at most 6 × 6. */
const BB_MAX_TILES = 24;
const BB_MAX_CELLS = 36;
const CM_LEVELS = ['match', 'mix', 'shade'];
const SI_SCENES = ['kitchen', 'beach', 'space'];
const SI_LEVELS = ['easy', 'medium', 'hard'];
/** Spot It: a scene has at most 16 spots, a round at most 7 differences. */
const SI_MAX_SPOTS = 16;
const SI_MAX_DIFFS = 7;
const CM_MAX_PATCHES = 12;
const CM_MAX_DROPS = 8;
const isUniqueIndexList = (v: unknown, max: number, n: number) =>
  isIndexList(v, max, n) && new Set(v as number[]).size === (v as number[]).length;

export function isPlausibleState(game: SharedGameId, s: PlainObject): boolean {
  if (!isPlayer(s.turn) || !isOutcome(s.outcome)) return false;
  switch (game) {
    case 'tic-tac-toe':
      return cells(s.board, SHAPES.ticTacToe, isCell) && isIndexList(s.line, 9, 3);
    case 'connect-four':
      return cells(s.board, SHAPES.connectFour, isCell) && (s.last === null || (Number.isInteger(s.last) && (s.last as number) >= 0 && (s.last as number) < SHAPES.connectFour));
    case 'checkers':
      return (
        cells(s.board, SHAPES.checkers, (x) => x === null || (isPlainObject(x) && isPlayer(x.p) && typeof x.king === 'boolean')) &&
        (s.mustContinue === null || (Number.isInteger(s.mustContinue) && (s.mustContinue as number) >= 0 && (s.mustContinue as number) < 64))
      );
    case 'dots-and-boxes':
      return cells(s.h, SHAPES.dotsLines, isCell) && cells(s.v, SHAPES.dotsLines, isCell) && cells(s.boxes, SHAPES.dotsBoxes, isCell) && isScore(s.score);
    case 'memory-match':
      return (
        cells(s.cards, SHAPES.memoryCards, (x) => typeof x === 'string' && x.length <= 8) &&
        cells(s.matched, SHAPES.memoryCards, isCell) && isIndexList(s.open, SHAPES.memoryCards, 2) && isScore(s.score)
      );
    case 'question-jar':
      return (
        QJ_BANDS.includes(s.band as string) && QJ_TOPICS.includes(s.topic as string) &&
        isCount(s.seed) && isCount(s.n) &&
        (s.card === null || (Number.isInteger(s.card) && (s.card as number) >= 0 && (s.card as number) < MAX_CARD_ID))
      );
    case 'story-stones':
      return (
        cells(s.stones, SHAPES.storyStones, (x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < MAX_STONE_ID) &&
        isUniqueIndexList(s.order, SHAPES.storyStones, SHAPES.storyStones)
      );
    case 'word-hunt':
      return (
        WH_LEVELS.includes(s.level as string) && WH_THEMES.includes(s.theme as string) && isCount(s.seed) &&
        isUniqueIndexList(s.found, MAX_WORDS, MAX_WORDS) &&
        Array.isArray(s.finders) && s.finders.length === (s.found as unknown[]).length && s.finders.every(isPlayer)
      );
    case 'drone-race':
    case 'puck-pond':
    case 'river-run':
      // The real-time games have their own messages ('cg-race',
      // 'cg-puck', 'cg-river'); they never send game states.
      return false;
    case 'bridge-builder': {
      const rot = s.rot, at = s.at;
      if (!BB_LEVELS.includes(s.level as string) || !isCount(s.seed)) return false;
      if (!Array.isArray(rot) || !Array.isArray(at) || rot.length !== at.length || rot.length > BB_MAX_TILES) return false;
      if (!rot.every((r) => r === 0 || r === 1 || r === 2 || r === 3)) return false;
      if (!at.every((c) => Number.isInteger(c) && c >= -1 && c < BB_MAX_CELLS)) return false;
      const placed = (at as number[]).filter((c) => c >= 0);
      return new Set(placed).size === placed.length;
    }
    case 'spot-it':
      return (
        SI_SCENES.includes(s.scene as string) && SI_LEVELS.includes(s.level as string) && isCount(s.seed) &&
        isUniqueIndexList(s.found, SI_MAX_SPOTS, SI_MAX_DIFFS) &&
        Array.isArray(s.finders) && s.finders.length === (s.found as unknown[]).length && s.finders.every(isPlayer)
      );
    case 'colour-mixers': {
      const pot = s.pot;
      return (
        CM_LEVELS.includes(s.level as string) && Number.isInteger(s.painting) && (s.painting as number) >= 0 && (s.painting as number) < 50 &&
        isCount(s.seed) && Array.isArray(s.filled) && s.filled.length > 0 && s.filled.length <= CM_MAX_PATCHES && s.filled.every(isCell) &&
        (s.sel === null || (Number.isInteger(s.sel) && (s.sel as number) >= 0 && (s.sel as number) < s.filled.length)) &&
        Array.isArray(pot) && pot.length === 4 && pot.every((v) => Number.isInteger(v) && v >= 0 && v <= CM_MAX_DROPS)
      );
    }
    case 'jigsaw': {
      const n = JIGSAW_PIECES[s.level as string];
      const heldOk = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) < n);
      return (
        !!n && typeof s.picture === 'string' && PAGE_ID_RE.test(s.picture) && isCount(s.seed) &&
        cells(s.placed, n, isCell) && Array.isArray(s.held) && s.held.length === 2 && s.held.every(heldOk)
      );
    }
  }
}

// ── Roles ────────────────────────────────────────────────────────────────

export interface Players { host: string | null; guest: string | null }

/** Host = smallest session id, guest = next smallest. Same answer on every device. */
export function choosePlayers(sessionIds: Iterable<string>): Players {
  const ids = Array.from(new Set(Array.from(sessionIds).filter((id) => typeof id === 'string' && id.length > 0))).sort();
  return { host: ids[0] ?? null, guest: ids[1] ?? null };
}

/** 0 = host, 1 = guest, null = watching (or not in the call yet). */
export function roleOf(localId: string | null | undefined, p: Players): 0 | 1 | null {
  if (!localId) return null;
  if (localId === p.host) return 0;
  if (localId === p.guest) return 1;
  return null;
}

// ── Acceptance rules ─────────────────────────────────────────────────────

export interface SyncPosition { epoch: string | null; seq: number }

/**
 * Should a non-host device take this state? Only from the host it computed
 * (and the message must name the sender as host). A new epoch always wins;
 * within an epoch only a higher seq.
 */
export function acceptState(
  cur: SyncPosition,
  msg: { epoch: string; seq: number; host: string },
  fromId: string | null | undefined,
  expectedHost: string | null,
): boolean {
  if (!fromId || !expectedHost || fromId !== expectedHost || msg.host !== fromId) return false;
  if (cur.epoch !== msg.epoch) return true;
  return msg.seq > cur.seq;
}

/** The host only takes moves (and resets) from the guest, in the current game. */
export function acceptMove(
  fromId: string | null | undefined,
  players: Players,
  msgEpoch: string,
  curEpoch: string | null,
): boolean {
  return !!fromId && fromId === players.guest && curEpoch !== null && msgEpoch === curEpoch;
}

/** Invites and leaves only count from someone else on the call. */
export function fromRemote(fromId: string | null | undefined, localId: string | null | undefined, remoteIds: Iterable<string>): boolean {
  if (!fromId || fromId === localId) return false;
  for (const id of remoteIds) if (id === fromId) return true;
  return false;
}

/** The opponent of `localId`, or null when watching or alone. */
export function opponentOf(localId: string | null | undefined, p: Players): string | null {
  const role = roleOf(localId, p);
  if (role === 0) return p.guest;
  if (role === 1) return p.host;
  return null;
}
