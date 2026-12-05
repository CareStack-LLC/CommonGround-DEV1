/**
 * How each Draw Together brush looks. Pure canvas drawing with no app or DOM
 * imports, so it can be unit tested in Node (see __tests__/draw-brushes.test.ts).
 *
 * Every random detail (crayon grain, spray dots, glitter sparkles, stamp
 * tilt) comes from the stroke's seed and is placed in the board's 0..COORD_MAX
 * space, so both devices draw the same picture at any screen size.
 */
import {
  COORD_MAX,
  PALETTE,
  strokeWidth,
  type BrushSize,
  type DrawColor,
  type DrawTool,
  type StampShape,
} from './draw-protocol';

/** The parts of CanvasRenderingContext2D the brushes use. */
export interface Ctx2D {
  globalAlpha: number;
  globalCompositeOperation: string;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  fill(): void;
  stroke(): void;
  translate(x: number, y: number): void;
  rotate(a: number): void;
  scale(x: number, y: number): void;
}

export interface BrushStroke {
  points: readonly number[];
  color: DrawColor;
  size: BrushSize;
  tool: DrawTool;
  seed?: number;
  stamp?: StampShape;
}

/** Upper bound on texture marks per stroke, so a huge scribble stays fast. */
const MAX_MARKS = 12000;
/** Stamps placed per stroke at most. */
const MAX_STAMPS = 200;

/** Small fast seeded PRNG (mulberry32): same seed, same sequence everywhere. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A new stroke seed. */
export function newSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mix a colour toward white by `amount` (0..1). */
function lighten(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const m = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

interface Pt {
  x: number;
  y: number;
}

function toPts(points: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) out.push({ x: points[i], y: points[i + 1] });
  return out;
}

/**
 * Visit positions every `step` normalized units along the line, starting at
 * the first point. Calls back with the position and the direction there.
 */
function walk(pts: Pt[], step: number, limit: number, visit: (x: number, y: number, angle: number) => void) {
  if (pts.length === 0) return;
  let count = 0;
  visit(pts[0].x, pts[0].y, 0);
  count += 1;
  let carry = 0;
  for (let i = 1; i < pts.length && count < limit; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    const angle = Math.atan2(dy, dx);
    let d = step - carry;
    while (d <= len && count < limit) {
      visit(a.x + (dx * d) / len, a.y + (dy * d) / len, angle);
      count += 1;
      d += step;
    }
    carry = len - (d - step);
  }
}

/** A smooth path through the points (pixel space). */
function tracePath(ctx: Ctx2D, pts: Pt[], sx: number, sy: number) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x * sx, pts[0].y * sy);
  const n = pts.length;
  for (let i = 1; i < n - 1; i += 1) {
    const mx = ((pts[i].x + pts[i + 1].x) / 2) * sx;
    const my = ((pts[i].y + pts[i + 1].y) / 2) * sy;
    ctx.quadraticCurveTo(pts[i].x * sx, pts[i].y * sy, mx, my);
  }
  ctx.lineTo(pts[n - 1].x * sx, pts[n - 1].y * sy);
}

function dot(ctx: Ctx2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
  ctx.fill();
}

/** A plain round line (marker, eraser, and the old pen). */
function smoothLine(ctx: Ctx2D, pts: Pt[], width: number, sx: number, sy: number) {
  if (pts.length === 1) {
    dot(ctx, pts[0].x * sx, pts[0].y * sy, width / 2);
    return;
  }
  ctx.lineWidth = width;
  tracePath(ctx, pts, sx, sy);
  ctx.stroke();
}

// ── Stamps ────────────────────────────────────────────────────────────────
// Each shape is drawn in a box from -50 to 50 with lines and curves only, so
// the same code makes the canvas stamp and the SVG picture on its button.

type PathOps = Pick<Ctx2D, 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'>;

const K = 0.5523; // circle-from-beziers constant

