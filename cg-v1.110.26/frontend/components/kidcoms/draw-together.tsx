'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import {
  BookImage,
  Brush,
  ChevronDown,
  Droplets,
  Eraser,
  Highlighter,
  PaintBucket,
  Paintbrush,
  Pencil,
  Rainbow,
  Sparkles,
  SprayCan,
  Stamp,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { CallBubbles, type BubbleParticipant } from './call-bubbles';
import {
  BOARD_ASPECT,
  BRUSH_SIZES,
  COORD_MAX,
  MAX_CHUNKS_PER_STROKE,
  MAX_POINTS_PER_CHUNK,
  MAX_POINTS_PER_STROKE,
  PALETTE,
  STAMP_SHAPES,
  SWATCH_ROWS,
  applyDrawMessage,
  chunkStroke,
  drawMessage,
  emptyDrawState,
  isSenderId,
  pageMessage,
  quantizePoint,
  readDrawMessage,
  snapshotMessages,
  strokeKey,
  strokeMessage,
  undoMessage,
  type BrushSize,
  type DrawColor,
  type DrawMessage,
  type DrawState,
  type DrawTool,
  type StampShape,
} from './draw-protocol';
import { newSeed, paintBrushStroke, stampPathData, type Ctx2D } from './draw-brushes';
import {
  COLOURING_PAGES,
  LINE_WIDTH,
  PAGE_BANDS,
  PAGE_H,
  PAGE_W,
  pageById,
  type ColouringPage,
  type PageBand,
} from './colouring-pages';
import { labelRegions, regionAt, regionMask, type RegionMap } from './colouring-fill';

/** How often a stroke being drawn is sent to the other person. */
const FLUSH_MS = 60;
/** Snapshot replay is paced so a big drawing doesn't flood the call. */
const SNAPSHOT_BATCH = 15;
const SNAPSHOT_GAP_MS = 80;

const COLOR_NAMES: Record<string, string> = Object.fromEntries(
  SWATCH_ROWS.flatMap((r) => r.swatches.map((sw) => [sw.id, sw.name])),
);

type PickTool = Exclude<DrawTool, 'pen'>;
interface ToolInfo {
  id: PickTool;
  label: string;
  icon: LucideIcon;
}
/** Always on the toolbar. */
const MAIN_TOOLS: ToolInfo[] = [
  { id: 'crayon', label: 'Crayon', icon: Brush },
  { id: 'marker', label: 'Marker', icon: Highlighter },
  { id: 'paint', label: 'Paint', icon: Paintbrush },
  { id: 'stamp', label: 'Stamps', icon: Stamp },
  { id: 'eraser', label: 'Eraser', icon: Eraser },
];
/** Shown first while a colouring page is open. */
const FILL_TOOL: ToolInfo = { id: 'fill', label: 'Fill', icon: PaintBucket };
/** Behind "More". */
const MORE_TOOLS: ToolInfo[] = [
  { id: 'pencil', label: 'Pencil', icon: Pencil },
  { id: 'watercolor', label: 'Watercolour', icon: Droplets },
  { id: 'spray', label: 'Spray', icon: SprayCan },
  { id: 'glitter', label: 'Glitter', icon: Sparkles },
  { id: 'rainbow', label: 'Rainbow', icon: Rainbow },
];

const STAMP_NAMES: Record<StampShape, string> = {
  star: 'Star',
  heart: 'Heart',
  flower: 'Flower',
  sun: 'Sun',
  moon: 'Moon',
  cloud: 'Cloud',
  paw: 'Paw print',
  fish: 'Fish',
};

const SIZE_NAMES: Record<BrushSize, string> = { 1: 'Thin', 2: 'Medium', 3: 'Thick' };
const SIZE_DOT: Record<BrushSize, number> = { 1: 6, 2: 12, 3: 20 };

/**
 * The drawing for one call. Lives outside React, keyed by the Daily call, so
 * closing and reopening the pad during the same call keeps the picture.
 */
interface PadStore {
  state: DrawState;
  /** My stroke ids, oldest first (for Undo). */
  mine: string[];
  /** Used as my senderId when the page has no usable user id. */
  fallbackId: string;
}

const stores = new WeakMap<DailyCall, PadStore>();
let detachedStore: PadStore | null = null;

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function newStore(): PadStore {
  return { state: emptyDrawState(), mine: [], fallbackId: `guest-${newId()}` };
}

function storeFor(call: DailyCall | null): PadStore {
  if (!call) {
    if (!detachedStore) detachedStore = newStore();
    return detachedStore;
  }
  let store = stores.get(call);
  if (!store) {
    store = newStore();
    stores.set(call, store);
  }
  return store;
}

