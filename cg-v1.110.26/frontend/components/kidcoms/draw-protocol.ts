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

/** Hue families, each in 5 shades from light (1) to dark (5). */
const HUES = {
  red: ['#FFC9C9', '#FF8A8A', '#E5383B', '#B51F24', '#7A1015'],
  orange: ['#FFD8B0', '#FFAE5C', '#F77F00', '#C25E00', '#823E00'],
  yellow: ['#FFF3B0', '#FFE15C', '#FFC800', '#D9A300', '#8F6B00'],
  green: ['#C8F0CF', '#7DD68C', '#2DA44E', '#1C7A37', '#0F4D22'],
  teal: ['#BFF0EA', '#5FD4C6', '#14A396', '#0B7469', '#054A43'],
  blue: ['#C4DEFF', '#7AB4FF', '#1F7AE0', '#1458A8', '#0A3470'],
  purple: ['#E3CCFA', '#BD8AF0', '#8E44DE', '#6A2BAE', '#431A70'],
  pink: ['#FFD1EA', '#FF9ACD', '#F15BB5', '#C2378C', '#7F1E5A'],
} as const;

const HUE_NAMES: Record<keyof typeof HUES, string> = {
  red: 'red', orange: 'orange', yellow: 'yellow', green: 'green',
  teal: 'teal', blue: 'blue', purple: 'purple', pink: 'pink',
};
const SHADE_NAMES = ['Very light', 'Light', '', 'Dark', 'Very dark'];

/** Skin tones, light to deep, so children can draw people like their family. */
const SKIN = ['#FFE0C7', '#F6CBA6', '#EAB48A', '#D49A6A', '#B97C4F', '#96603B', '#6E4429', '#4A2C1A'];

const NEUTRALS: [string, string, string][] = [
  ['white', 'White', '#FFFFFF'],
  ['grey-1', 'Light grey', '#D0D5DA'],
  ['grey-2', 'Grey', '#8C959F'],
  ['grey-3', 'Dark grey', '#57606A'],
  ['black', 'Black', '#1F2328'],
  ['brown-1', 'Light brown', '#C08A5B'],
  ['brown-2', 'Brown', '#8B5A2B'],
  ['brown-3', 'Dark brown', '#5C3A1E'],
];

export interface Swatch {
  id: string;
  name: string;
  hex: string;
}

/** Rows of swatches as the colour panel shows them (8 per row). */
export const SWATCH_ROWS: { label: string; swatches: Swatch[] }[] = [
  ...[0, 1, 2, 3, 4].map((shade) => ({
    label: shade === 2 ? 'Colours' : `${SHADE_NAMES[shade]} colours`,
    swatches: (Object.keys(HUES) as (keyof typeof HUES)[]).map((hue) => {
      const base = HUE_NAMES[hue];
      const name = shade === 2 ? base[0].toUpperCase() + base.slice(1) : `${SHADE_NAMES[shade]} ${base}`;
      return { id: `${hue}-${shade + 1}`, name, hex: HUES[hue][shade] };
    }),
  })),
  {
    label: 'Skin tones',
    swatches: SKIN.map((hex, i) => ({ id: `skin-${i + 1}`, name: `Skin tone ${i + 1}`, hex })),
  },
  { label: 'Browns, greys, black and white', swatches: NEUTRALS.map(([id, name, hex]) => ({ id, name, hex })) },
];

/** Every colour a peer may name, by id. Only these ever reach the canvas. */
export const PALETTE: Readonly<Record<string, string>> = Object.freeze(
  Object.assign(
    Object.create(null) as Record<string, string>,
    Object.fromEntries(SWATCH_ROWS.flatMap((r) => r.swatches.map((s) => [s.id, s.hex]))),
    // Ids sent by the first version of the pad (8 colours).
    { red: HUES.red[2], orange: HUES.orange[2], yellow: HUES.yellow[2], green: HUES.green[2],
      blue: HUES.blue[2], purple: HUES.purple[2], pink: HUES.pink[2] },
  ),
);

/** A palette id (see PALETTE). */
export type DrawColor = string;
export const DRAW_COLORS: DrawColor[] = SWATCH_ROWS.flatMap((r) => r.swatches.map((s) => s.id));

