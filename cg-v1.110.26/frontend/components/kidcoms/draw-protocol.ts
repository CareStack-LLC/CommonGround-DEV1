/**
 * Draw Together peer message protocol and drawing state. No app imports, so it
 * can be unit tested on its own (see __tests__/draw-protocol.test.ts).
 *
 * Messages travel over Daily's `sendAppMessage`, which silently drops anything
 * over ~4 KB, so a stroke is sent as small chunks while it is being drawn and
 * every message stays well under MAX_MESSAGE_BYTES. Points live in a 0..10000
 * normalized space over a fixed 4:3 board, so devices with different screen
 * sizes line up. Peers only ever send palette ids, sizes and integers: nothing
 * a peer sends is rendered as text, a link or an image.
 */

/** The drawing board's fixed width:height ratio on every device. */
export const BOARD_ASPECT = 4 / 3;
/** Normalized coordinates run 0..COORD_MAX on both axes. */
export const COORD_MAX = 10000;
/** Points (x,y pairs) per chunk. 200 points ≈ 2.5 KB of JSON at worst. */
export const MAX_POINTS_PER_CHUNK = 200;
/** Every message must stay under this many bytes (Daily's cap is ~4 KB). */
export const MAX_MESSAGE_BYTES = 3500;
/** Chunks per stroke (seq runs 0..MAX_CHUNKS_PER_STROKE-1). */
export const MAX_CHUNKS_PER_STROKE = 1000;
/** Points kept per stroke; later chunks are ignored. */
export const MAX_POINTS_PER_STROKE = 10000;
/** Strokes kept on the board; new strokes beyond this are ignored. */
export const MAX_STROKES = 1500;

export const PALETTE = {
  black: '#1F2328',
  red: '#E5383B',
  orange: '#F77F00',
  yellow: '#FFC800',
  green: '#2DA44E',
  blue: '#1F7AE0',
  purple: '#8E44DE',
  pink: '#F15BB5',
} as const;

export type DrawColor = keyof typeof PALETTE;
export const DRAW_COLORS = Object.keys(PALETTE) as DrawColor[];

export type BrushSize = 1 | 2 | 3;
export const BRUSH_SIZES: BrushSize[] = [1, 2, 3];
export type DrawTool = 'pen' | 'eraser';

/** Line width per brush size, as a fraction of COORD_MAX (board width). */
const SIZE_WIDTH: Record<BrushSize, number> = { 1: 40, 2: 110, 3: 240 };

/** Line width in normalized units (the eraser is twice as wide). */
export function strokeWidth(size: BrushSize, tool: DrawTool): number {
  return SIZE_WIDTH[size] * (tool === 'eraser' ? 2 : 1);
}

export type DrawKind =
  | 'open'
  | 'close'
  | 'stroke'
  | 'undo'
  | 'clear'
  | 'sync_request'
  | 'snapshot_begin'
  | 'snapshot_end';

const KINDS: readonly DrawKind[] = [
  'open',
  'close',
  'stroke',
  'undo',
  'clear',
  'sync_request',
  'snapshot_begin',
  'snapshot_end',
];

interface BaseData {
  v: 1;
  senderId: string;
}

export interface StrokeData extends BaseData {
  kind: 'stroke';
  strokeId: string;
  /** Chunk index within the stroke, from 0. */
  seq: number;
  color: DrawColor;
  size: BrushSize;
  tool: DrawTool;
  /** Flat [x0, y0, x1, y1, …] integers in 0..COORD_MAX. */
  points: number[];
  /** True on the stroke's last chunk. */
  done: boolean;
  /** Who drew it, when replayed by someone else in a snapshot. */
  author?: string;
}

export interface UndoData extends BaseData {
  kind: 'undo';
  strokeId: string;
}

export interface SimpleData extends BaseData {
  kind: 'open' | 'close' | 'clear' | 'sync_request' | 'snapshot_begin' | 'snapshot_end';
}

export type DrawData = StrokeData | UndoData | SimpleData;

export interface DrawMessage<D extends DrawData = DrawData> {
  type: 'draw_together';
  data: D;
}

export function drawMessage(
  kind: SimpleData['kind'],
  senderId: string,
): DrawMessage<SimpleData> {
  return { type: 'draw_together', data: { v: 1, kind, senderId } };
}

export function undoMessage(senderId: string, strokeId: string): DrawMessage<UndoData> {
  return { type: 'draw_together', data: { v: 1, kind: 'undo', senderId, strokeId } };
}