function circlePath(p: PathOps, cx: number, cy: number, r: number) {
  const k = r * K;
  p.moveTo(cx + r, cy);
  p.bezierCurveTo(cx + r, cy + k, cx + k, cy + r, cx, cy + r);
  p.bezierCurveTo(cx - k, cy + r, cx - r, cy + k, cx - r, cy);
  p.bezierCurveTo(cx - r, cy - k, cx - k, cy - r, cx, cy - r);
  p.bezierCurveTo(cx + k, cy - r, cx + r, cy - k, cx + r, cy);
  p.closePath();
}

function polygonPath(p: PathOps, pts: [number, number][]) {
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) p.lineTo(pts[i][0], pts[i][1]);
  p.closePath();
}

function starPoints(cx: number, cy: number, outer: number, inner: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

const STAMP_DRAW: Record<StampShape, (p: PathOps) => void> = {
  star: (p) => polygonPath(p, starPoints(0, 4, 50, 21, 5)),
  heart: (p) => {
    p.moveTo(0, 44);
    p.bezierCurveTo(-30, 20, -50, 4, -50, -16);
    p.bezierCurveTo(-50, -36, -32, -46, -20, -46);
    p.bezierCurveTo(-8, -46, 0, -36, 0, -26);
    p.bezierCurveTo(0, -36, 8, -46, 20, -46);
    p.bezierCurveTo(32, -46, 50, -36, 50, -16);
    p.bezierCurveTo(50, 4, 30, 20, 0, 44);
    p.closePath();
  },
  flower: (p) => {
    for (let i = 0; i < 5; i += 1) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      circlePath(p, Math.cos(a) * 26, Math.sin(a) * 26, 20);
    }
    circlePath(p, 0, 0, 16);
  },
  sun: (p) => {
    circlePath(p, 0, 0, 24);
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      const c = Math.cos(a);
      const s = Math.sin(a);
      polygonPath(p, [
        [c * 31 - s * 6, s * 31 + c * 6],
        [c * 50, s * 50],
        [c * 31 + s * 6, s * 31 - c * 6],
      ]);
    }
  },
  moon: (p) => {
    p.moveTo(10, -46);
    p.bezierCurveTo(-24, -44, -46, -18, -46, 4);
    p.bezierCurveTo(-46, 30, -22, 48, 6, 48);
    p.bezierCurveTo(26, 48, 40, 38, 46, 26);
    p.bezierCurveTo(10, 32, -14, 8, -12, -16);
    p.bezierCurveTo(-10, -32, 0, -42, 10, -46);
    p.closePath();
  },
  cloud: (p) => {
    circlePath(p, -24, 8, 20);
    circlePath(p, 0, -6, 28);
    circlePath(p, 26, 8, 20);
    polygonPath(p, [[-24, 8], [26, 8], [26, 28], [-24, 28]]); // same winding as the circles, so it fills solid
  },
  paw: (p) => {
    p.moveTo(0, 2);
    p.bezierCurveTo(20, 2, 30, 26, 22, 38);
    p.bezierCurveTo(14, 48, -14, 48, -22, 38);
    p.bezierCurveTo(-30, 26, -20, 2, 0, 2);
    p.closePath();
    circlePath(p, -34, -6, 11);
    circlePath(p, -14, -30, 12);
    circlePath(p, 14, -30, 12);
    circlePath(p, 34, -6, 11);
  },
  fish: (p) => {
    p.moveTo(-34, 0);
    p.bezierCurveTo(-20, -26, 16, -30, 30, 0);
    p.bezierCurveTo(16, 30, -20, 26, -34, 0);
    p.closePath();
    polygonPath(p, [[24, 0], [50, -22], [44, 0], [50, 22]]);
  },
};

/** SVG path data for a stamp, in a viewBox of "-50 -50 100 100". */
export function stampPathData(shape: StampShape): string {
  const parts: string[] = [];
  const f = (n: number) => String(Math.round(n * 10) / 10);
  STAMP_DRAW[shape]({
    moveTo: (x, y) => parts.push(`M${f(x)} ${f(y)}`),
    lineTo: (x, y) => parts.push(`L${f(x)} ${f(y)}`),
    bezierCurveTo: (a, b, c, d, x, y) => parts.push(`C${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(x)} ${f(y)}`),
    closePath: () => parts.push('Z'),
  });
  return parts.join('');
}