interface LiveStroke {
  strokeId: string;
  seq: number;
  color: DrawColor;
  size: BrushSize;
  tool: DrawTool;
  seed: number;
  stamp?: StampShape;
  /** Points not yet sent. */
  pending: number[];
  /** Points sent so far. */
  sent: number;
  lastX: number;
  lastY: number;
  pointerId: number;
}

interface DrawTogetherProps {
  isActive: boolean;
  userId: string;
  /** The joined Daily call, or null. The pad (re)subscribes when it changes. */
  call: DailyCall | null;
  /** Fallback for sending when `call` is not passed yet. */
  callRef?: React.RefObject<DailyCall | null>;
  participants: Map<string, BubbleParticipant>;
  onExit: () => void;
}

/** My newest stroke still on the board (for Undo). */
function myLastStroke(store: PadStore, senderId: string): string | null {
  for (let i = store.mine.length - 1; i >= 0; i -= 1) {
    if (store.state.strokes.has(strokeKey(senderId, store.mine[i]))) return store.mine[i];
  }
  return null;
}

type StrokeLike = Parameters<typeof paintBrushStroke>[1];

/**
 * A colouring page's lines on the fixed fill grid, with its shapes numbered.
 * Built once per page; coloured shape images are cached as they're used.
 */
interface PageRaster {
  labels: RegionMap;
  shapes: Map<string, HTMLCanvasElement>;
}
const rasters = new Map<string, PageRaster | null>();