export function strokeMessage(
  senderId: string,
  stroke: Omit<StrokeData, 'v' | 'kind' | 'senderId'>,
): DrawMessage<StrokeData> {
  return { type: 'draw_together', data: { v: 1, kind: 'stroke', senderId, ...stroke } };
}

// ── Sizes, chunking, normalizing ─────────────────────────────────────────

/** UTF-8 byte length of the message as JSON (what Daily measures). */
export function messageBytes(msg: unknown): number {
  const json = JSON.stringify(msg) ?? '';
  let bytes = 0;
  for (let i = 0; i < json.length; i += 1) {
    const code = json.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** Split a flat point array into chunks of at most `maxPointsPerChunk` points. */
export function chunkStroke(points: readonly number[], maxPointsPerChunk = MAX_POINTS_PER_CHUNK): number[][] {
  const per = Math.max(1, Math.floor(maxPointsPerChunk)) * 2;
  if (points.length === 0) return [[]];
  const chunks: number[][] = [];
  for (let i = 0; i < points.length; i += per) chunks.push(points.slice(i, i + per));
  return chunks;
}

/** Pixel position along an extent → integer 0..COORD_MAX. */
export function normalize(px: number, extent: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(extent) || extent <= 0) return 0;
  return clampCoord(Math.round((px / extent) * COORD_MAX));
}

/** Integer 0..COORD_MAX → pixel position along an extent. */
export function denormalize(value: number, extent: number): number {
  return (value / COORD_MAX) * extent;
}

export function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(COORD_MAX, Math.max(0, Math.round(value)));
}

/** Pixel point on a board of `width`×`height` → normalized [x, y]. */
export function quantizePoint(x: number, y: number, width: number, height: number): [number, number] {
  return [normalize(x, width), normalize(y, height)];
}

// ── Validation ───────────────────────────────────────────────────────────

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const SENDER_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

/** True when `value` can be used as a senderId / author. */
export function isSenderId(value: unknown): value is string {
  return typeof value === 'string' && SENDER_ID.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isColor(value: unknown): value is DrawColor {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PALETTE, value);
}

function isPoints(value: unknown): value is number[] {
  if (!Array.isArray(value)) return false;
  if (value.length % 2 !== 0 || value.length > MAX_POINTS_PER_CHUNK * 2) return false;
  for (const n of value) {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > COORD_MAX) return false;
  }
  return true;
}

/**
 * Read a message from a peer. Returns a freshly built message (unknown fields
 * dropped) or null for anything that is not a well-formed Draw Together
 * message.
 */
export function readDrawMessage(raw: unknown): DrawMessage | null {
  if (!isRecord(raw) || raw.type !== 'draw_together' || !isRecord(raw.data)) return null;
  const d = raw.data;
  if (d.v !== 1) return null;
  if (typeof d.kind !== 'string' || !(KINDS as readonly string[]).includes(d.kind)) return null;
  if (typeof d.senderId !== 'string' || !SENDER_ID.test(d.senderId)) return null;
  const senderId = d.senderId;
  const kind = d.kind as DrawKind;

  if (kind === 'stroke') {
    if (typeof d.strokeId !== 'string' || !ID.test(d.strokeId)) return null;
    if (typeof d.seq !== 'number' || !Number.isInteger(d.seq) || d.seq < 0 || d.seq >= MAX_CHUNKS_PER_STROKE) {
      return null;
    }
    if (!isColor(d.color)) return null;
    if (d.size !== 1 && d.size !== 2 && d.size !== 3) return null;
    if (d.tool !== 'pen' && d.tool !== 'eraser') return null;
    if (typeof d.done !== 'boolean') return null;
    if (!isPoints(d.points)) return null;
    if (d.points.length === 0 && !d.done) return null;
    let author: string | undefined;
    if (d.author !== undefined) {
      if (typeof d.author !== 'string' || !SENDER_ID.test(d.author)) return null;
      author = d.author;
    }
    return strokeMessage(senderId, {
      strokeId: d.strokeId,
      seq: d.seq,
      color: d.color,
      size: d.size,
      tool: d.tool,
      points: d.points.slice(),
      done: d.done,
      ...(author ? { author } : {}),
    });
  }

  if (kind === 'undo') {
    if (typeof d.strokeId !== 'string' || !ID.test(d.strokeId)) return null;
    return undoMessage(senderId, d.strokeId);
  }

  return drawMessage(kind, senderId);
}

// ── Drawing state ────────────────────────────────────────────────────────