// ── Brushes ───────────────────────────────────────────────────────────────

/**
 * Draw one stroke on a board of w×h CSS pixels. Leaves the context's
 * drawing state as it found it.
 */
export function paintBrushStroke(ctx: Ctx2D, stroke: BrushStroke, w: number, h: number) {
  // Fills depend on the colouring page's lines; the board paints those
  // itself (colouring-fill.ts).
  if (stroke.tool === 'fill') return;
  const pts = toPts(stroke.points);
  if (pts.length === 0) return;
  const sx = w / COORD_MAX;
  const sy = h / COORD_MAX;
  const widthN = strokeWidth(stroke.size, stroke.tool);
  const width = Math.max(1, widthN * sx);
  const color = PALETTE[stroke.color] ?? '#1F2328';
  const rand = seededRandom(stroke.seed ?? 0);

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (stroke.tool) {
    case 'eraser':
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      ctx.strokeStyle = '#000';
      smoothLine(ctx, pts, width, sx, sy);
      break;

    case 'pen':
      smoothLine(ctx, pts, width, sx, sy);
      break;

    case 'marker':
      // Multiply: where marker crosses colour, it gets a touch darker.
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.88;
      smoothLine(ctx, pts, width, sx, sy);
      break;

    case 'pencil': {
      // Graphite grain: many small soft dabs, lighter where the hand moved fast.
      const step = Math.max(widthN * 0.3, 5);
      let prev = pts[0];
      walk(pts, step, MAX_MARKS, (x, y) => {
        const fast = Math.min(1, Math.hypot(x - prev.x, y - prev.y) / (step * 4));
        prev = { x, y };
        ctx.globalAlpha = (0.3 + rand() * 0.35) * (1 - fast * 0.4);
        const jx = (rand() - 0.5) * widthN * 0.5;
        const jy = (rand() - 0.5) * widthN * 0.5;
        dot(ctx, (x + jx) * sx, (y + jy) * sy, width * (0.35 + rand() * 0.25));
      });
      ctx.globalAlpha = 0.55;
      smoothLine(ctx, pts, width * 0.45, sx, sy);
      break;
    }

    case 'crayon': {
      // Waxy: a light pass, then broken flecks across the width.
      ctx.globalAlpha = 0.35;
      smoothLine(ctx, pts, width * 0.8, sx, sy);
      const step = Math.max(widthN * 0.22, 6);
      walk(pts, step, MAX_MARKS / 3, (x, y, angle) => {
        const nx = -Math.sin(angle);
        const ny = Math.cos(angle);
        for (let k = 0; k < 3; k += 1) {
          const off = (rand() - 0.5) * widthN;
          const along = (rand() - 0.5) * step;
          ctx.globalAlpha = 0.55 + rand() * 0.4;
          dot(
            ctx,
            (x + nx * off + Math.cos(angle) * along) * sx,
            (y + ny * off + Math.sin(angle) * along) * sy,
            width * (0.1 + rand() * 0.14),
          );
        }
      });
      break;
    }

    case 'paint': {
      // Soft halo, then a body that swells where the brush slowed down.
      ctx.globalAlpha = 0.18;
      smoothLine(ctx, pts, width * 1.25, sx, sy);
      ctx.globalAlpha = 0.92;
      if (pts.length === 1) {
        dot(ctx, pts[0].x * sx, pts[0].y * sy, width * 0.6);
        break;
      }
      let wf = 1;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const b = pts[i];
        const speed = Math.hypot(b.x - a.x, b.y - a.y);
        const target = Math.min(1.35, Math.max(0.55, 1.35 - speed / 300));
        wf += (target - wf) * 0.35;
        ctx.lineWidth = width * wf;
        ctx.beginPath();
        ctx.moveTo(a.x * sx, a.y * sy);
        ctx.lineTo(b.x * sx, b.y * sy);
        ctx.stroke();
      }
      break;
    }

    case 'watercolor': {
      // See-through washes, slightly offset, that build up at the edges.
      ctx.globalCompositeOperation = 'multiply';
      for (let pass = 0; pass < 3; pass += 1) {
        const ox = (rand() - 0.5) * widthN * 0.12;
        const oy = (rand() - 0.5) * widthN * 0.12;
        const shifted = pts.map((p) => ({ x: p.x + ox, y: p.y + oy }));
        ctx.globalAlpha = 0.16;
        smoothLine(ctx, shifted, width * (1 - pass * 0.14), sx, sy);
      }
      break;
    }

    case 'spray': {
      const r = widthN / 2;
      const step = Math.max(r * 0.45, 8);
      ctx.globalAlpha = 0.85;
      walk(pts, step, MAX_MARKS / 16, (x, y) => {
        for (let k = 0; k < 16; k += 1) {
          const a = rand() * Math.PI * 2;
          const d = r * Math.sqrt(rand());
          dot(ctx, (x + Math.cos(a) * d) * sx, (y + Math.sin(a) * d) * sy, Math.max(0.6, width * 0.025));
        }
      });
      break;
    }

    case 'glitter': {
      ctx.globalAlpha = 0.6;
      smoothLine(ctx, pts, width, sx, sy);
      const step = Math.max(widthN * 0.55, 8);
      const tints = ['#FFFFFF', lighten(color, 0.55), color];
      ctx.globalAlpha = 0.95;
      walk(pts, step, MAX_MARKS / 4, (x, y) => {
        const px = (x + (rand() - 0.5) * widthN) * sx;
        const py = (y + (rand() - 0.5) * widthN) * sy;
        const s = width * (0.18 + rand() * 0.3);
        ctx.fillStyle = tints[Math.floor(rand() * tints.length)];
        ctx.beginPath();
        ctx.moveTo(px, py - s);
        ctx.lineTo(px + s * 0.28, py - s * 0.28);
        ctx.lineTo(px + s, py);
        ctx.lineTo(px + s * 0.28, py + s * 0.28);
        ctx.lineTo(px, py + s);
        ctx.lineTo(px - s * 0.28, py + s * 0.28);
        ctx.lineTo(px - s, py);
        ctx.lineTo(px - s * 0.28, py - s * 0.28);
        ctx.closePath();
        ctx.fill();
      });
      break;
    }

    case 'rainbow': {
      // The colour runs through the rainbow along the line.
      const startHue = (stroke.seed ?? 0) % 360;
      const hue = (dist: number) => `hsl(${Math.round(startHue + dist / 25) % 360}, 85%, 52%)`;
      if (pts.length === 1) {
        ctx.fillStyle = hue(0);
        dot(ctx, pts[0].x * sx, pts[0].y * sy, width / 2);
        break;
      }
      ctx.lineWidth = width;
      let dist = 0;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const b = pts[i];
        ctx.strokeStyle = hue(dist);
        ctx.beginPath();
        ctx.moveTo(a.x * sx, a.y * sy);
        ctx.lineTo(b.x * sx, b.y * sy);
        ctx.stroke();
        dist += Math.hypot(b.x - a.x, b.y - a.y);
      }
      break;
    }

    case 'stamp': {
      const shape = stroke.stamp ?? 'star';
      const draw = STAMP_DRAW[shape];
      const scale = (widthN / 100) * sx;
      const place = (x: number, y: number) => {
        ctx.save();
        ctx.translate(x * sx, y * sy);
        ctx.rotate((rand() - 0.5) * 0.5);
        ctx.scale(scale, scale);
        ctx.beginPath();
        draw(ctx);
        ctx.fill();
        ctx.restore();
      };
      let placed = 0;
      let last: Pt | null = null;
      for (const p of pts) {
        if (placed >= MAX_STAMPS) break;
        if (last && Math.hypot(p.x - last.x, p.y - last.y) < widthN * 1.1) continue;
        place(p.x, p.y);
        last = p;
        placed += 1;
      }
      break;
    }

    default:
      smoothLine(ctx, pts, width, sx, sy);
  }
  ctx.restore();
}