export type BrushSize = 1 | 2 | 3;
export const BRUSH_SIZES: BrushSize[] = [1, 2, 3];

/**
 * Drawing tools. 'pen' is the first version's only brush; it is still read
 * from older devices and drawn like a marker.
 */
export type DrawTool =
  | 'pencil'
  | 'crayon'
  | 'marker'
  | 'paint'
  | 'watercolor'
  | 'spray'
  | 'glitter'
  | 'rainbow'
  | 'stamp'
  | 'fill'
  | 'eraser'
  | 'pen';
export const DRAW_TOOLS: readonly DrawTool[] = [
  'pencil', 'crayon', 'marker', 'paint', 'watercolor', 'spray', 'glitter', 'rainbow', 'stamp', 'fill', 'eraser', 'pen',
];

export type StampShape = 'star' | 'heart' | 'flower' | 'sun' | 'moon' | 'cloud' | 'paw' | 'fish';
export const STAMP_SHAPES: readonly StampShape[] = ['star', 'heart', 'flower', 'sun', 'moon', 'cloud', 'paw', 'fish'];

/** Seeds are unsigned 32-bit integers. */
export const MAX_SEED = 0xffffffff;

/** Line width per brush size, as a fraction of COORD_MAX (board width). */
const SIZE_WIDTH: Record<BrushSize, number> = { 1: 40, 2: 110, 3: 240 };

const TOOL_WIDTH: Record<DrawTool, number> = {
  pencil: 0.45,
  crayon: 1.1,
  marker: 1,
  pen: 1,
  paint: 1.3,
  watercolor: 1.8,
  spray: 2.4,
  glitter: 1,
  rainbow: 1,
  stamp: 0,
  fill: 0,
  eraser: 2,
};

/** Stamp width in normalized units per brush size. */
const STAMP_WIDTH: Record<BrushSize, number> = { 1: 320, 2: 620, 3: 1100 };

/** Line width (or stamp width) in normalized units. */
export function strokeWidth(size: BrushSize, tool: DrawTool): number {
  if (tool === 'stamp') return STAMP_WIDTH[size];
  return SIZE_WIDTH[size] * TOOL_WIDTH[tool];
}

export type DrawKind =
  | 'open'
  | 'close'
  | 'stroke'
  | 'undo'
  | 'clear'
  | 'sync_request'
  | 'snapshot_begin'
  | 'snapshot_end'
  | 'page';

const KINDS: readonly DrawKind[] = [
  'open',
  'close',
  'stroke',
  'undo',
  'clear',
  'sync_request',
  'snapshot_begin',
  'snapshot_end',
  'page',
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
  /** Seeds the brush texture, so every device draws the same grain. */
  seed?: number;
  /** Which stamp, when tool is 'stamp'. */
  stamp?: StampShape;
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

/**
 * Choose the colouring page (or '' for a blank board). Starting a page
 * clears the board for everyone. When two people pick at once, the later
 * `at` wins (ties broken by `by`), so every device ends on the same page.
 */
export interface PageData extends BaseData {
  kind: 'page';
  /** A colouring page id, or '' for a blank board. */
  page: string;
  /** When it was chosen (the chooser's clock, ms). */
  at: number;
  /** Who chose it (kept when replayed in a snapshot). */
  by: string;
}

export type DrawData = StrokeData | UndoData | SimpleData | PageData;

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

export function pageMessage(senderId: string, page: string, at: number, by: string = senderId): DrawMessage<PageData> {
  return { type: 'draw_together', data: { v: 1, kind: 'page', senderId, page, at, by } };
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
const PAGE_ID = /^[a-z0-9-]{1,40}$/;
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
    if (typeof d.tool !== 'string' || !(DRAW_TOOLS as readonly string[]).includes(d.tool)) return null;
    const tool = d.tool as DrawTool;
    let seed: number | undefined;
    if (d.seed !== undefined) {
      if (typeof d.seed !== 'number' || !Number.isInteger(d.seed) || d.seed < 0 || d.seed > MAX_SEED) return null;
      seed = d.seed;
    }
    let stamp: StampShape | undefined;
    if (tool === 'stamp') {
      if (typeof d.stamp !== 'string' || !(STAMP_SHAPES as readonly string[]).includes(d.stamp)) return null;
      stamp = d.stamp as StampShape;
    }
    if (typeof d.done !== 'boolean') return null;
    if (!isPoints(d.points)) return null;
    // A fill is one tap: a single point, sent whole.
    if (tool === 'fill' && (d.points.length !== 2 || d.seq !== 0 || !d.done)) return null;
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
      tool,
      ...(seed !== undefined ? { seed } : {}),
      ...(stamp ? { stamp } : {}),
      points: d.points.slice(),
      done: d.done,
      ...(author ? { author } : {}),
    });
  }

  if (kind === 'undo') {
    if (typeof d.strokeId !== 'string' || !ID.test(d.strokeId)) return null;
    return undoMessage(senderId, d.strokeId);
  }

  if (kind === 'page') {
    if (typeof d.page !== 'string' || (d.page !== '' && !PAGE_ID.test(d.page))) return null;
    if (typeof d.at !== 'number' || !Number.isSafeInteger(d.at) || d.at < 0) return null;
    if (typeof d.by !== 'string' || !SENDER_ID.test(d.by)) return null;
    return pageMessage(senderId, d.page, d.at, d.by);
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
  seed: number;
  stamp?: StampShape;
  /** Received chunks by seq. */
  chunks: ReadonlyMap<number, readonly number[]>;
  /** Received chunks joined in seq order (flat x,y integers). */
  points: number[];
  /** Seq of the chunk marked done, once it has arrived. */
  lastSeq: number | null;
  /** Every chunk up to and including the last one has arrived. */
  done: boolean;
}