export interface DrawStroke {
  /** `${author}/${id}` — unique across people. */
  key: string;
  id: string;
  author: string;
  color: DrawColor;
  size: BrushSize;
  tool: DrawTool;
  /** Received chunks by seq. */
  chunks: ReadonlyMap<number, readonly number[]>;
  /** Received chunks joined in seq order (flat x,y integers). */
  points: number[];
  /** Seq of the chunk marked done, once it has arrived. */
  lastSeq: number | null;
  /** Every chunk up to and including the last one has arrived. */
  done: boolean;
}

export interface DrawState {
  /** In drawing order (Map keeps insertion order). */
  strokes: ReadonlyMap<string, DrawStroke>;
  /** Strokes undone or cleared: late chunks for them are ignored. */
  removed: ReadonlySet<string>;
}

export function emptyDrawState(): DrawState {
  return { strokes: new Map(), removed: new Set() };
}

export function strokeKey(author: string, strokeId: string): string {
  return `${author}/${strokeId}`;
}

function assemble(chunks: ReadonlyMap<number, readonly number[]>): number[] {
  const seqs = Array.from(chunks.keys()).sort((a, b) => a - b);
  const out: number[] = [];
  for (const s of seqs) {
    const c = chunks.get(s);
    if (c) for (const n of c) out.push(n);
  }
  return out;
}

/**
 * Apply one validated message. Returns a new state, or the same state object
 * when nothing changed (duplicate chunk, unknown stroke, non-state kinds).
 */
export function applyDrawMessage(state: DrawState, msg: DrawMessage): DrawState {
  const d = msg.data;
  switch (d.kind) {
    case 'stroke': {
      const author = d.author ?? d.senderId;
      const key = strokeKey(author, d.strokeId);
      if (state.removed.has(key)) return state;
      const existing = state.strokes.get(key);
      if (!existing && state.strokes.size >= MAX_STROKES) return state;
      if (existing?.chunks.has(d.seq)) return state;
      if (existing && existing.lastSeq !== null && d.seq > existing.lastSeq) return state;
      if ((existing?.points.length ?? 0) + d.points.length > MAX_POINTS_PER_STROKE * 2) return state;

      const chunks = new Map(existing?.chunks ?? []);
      chunks.set(d.seq, d.points);
      const lastSeq = d.done ? d.seq : existing?.lastSeq ?? null;
      let done = false;
      if (lastSeq !== null) {
        done = true;
        for (let s = 0; s <= lastSeq; s += 1) {
          if (!chunks.has(s)) {
            done = false;
            break;
          }
        }
      }
      const stroke: DrawStroke = {
        key,
        id: d.strokeId,
        author,
        color: existing?.color ?? d.color,
        size: existing?.size ?? d.size,
        tool: existing?.tool ?? d.tool,
        chunks,
        points: assemble(chunks),
        lastSeq,
        done,
      };
      const strokes = new Map(state.strokes);
      strokes.set(key, stroke);
      return { strokes, removed: state.removed };
    }

    case 'undo': {
      // Keyed by the sender: a person can only undo their own strokes.
      const key = strokeKey(d.senderId, d.strokeId);
      const removed = new Set(state.removed);
      removed.add(key);
      if (!state.strokes.has(key)) return { strokes: state.strokes, removed };
      const strokes = new Map(state.strokes);
      strokes.delete(key);
      return { strokes, removed };
    }

    case 'clear': {
      if (state.strokes.size === 0) return state;
      const removed = new Set(state.removed);
      for (const key of state.strokes.keys()) removed.add(key);
      return { strokes: new Map(), removed };
    }

    default:
      return state;
  }
}

/**
 * Everything on the board, as messages for someone who just opened the pad:
 * `snapshot_begin`, each stroke re-sent as ordinary chunks (with its author),
 * then `snapshot_end`.
 */
export function snapshotMessages(state: DrawState, senderId: string): DrawMessage[] {
  const out: DrawMessage[] = [drawMessage('snapshot_begin', senderId)];
  for (const stroke of state.strokes.values()) {
    const chunks = chunkStroke(stroke.points, MAX_POINTS_PER_CHUNK);
    chunks.forEach((points, seq) => {
      out.push(
        strokeMessage(senderId, {
          strokeId: stroke.id,
          seq,
          color: stroke.color,
          size: stroke.size,
          tool: stroke.tool,
          points,
          done: seq === chunks.length - 1,
          author: stroke.author,
        }),
      );
    });
  }
  out.push(drawMessage('snapshot_end', senderId));
  return out;
}