function rasterFor(page: ColouringPage): PageRaster | null {
  if (rasters.has(page.id)) return rasters.get(page.id) ?? null;
  let raster: PageRaster | null = null;
  try {
    const c = document.createElement('canvas');
    c.width = PAGE_W;
    c.height = PAGE_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.lineWidth = LINE_WIDTH[page.band];
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#000';
      for (const d of page.paths) ctx.stroke(new Path2D(d));
      const px = ctx.getImageData(0, 0, PAGE_W, PAGE_H).data;
      const walls = new Uint8Array(PAGE_W * PAGE_H);
      for (let i = 0; i < walls.length; i += 1) walls[i] = px[i * 4 + 3] >= 64 ? 1 : 0;
      raster = { labels: labelRegions(walls, PAGE_W, PAGE_H).labels, shapes: new Map() };
    }
  } catch {
    raster = null; // No canvas (very old browser): fills just don't show.
  }
  rasters.set(page.id, raster);
  return raster;
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Paint a fill: the shape under the tap, in the stroke's colour. */
function paintFill(ctx: CanvasRenderingContext2D, stroke: StrokeLike, w: number, h: number, page: ColouringPage | undefined) {
  if (!page || stroke.points.length < 2) return;
  const raster = rasterFor(page);
  if (!raster) return;
  const gx = (stroke.points[0] / COORD_MAX) * (PAGE_W - 1);
  const gy = (stroke.points[1] / COORD_MAX) * (PAGE_H - 1);
  const label = regionAt(raster.labels, PAGE_W, PAGE_H, gx, gy);
  if (!label) return;
  const hex = PALETTE[stroke.color] ?? '#1F2328';
  const key = `${label}|${hex}`;
  let shape = raster.shapes.get(key);
  if (!shape) {
    const mask = regionMask(raster.labels, PAGE_W, PAGE_H, label);
    shape = document.createElement('canvas');
    shape.width = PAGE_W;
    shape.height = PAGE_H;
    const sctx = shape.getContext('2d');
    if (!sctx) return;
    const img = sctx.createImageData(PAGE_W, PAGE_H);
    const [r, g, b] = hexToRgb(hex);
    for (let i = 0; i < mask.length; i += 1) {
      if (!mask[i]) continue;
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
    raster.shapes.set(key, shape);
  }
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(shape, 0, 0, w, h);
  ctx.restore();
}

function paint(ctx: CanvasRenderingContext2D, stroke: StrokeLike, w: number, h: number, page?: ColouringPage) {
  if (stroke.tool === 'fill') paintFill(ctx, stroke, w, h, page);
  else paintBrushStroke(ctx as unknown as Ctx2D, stroke, w, h);
}

/** The page's lines, drawn above the paint so colouring never covers them. */
function PageLines({ page, className }: { page: ColouringPage; className?: string }) {
  return (
    <svg viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} className={className} aria-hidden="true" preserveAspectRatio="none">
      {page.paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="#1F2328" strokeWidth={LINE_WIDTH[page.band]} strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </svg>
  );
}

/**
 * Finished strokes are drawn once into this layer, so a board full of
 * textured brushes doesn't have to be redrawn every frame.
 */
interface BakedLayer {
  canvas: HTMLCanvasElement | null;
  /** Keys of the strokes baked in, in board order. */
  keys: string[];
  w: number;
  h: number;
  dpr: number;
}

/**
 * Draw Together: a simple shared drawing pad for kids on a call. Strokes are
 * sent in small chunks while they are drawn (see draw-protocol.ts), so the
 * other person sees them appear live, on any screen size.
 */
export function DrawTogether({ isActive, userId, call, callRef, participants, onExit }: DrawTogetherProps) {
  const store = storeFor(call);
  const storeRef = useRef(store);
  const senderId = isSenderId(userId) ? userId : store.fallbackId;
  const senderRef = useRef(senderId);

  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const [color, setColor] = useState<DrawColor>('blue-3');
  const [size, setSize] = useState<BrushSize>(2);
  const [tool, setTool] = useState<PickTool>('crayon');
  const [stamp, setStamp] = useState<StampShape>('star');
  const [panel, setPanel] = useState<'colours' | 'stamps' | 'pages' | null>(null);
  const [pageBand, setPageBand] = useState<PageBand>('little');
  /** A page waiting for "Yes, start it" because the board isn't empty. */
  const [pendingPage, setPendingPage] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [peerClosed, setPeerClosed] = useState<string | null>(null);

  const activeRef = useRef(isActive);
  const participantsRef = useRef(participants);

  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef({ w: 0, h: 0, dpr: 1 });
  const [board, setBoard] = useState({ w: 0, h: 0 });
  const liveRef = useRef<LiveStroke | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const bakedRef = useRef<BakedLayer>({ canvas: null, keys: [], w: 0, h: 0, dpr: 1 });
  const gotSnapshotRef = useRef(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noButtonRef = useRef<HTMLButtonElement>(null);
  const noPageRef = useRef<HTMLButtonElement>(null);

  const send = useCallback(
    (msg: DrawMessage) => {
      const c = call ?? callRef?.current ?? null;
      if (!c) return;
      try {
        c.sendAppMessage(msg, '*');
      } catch {
        // Call is leaving; the drawing stays local.
      }
    },
    [call, callRef],
  );
  const sendRef = useRef(send);

  // Latest values for event handlers and timers.
  useLayoutEffect(() => {
    storeRef.current = store;
    senderRef.current = senderId;
    activeRef.current = isActive;
    participantsRef.current = participants;
    sendRef.current = send;
  });

  // ── Rendering ─────────────────────────────────────────────────────────
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const { w, h, dpr } = boardRef.current;
    if (!canvas || w === 0 || h === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const live = liveRef.current;
    const liveKey = live ? strokeKey(senderRef.current, live.strokeId) : null;
    const strokes = Array.from(storeRef.current.state.strokes.values());
    const page = pageById(storeRef.current.state.page?.id);

    // Bring the baked layer up to date: rebuild if a baked stroke went away
    // (undo, clear) or the board changed size, then add newly finished strokes.
    const baked = bakedRef.current;
    if (!baked.canvas) baked.canvas = document.createElement('canvas');
    let valid = baked.w === w && baked.h === h && baked.dpr === dpr && baked.keys.length <= strokes.length;
    for (let i = 0; valid && i < baked.keys.length; i += 1) {
      if (strokes[i].key !== baked.keys[i]) valid = false;
    }
    const bctx = baked.canvas.getContext('2d');
    if (!bctx) return;
    if (!valid) {
      baked.canvas.width = Math.round(w * dpr);
      baked.canvas.height = Math.round(h * dpr);
      baked.keys = [];
      baked.w = w;
      baked.h = h;
      baked.dpr = dpr;
    }
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let i = baked.keys.length;
    while (i < strokes.length && strokes[i].done && strokes[i].key !== liveKey) {
      paint(bctx, strokes[i], w, h, page);
      baked.keys.push(strokes[i].key);
      i += 1;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(baked.canvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Strokes still arriving (and anything after them) are drawn fresh.
    let livePainted = false;
    for (; i < strokes.length; i += 1) {
      const stroke = strokes[i];
      if (stroke.key === liveKey && live) {
        paint(ctx, { ...stroke, points: stroke.points.concat(live.pending) }, w, h, page);
        livePainted = true;
      } else {
        paint(ctx, stroke, w, h, page);
      }
    }
    if (live && !livePainted && live.pending.length > 0) {
      paint(ctx, { points: live.pending, color: live.color, size: live.size, tool: live.tool, seed: live.seed, stamp: live.stamp }, w, h);
    }
  }, []);

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      redraw();
    });
  }, [redraw]);

  useEffect(
    () => () => {
      // Clear the marker too: a cancelled frame left here blocks every later
      // redraw (React re-runs effects in development, so this bit for real).
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    },
    [],
  );

  // Fit a 4:3 board in the available space, at the device's pixel density.
  useLayoutEffect(() => {
    if (!isActive) return;
    const area = areaRef.current;
    if (!area) return;
    const fit = () => {
      const rect = area.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const w = Math.floor(Math.min(rect.width, rect.height * BOARD_ASPECT));
      const h = Math.floor(w / BOARD_ASPECT);
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      boardRef.current = { w, h, dpr };
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      setBoard((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      redraw();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(area);
    window.addEventListener('orientationchange', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', fit);
    };
  }, [isActive, redraw]);

  // A different call means a different drawing.
  useEffect(() => {
    scheduleRedraw();
  }, [store, scheduleRedraw]);

  const apply = useCallback(
    (msg: DrawMessage) => {
      const s = storeRef.current;
      const next = applyDrawMessage(s.state, msg);
      if (next === s.state) return false;
      const emptinessChanged = (s.state.strokes.size === 0) !== (next.strokes.size === 0);
      s.state = next;
      scheduleRedraw();
      if (emptinessChanged) bump(); // Clear button availability
      return true;
    },
    [scheduleRedraw, bump],
  );

  // ── Receiving ─────────────────────────────────────────────────────────
  // Subscribes whenever the call object changes (not once on a null ref), and
  // stays subscribed while the pad is closed so reopening shows everything.
  useEffect(() => {
    if (!call) return;
    const snapshotTimers: ReturnType<typeof setTimeout>[] = [];

    const sendSnapshot = () => {
      snapshotTimers.forEach(clearTimeout);
      snapshotTimers.length = 0;
      const msgs = snapshotMessages(storeRef.current.state, senderRef.current);
      for (let i = 0; i < msgs.length; i += SNAPSHOT_BATCH) {
        const batch = msgs.slice(i, i + SNAPSHOT_BATCH);
        snapshotTimers.push(
          setTimeout(() => batch.forEach((m) => sendRef.current(m)), (i / SNAPSHOT_BATCH) * SNAPSHOT_GAP_MS),
        );
      }
    };

    const handleAppMessage = (event: { data?: unknown } | undefined) => {
      const msg = readDrawMessage(event?.data);
      if (!msg || msg.data.senderId === senderRef.current) return;
      switch (msg.data.kind) {
        case 'stroke':
          apply(msg);
          break;
        case 'undo':
        case 'clear':
        case 'page':
          if (apply(msg)) bump();
          break;
        case 'sync_request':
          sendSnapshot();
          break;
        case 'snapshot_end':
          gotSnapshotRef.current = true;
          break;
        case 'open':
          setPeerClosed(null);
          break;
        case 'close':
          if (activeRef.current) {
            const remote = Array.from(participantsRef.current.values()).find((p) => !p.isLocal);
            setPeerClosed(remote?.odName?.trim() || 'Your friend');
          }
          break;
        default:
          break;
      }
    };

    call.on('app-message', handleAppMessage as Parameters<typeof call.on>[1]);
    return () => {
      call.off('app-message', handleAppMessage as Parameters<typeof call.on>[1]);
      snapshotTimers.forEach(clearTimeout);
    };
  }, [call, apply, bump]);

  // ── Opening: announce, then ask for what's already drawn ─────────────
  useEffect(() => {
    if (!isActive) return;
    gotSnapshotRef.current = false;
    send(drawMessage('open', senderId));
    const request = () => send(drawMessage('sync_request', senderId));
    const first = setTimeout(request, 400);
    let tries = 0;
    const id = setInterval(() => {
      tries += 1;
      if (gotSnapshotRef.current || tries > 4) {
        clearInterval(id);
        return;
      }
      request();
    }, 1200);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [isActive, send, senderId]);

  useEffect(() => {
    if (isActive) titleRef.current?.focus();
  }, [isActive]);

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel]);

  useEffect(() => {
    if (pendingPage === null) return;
    noPageRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingPage(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pendingPage]);

  useEffect(() => {
    if (!confirmClear) return;
    noButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmClear(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirmClear]);

  // ── Drawing ───────────────────────────────────────────────────────────
  const flush = useCallback(
    (done: boolean) => {
      const live = liveRef.current;
      if (!live) return;
      if (live.pending.length === 0 && !done) return;
      const s = storeRef.current;
      // The other person cleared (or the stroke was dropped): carry on as a new stroke.
      if (s.state.removed.has(strokeKey(senderRef.current, live.strokeId))) {
        live.strokeId = newId();
        live.seq = 0;
        live.sent = 0;
      }
      const parts = live.pending.length === 0 ? [[]] : chunkStroke(live.pending, MAX_POINTS_PER_CHUNK);
      live.pending = [];
      parts.forEach((points, i) => {
        const last = i === parts.length - 1;
        if (points.length === 0 && live.seq === 0) return; // nothing was ever drawn
        const msg = strokeMessage(senderRef.current, {
          strokeId: live.strokeId,
          seq: live.seq,
          color: live.color,
          size: live.size,
          tool: live.tool,
          seed: live.seed,
          ...(live.stamp ? { stamp: live.stamp } : {}),
          points,
          done: done && last,
        });
        live.seq += 1;
        live.sent += points.length / 2;
        apply(msg);
        sendRef.current(msg);
      });
    },
    [apply],
  );

  const stopFlushing = () => {
    if (flushTimerRef.current !== null) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  };

  const endStroke = useCallback(() => {
    const live = liveRef.current;
    if (!live) return;
    stopFlushing();
    flush(true);
    const s = storeRef.current;
    if (s.state.strokes.has(strokeKey(senderRef.current, live.strokeId))) s.mine.push(live.strokeId);
    liveRef.current = null;
    scheduleRedraw();
    bump();
  }, [flush, scheduleRedraw, bump]);

  const pointFrom = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return quantizePoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
  };

  const addPoint = (x: number, y: number) => {
    const live = liveRef.current;
    if (!live) return;
    if (x === live.lastX && y === live.lastY) return;
    // A very long stroke is finished and continued as a new one.
    if (live.sent + live.pending.length / 2 >= MAX_POINTS_PER_STROKE - 1 || live.seq >= MAX_CHUNKS_PER_STROKE - 2) {
      const { color: c, size: sz, tool: t, seed: sd, stamp: st, pointerId, lastX, lastY } = live;
      endStroke();
      liveRef.current = {
        strokeId: newId(), seq: 0, color: c, size: sz, tool: t, seed: sd, stamp: st,
        pending: [lastX, lastY], sent: 0, lastX, lastY, pointerId,
      };
      flushTimerRef.current = setInterval(() => flush(false), FLUSH_MS);
    }
    const cur = liveRef.current;
    if (!cur) return;
    cur.pending.push(x, y);
    cur.lastX = x;
    cur.lastY = y;
  };

  const selectedTool = tool;
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (liveRef.current || confirmClear) return;
    setPanel(null);
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = pointFrom(e);
    if (!p) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Not capturable (synthetic event); drawing still works.
    }
    // Fill only works on a page (see activeTool).
    const tool = selectedTool === 'fill' && !pageById(storeRef.current.state.page?.id) ? 'crayon' : selectedTool;
    if (tool === 'fill') {
      // One tap, sent whole: both devices fill the same shape of the page.
      const id = newId();
      const msg = strokeMessage(senderRef.current, {
        strokeId: id, seq: 0, color, size, tool: 'fill', seed: 0, points: [p[0], p[1]], done: true,
      });
      if (apply(msg)) storeRef.current.mine.push(id);
      sendRef.current(msg);
      bump();
      return;
    }
    liveRef.current = {
      strokeId: newId(),
      seq: 0,
      color,
      size,
      tool,
      seed: newSeed(),
      ...(tool === 'stamp' ? { stamp } : {}),
      pending: [p[0], p[1]],
      sent: 0,
      lastX: p[0],
      lastY: p[1],
      pointerId: e.pointerId,
    };
    stopFlushing();
    flushTimerRef.current = setInterval(() => flush(false), FLUSH_MS);
    scheduleRedraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const live = liveRef.current;
    if (!live || e.pointerId !== live.pointerId) return;
    e.preventDefault();
    const native = e.nativeEvent;
    const events =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    for (const ev of events.length > 0 ? events : [native]) {
      const p = pointFrom(ev);
      if (p) addPoint(p[0], p[1]);
    }
    scheduleRedraw();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const live = liveRef.current;
    if (!live || e.pointerId !== live.pointerId) return;
    const p = pointFrom(e);
    if (p) addPoint(p[0], p[1]);
    endStroke();
  };

  // Never leave a half-sent stroke behind.
  useEffect(() => {
    if (!isActive && liveRef.current) endStroke();
  }, [isActive, endStroke]);
  useEffect(
    () => () => {
      if (flushTimerRef.current !== null) clearInterval(flushTimerRef.current);
    },
    [],
  );

  // ── Actions ───────────────────────────────────────────────────────────
  const handleUndo = () => {
    const s = storeRef.current;
    const id = myLastStroke(s, senderId);
    if (!id) return;
    s.mine = s.mine.filter((m) => m !== id);
    const msg = undoMessage(senderId, id);
    apply(msg);
    send(msg);
    bump();
  };

  const handleClear = () => {
    const s = storeRef.current;
    const msg = drawMessage('clear', senderId);
    apply(msg);
    send(msg);
    s.mine = [];
    setConfirmClear(false);
    bump();
  };

  /** Start a colouring page (or a blank board) for both people. */
  const startPage = (id: string) => {
    const s = storeRef.current;
    if (liveRef.current) endStroke();
    // Later than whatever is showing, even if this device's clock is behind.
    const at = Math.max(Date.now(), (s.state.page?.at ?? 0) + 1);
    const msg = pageMessage(senderId, id, at);
    apply(msg);
    send(msg);
    s.mine = [];
    setTool(id ? 'fill' : tool === 'fill' ? 'crayon' : tool);
    setPendingPage(null);
    setPanel(null);
    bump();
  };
  const choosePage = (id: string) => {
    if (storeRef.current.state.strokes.size > 0) setPendingPage(id);
    else startPage(id);
  };

  const handleClose = () => {
    if (liveRef.current) endStroke();
    send(drawMessage('close', senderId));
    setConfirmClear(false);
    setPeerClosed(null);
    onExit();
  };

  if (!isActive) return null;

  const canUndo = myLastStroke(store, senderId) !== null;
  const isEmpty = store.state.strokes.size === 0;
  const page = pageById(store.state.page?.id);
  // Fill only works on a page; if the page went away, fall back to a crayon.
  const activeTool: PickTool = tool === 'fill' && !page ? 'crayon' : tool;
  // On a page, Fill joins the main row and Stamps moves under More, so the
  // toolbar still fits a phone in two rows.
  const mainTools = page ? [FILL_TOOL, ...MAIN_TOOLS.filter((t) => t.id !== 'stamp')] : MAIN_TOOLS;
  const moreTools = page ? [...MORE_TOOLS, ...MAIN_TOOLS.filter((t) => t.id === 'stamp')] : MORE_TOOLS;
  const pendingTitle = pendingPage === null ? null : pendingPage === '' ? 'a blank page' : pageById(pendingPage)?.title ?? null;

  const toolButton =
    'min-h-12 min-w-12 rounded-xl flex items-center justify-center gap-2 px-3 text-sm font-semibold transition-colors ' +
    'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ' +
    'disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div
      className="fixed inset-0 z-40 bg-cg-ink flex flex-col surface-dark"
      role="dialog"
      aria-modal="true"
      aria-labelledby="draw-together-title"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-cg-ink border-b border-cg-sage/10">
        <h2
          id="draw-together-title"
          ref={titleRef}
          tabIndex={-1}
          className="text-cg-sage text-base font-semibold px-3 py-1 bg-cg-sage/10 rounded-lg border border-cg-sage/20 outline-none focus-visible:ring-2 focus-visible:ring-white"
          style={{ fontFamily: 'var(--font-kid-heading)' }}
        >
          Draw together
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Colouring pages"
            aria-expanded={panel === 'pages'}
            aria-controls="draw-pages-panel"
            onClick={() => {
              if (panel !== 'pages' && page) setPageBand(page.band);
              setPanel(panel === 'pages' ? null : 'pages');
            }}
            className={`${toolButton} ${panel === 'pages' ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'}`}
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            <BookImage className="h-5 w-5" aria-hidden="true" />
            <span>Pages</span>
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-12 flex items-center gap-2 px-4 bg-destructive hover:bg-destructive/90 text-white rounded-xl transition-colors text-sm font-semibold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
            style={{ fontFamily: 'var(--font-kid-body)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {peerClosed && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-white text-sm font-medium"
          style={{ fontFamily: 'var(--font-kid-body)', background: 'var(--portal-accent, #A04A0A)' }}
        >
          <span>{peerClosed} closed the drawing</span>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-12 px-4 rounded-xl bg-white text-cg-ink font-semibold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Close too
          </button>
          <button
            type="button"
            onClick={() => setPeerClosed(null)}
            className="min-h-12 px-4 rounded-xl border border-white/60 text-white font-semibold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Keep drawing
          </button>
        </div>
      )}

      {/* Board */}
      <div className="flex-1 relative overflow-hidden min-h-0">
        <div className="h-full p-2 max-md:portrait:pt-36 max-md:landscape:pr-28 md:p-4 md:pr-48">
          <div ref={areaRef} className="h-full w-full flex items-center justify-center">
            <div className="relative overflow-hidden rounded-2xl shadow-lg" style={{ width: board.w, height: board.h }}>
              <canvas
                ref={canvasRef}
                role="img"
                aria-label={`${page ? `Colouring page: ${page.title}` : 'Drawing board'}${isEmpty ? ', not coloured yet' : ''}`}
                className={`block bg-white select-none ${activeTool === 'fill' ? 'cursor-pointer' : 'cursor-crosshair'}`}
                style={{ width: board.w, height: board.h, touchAction: 'none' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onLostPointerCapture={handlePointerUp}
                onContextMenu={(e) => e.preventDefault()}
              />
              {page && <PageLines page={page} className="pointer-events-none absolute inset-0 h-full w-full" />}
            </div>
          </div>
        </div>
        <CallBubbles participants={participants} />

      {/* Colour and stamp panels float over the bottom of the board, so it doesn't jump */}
      {panel === 'colours' && (
        <div
          id="draw-colour-panel"
          className="absolute inset-x-0 bottom-0 z-10 px-2 pt-2 pb-2 bg-cg-ink/95 border-t border-cg-sage/20 surface-dark max-h-[70%] overflow-y-auto"
        >
          <div className="mx-auto max-w-md space-y-1">
            {SWATCH_ROWS.map((row) => (
              <div key={row.label} role="group" aria-label={row.label} className="grid grid-cols-8 gap-1">
                {row.swatches.map((sw) => {
                  const selected = color === sw.id;
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      aria-label={sw.name}
                      aria-pressed={selected}
                      title={sw.name}
                      onClick={() => {
                        setColor(sw.id);
                        if (tool === 'eraser' || tool === 'rainbow') setTool('crayon');
                        setPanel(null);
                      }}
                      className={`aspect-square w-full min-h-10 rounded-full border-4 focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${
                        selected ? 'border-white' : 'border-white/10'
                      }`}
                      style={{ background: sw.hex }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      {panel === 'stamps' && (
        <div id="draw-stamp-panel" className="absolute inset-x-0 bottom-0 z-10 px-2 pt-2 pb-2 bg-cg-ink/95 border-t border-cg-sage/20 surface-dark">
          <div role="group" aria-label="Stamps" className="mx-auto max-w-md grid grid-cols-8 gap-1">
            {STAMP_SHAPES.map((shape) => (
              <button
                key={shape}
                type="button"
                aria-label={STAMP_NAMES[shape]}
                aria-pressed={stamp === shape}
                title={STAMP_NAMES[shape]}
                onClick={() => {
                  setStamp(shape);
                  setPanel(null);
                }}
                className={`aspect-square w-full min-h-10 rounded-xl flex items-center justify-center focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  stamp === shape ? 'bg-white' : 'bg-white/10 hover:bg-white/20'
                }`}
              >
                <svg viewBox="-50 -50 100 100" className="h-7 w-7" aria-hidden="true">
                  <path d={stampPathData(shape)} fill={PALETTE[color]} stroke={stamp === shape ? 'none' : '#fff'} strokeWidth={stamp === shape ? 0 : 3} />
                </svg>
              </button>
            ))}
          </div>
        </div>
      )}

      {panel === 'pages' && (
        <div
          id="draw-pages-panel"
          className="absolute inset-x-0 bottom-0 z-10 px-2 pt-2 pb-2 bg-cg-ink/95 border-t border-cg-sage/20 surface-dark max-h-[80%] overflow-y-auto"
        >
          <div className="mx-auto max-w-2xl space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Pages for">
              {PAGE_BANDS.map(({ band, label }) => (
                <button
                  key={band}
                  type="button"
                  aria-pressed={pageBand === band}
                  onClick={() => setPageBand(band)}
                  className={`${toolButton} ${pageBand === band ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Pages to colour">
              <li>
                <button
                  type="button"
                  onClick={() => choosePage('')}
                  aria-current={!page ? 'true' : undefined}
                  className={`w-full rounded-xl p-1 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${!page ? 'bg-white/30' : 'bg-white/10 hover:bg-white/20'}`}
                >
                  <span className="block aspect-[4/3] rounded-lg bg-white" aria-hidden="true" />
                  <span className="block py-1">Blank page</span>
                </button>
              </li>
              {COLOURING_PAGES.filter((pg) => pg.band === pageBand).map((pg) => (
                <li key={pg.id}>
                  <button
                    type="button"
                    onClick={() => choosePage(pg.id)}
                    aria-current={page?.id === pg.id ? 'true' : undefined}
                    className={`w-full rounded-xl p-1 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${page?.id === pg.id ? 'bg-white/30' : 'bg-white/10 hover:bg-white/20'}`}
                  >
                    <PageLines page={pg} className="block aspect-[4/3] w-full rounded-lg bg-white" />
                    <span className="block py-1">{pg.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

        {pendingTitle !== null && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="draw-page-title"
              className="bg-white text-cg-ink rounded-2xl p-6 max-w-sm w-full text-center shadow-xl"
            >
              <p id="draw-page-title" className="text-lg font-bold mb-5" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Start {pendingTitle}? This clears the drawing for both of you.
              </p>
              <div className="flex gap-3 justify-center">
                <button
                  type="button"
                  onClick={() => startPage(pendingPage ?? '')}
                  className="min-h-14 flex-1 rounded-xl bg-cg-sage-deep text-white text-lg font-bold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-ink"
                >
                  Yes
                </button>
                <button
                  ref={noPageRef}
                  type="button"
                  onClick={() => setPendingPage(null)}
                  className="min-h-14 flex-1 rounded-xl bg-cg-ink text-white text-lg font-bold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-ink"
                >
                  No
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmClear && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="draw-clear-title"
              className="bg-white text-cg-ink rounded-2xl p-6 max-w-sm w-full text-center shadow-xl"
            >
              <p id="draw-clear-title" className="text-lg font-bold mb-5" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Clear the whole drawing for both of you?
              </p>
              <div className="flex gap-3 justify-center">
                <button
                  type="button"
                  onClick={handleClear}
                  className="min-h-14 flex-1 rounded-xl bg-destructive text-white text-lg font-bold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-ink"
                >
                  Yes
                </button>
                <button
                  ref={noButtonRef}
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-14 flex-1 rounded-xl bg-cg-ink text-white text-lg font-bold focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-ink"
                >
                  No
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Toolbar */}
      <div
        className="px-2 py-2 md:px-4 md:py-3 bg-cg-ink safe-area-bottom border-t border-cg-sage/10 surface-dark"
        role="toolbar"
        aria-label="Drawing tools"
      >
        <div className="flex flex-col gap-2 items-center">
          <div
            className="flex max-w-full flex-wrap items-center justify-center gap-1 md:gap-1.5"
            role="group"
            aria-label="Brushes"
          >
            {(moreOpen ? [...mainTools, ...moreTools] : mainTools).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={activeTool === id}
                onClick={() => {
                  setTool(id);
                  // Stamps opens its picker; tapping Stamps again closes it.
                  setPanel(id === 'stamp' ? (tool === 'stamp' && panel === 'stamps' ? null : 'stamps') : null);
                }}
                className={`${toolButton} flex-col gap-0.5 py-1 px-1 w-[3.4rem] md:w-auto md:min-w-16 md:px-3 ${
                  activeTool === id ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-xs">{label}</span>
              </button>
            ))}
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((o) => !o)}
              className={`${toolButton} flex-col gap-0.5 py-1 px-1 w-[3.4rem] md:w-auto md:min-w-16 md:px-3 bg-white/10 text-white hover:bg-white/20`}
            >
              <ChevronDown className={`h-5 w-5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              <span className="text-xs">{moreOpen ? 'Less' : 'More'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              aria-expanded={panel === 'colours'}
              aria-controls="draw-colour-panel"
              onClick={() => setPanel(panel === 'colours' ? null : 'colours')}
              className={`${toolButton} bg-white/10 text-white hover:bg-white/20`}
            >
              <span
                aria-hidden="true"
                className="h-7 w-7 rounded-full border-2 border-white"
                style={{
                  background:
                    tool === 'rainbow'
                      ? 'conic-gradient(#E5383B, #FFC800, #2DA44E, #1F7AE0, #8E44DE, #E5383B)'
                      : PALETTE[color],
                }}
              />
              <span className="max-sm:sr-only">Colour</span>
              <span className="sr-only">: {tool === 'rainbow' ? 'Rainbow' : COLOR_NAMES[color] ?? 'Blue'}</span>
            </button>

            <div className="flex items-center gap-1.5" role="group" aria-label="Brush size">
              {BRUSH_SIZES.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  aria-label={`${SIZE_NAMES[sz]} brush`}
                  aria-pressed={size === sz}
                  title={SIZE_NAMES[sz]}
                  onClick={() => setSize(sz)}
                  className={`${toolButton} ${size === sz ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'}`}
                >
                  <span
                    aria-hidden="true"
                    className="rounded-full"
                    style={{
                      width: SIZE_DOT[sz],
                      height: SIZE_DOT[sz],
                      background: size === sz ? 'currentColor' : '#fff',
                    }}
                  />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="Undo my last line"
              className={`${toolButton} bg-white/10 text-white hover:bg-white/20`}
            >
              <Undo2 className="h-5 w-5" aria-hidden="true" />
              <span className="max-sm:sr-only">Undo</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={isEmpty}
              aria-label="Clear the drawing"
              className={`${toolButton} bg-white/10 text-white hover:bg-white/20`}
            >
              <Trash2 className="h-5 w-5" aria-hidden="true" />
              <span className="max-sm:sr-only">Clear</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