export interface PageChoice {
  /** Colouring page id, or '' for blank. */
  id: string;
  at: number;
  by: string;
}

export interface DrawState {
  /** In drawing order (Map keeps insertion order). */
  strokes: ReadonlyMap<string, DrawStroke>;
  /** Strokes undone or cleared: late chunks for them are ignored. */
  removed: ReadonlySet<string>;
  /** The colouring page, once someone has chosen one. */
  page: PageChoice | null;
}

export function emptyDrawState(): DrawState {
  return { strokes: new Map(), removed: new Set(), page: null };
}

/** Does choice `b` replace choice `a`? Later wins; ties go to the larger id. */
export function isNewerPage(a: PageChoice | null, b: PageChoice): boolean {
  if (!a) return true;
  if (b.at !== a.at) return b.at > a.at;
  return b.by > a.by;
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
        seed: existing?.seed ?? d.seed ?? 0,
        ...((existing ? existing.stamp : d.stamp) ? { stamp: existing ? existing.stamp : d.stamp } : {}),
        chunks,
        points: assemble(chunks),
        lastSeq,
        done,
      };
      const strokes = new Map(state.strokes);
      strokes.set(key, stroke);
      return { strokes, removed: state.removed, page: state.page };
    }

    case 'undo': {
      // Keyed by the sender: a person can only undo their own strokes.
      const key = strokeKey(d.senderId, d.strokeId);
      const removed = new Set(state.removed);
      removed.add(key);
      if (!state.strokes.has(key)) return { strokes: state.strokes, removed, page: state.page };
      const strokes = new Map(state.strokes);
      strokes.delete(key);
      return { strokes, removed, page: state.page };
    }

    case 'clear': {
      if (state.strokes.size === 0) return state;
      const removed = new Set(state.removed);
      for (const key of state.strokes.keys()) removed.add(key);
      return { strokes: new Map(), removed, page: state.page };
    }

    case 'page': {
      const choice: PageChoice = { id: d.page, at: d.at, by: d.by };
      if (!isNewerPage(state.page, choice)) return state;
      // A new page starts with a clean board.
      const removed = new Set(state.removed);
      for (const key of state.strokes.keys()) removed.add(key);
      return { strokes: new Map(), removed, page: choice };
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
  // The page first: on a device that had an older page it clears the board,
  // and the strokes that follow then land on the right page.
  if (state.page) out.push(pageMessage(senderId, state.page.id, state.page.at, state.page.by));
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
          seed: stroke.seed,
          ...(stroke.stamp ? { stamp: stroke.stamp } : {}),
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
