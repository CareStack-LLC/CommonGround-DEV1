'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { Eraser, Trash2, Undo2, X } from 'lucide-react';
import { CallBubbles, type BubbleParticipant } from './call-bubbles';
import {
  BOARD_ASPECT,
  BRUSH_SIZES,
  COORD_MAX,
  DRAW_COLORS,
  MAX_CHUNKS_PER_STROKE,
  MAX_POINTS_PER_CHUNK,
  MAX_POINTS_PER_STROKE,
  PALETTE,
  applyDrawMessage,
  chunkStroke,
  drawMessage,
  emptyDrawState,
  isSenderId,
  quantizePoint,
  readDrawMessage,
  snapshotMessages,
  strokeKey,
  strokeMessage,
  strokeWidth,
  undoMessage,
  type BrushSize,
  type DrawColor,
  type DrawMessage,
  type DrawState,
  type DrawTool,
} from './draw-protocol';

/** How often a stroke being drawn is sent to the other person. */
const FLUSH_MS = 60;
/** Snapshot replay is paced so a big drawing doesn't flood the call. */
const SNAPSHOT_BATCH = 15;
const SNAPSHOT_GAP_MS = 80;

const COLOR_NAMES: Record<DrawColor, string> = {
  black: 'Black',
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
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

/** Draw one stroke (flat normalized points) on a board of w×h CSS pixels. */
function paintStroke(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  color: DrawColor,
  size: BrushSize,
  tool: DrawTool,
  w: number,
  h: number,
) {
  if (points.length < 2) return;
  const sx = w / COORD_MAX;
  const sy = h / COORD_MAX;
  const width = Math.max(1, strokeWidth(size, tool) * sx);
  ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = PALETTE[color];
  ctx.fillStyle = PALETTE[color];
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const n = points.length / 2;
  const x = (i: number) => points[i * 2] * sx;
  const y = (i: number) => points[i * 2 + 1] * sy;
  if (n === 1) {
    ctx.beginPath();
    ctx.arc(x(0), y(0), width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x(0), y(0));
  for (let i = 1; i < n - 1; i += 1) {
    const mx = (x(i) + x(i + 1)) / 2;
    const my = (y(i) + y(i + 1)) / 2;
    ctx.quadraticCurveTo(x(i), y(i), mx, my);
  }
  ctx.lineTo(x(n - 1), y(n - 1));
  ctx.stroke();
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

  const [color, setColor] = useState<DrawColor>('blue');
  const [size, setSize] = useState<BrushSize>(2);
  const [tool, setTool] = useState<DrawTool>('pen');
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
  const gotSnapshotRef = useRef(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noButtonRef = useRef<HTMLButtonElement>(null);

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
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    const live = liveRef.current;
    const liveKey = live ? strokeKey(senderRef.current, live.strokeId) : null;
    let livePainted = false;
    for (const stroke of storeRef.current.state.strokes.values()) {
      if (stroke.key === liveKey && live) {
        paintStroke(ctx, stroke.points.concat(live.pending), stroke.color, stroke.size, stroke.tool, w, h);
        livePainted = true;
      } else {
        paintStroke(ctx, stroke.points, stroke.color, stroke.size, stroke.tool, w, h);
      }
    }
    if (live && !livePainted && live.pending.length > 0) {
      paintStroke(ctx, live.pending, live.color, live.size, live.tool, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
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
      const { color: c, size: sz, tool: t, pointerId, lastX, lastY } = live;
      endStroke();
      liveRef.current = {
        strokeId: newId(), seq: 0, color: c, size: sz, tool: t, pending: [lastX, lastY], sent: 0, lastX, lastY, pointerId,
      };
      flushTimerRef.current = setInterval(() => flush(false), FLUSH_MS);
    }
    const cur = liveRef.current;
    if (!cur) return;
    cur.pending.push(x, y);
    cur.lastX = x;
    cur.lastY = y;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (liveRef.current || confirmClear) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = pointFrom(e);
    if (!p) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Not capturable (synthetic event); drawing still works.
    }
    liveRef.current = {
      strokeId: newId(),
      seq: 0,
      color,
      size,
      tool,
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
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={isEmpty ? 'Drawing board, empty' : 'Drawing board'}
              className="bg-white rounded-2xl shadow-lg cursor-crosshair select-none"
              style={{ width: board.w, height: board.h, touchAction: 'none' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onLostPointerCapture={handlePointerUp}
              onContextMenu={(e) => e.preventDefault()}
            />
          </div>
        </div>
        <CallBubbles participants={participants} />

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
        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Colours">
            {DRAW_COLORS.map((c) => {
              const selected = tool === 'pen' && color === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={COLOR_NAMES[c]}
                  aria-pressed={selected}
                  title={COLOR_NAMES[c]}
                  onClick={() => {
                    setColor(c);
                    setTool('pen');
                  }}
                  className={`h-12 w-12 rounded-full border-4 transition-transform focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    selected ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ background: PALETTE[c] }}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-1.5" role="group" aria-label="Brush size">
            {BRUSH_SIZES.map((s) => (
              <button
                key={s}
                type="button"
                aria-label={`${SIZE_NAMES[s]} brush`}
                aria-pressed={size === s}
                title={SIZE_NAMES[s]}
                onClick={() => setSize(s)}
                className={`${toolButton} ${size === s ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'}`}
              >
                <span
                  aria-hidden="true"
                  className="rounded-full"
                  style={{
                    width: SIZE_DOT[s],
                    height: SIZE_DOT[s],
                    background: size === s ? 'currentColor' : '#fff',
                  }}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={tool === 'eraser'}
              onClick={() => setTool(tool === 'eraser' ? 'pen' : 'eraser')}
              className={`${toolButton} ${tool === 'eraser' ? 'bg-white text-cg-ink' : 'bg-white/10 text-white hover:bg-white/20'}`}
            >
              <Eraser className="h-5 w-5" aria-hidden="true" />
              <span>Eraser</span>
            </button>
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="Undo my last line"
              className={`${toolButton} bg-white/10 text-white hover:bg-white/20`}
            >
              <Undo2 className="h-5 w-5" aria-hidden="true" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={isEmpty}
              aria-label="Clear the drawing"
              className={`${toolButton} bg-white/10 text-white hover:bg-white/20`}
            >
              <Trash2 className="h-5 w-5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
