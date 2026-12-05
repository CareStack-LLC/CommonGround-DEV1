import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAW_TOOLS, STAMP_SHAPES, type DrawTool } from '../draw-protocol';

/** Tools the brush painter draws (a fill is painted by the board, from the page's lines). */
const BRUSH_TOOLS = DRAW_TOOLS.filter((t) => t !== 'fill');
import { paintBrushStroke, seededRandom, stampPathData, type BrushStroke, type Ctx2D } from '../draw-brushes';

/** A fake 2D context that records every call and property write. */
function recorder() {
  const log: string[] = [];
  let depth = 0;
  let maxDepth = 0;
  const state: Record<string, unknown> = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', strokeStyle: '#000', fillStyle: '#000',
    lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
  };
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (...args: number[]) => {
        if (prop === 'save') maxDepth = Math.max(maxDepth, ++depth);
        if (prop === 'restore') depth -= 1;
        log.push(`${prop}(${args.map(r).join(',')})`);
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      log.push(`${prop}=${typeof value === 'number' ? r(value) : value}`);
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, log, depth: () => depth, maxDepth: () => maxDepth, state };
}

const PATH = [1000, 1000, 1400, 1200, 2000, 1800, 2600, 1900, 3200, 3000, 4000, 3100];

function stroke(tool: DrawTool, extra: Partial<BrushStroke> = {}): BrushStroke {
  return { points: PATH, color: 'red-3', size: 2, tool, seed: 12345, ...(tool === 'stamp' ? { stamp: 'star' } : {}), ...extra };
}

test('the same seed draws exactly the same marks', () => {
  for (const tool of DRAW_TOOLS) {
    const a = recorder();
    const b = recorder();
    paintBrushStroke(a.ctx, stroke(tool), 800, 600);
    paintBrushStroke(b.ctx, stroke(tool), 800, 600);
    assert.deepEqual(a.log, b.log, tool);
  }
});

test('a different seed changes the texture of textured brushes', () => {
  for (const tool of ['pencil', 'crayon', 'spray', 'glitter', 'watercolor'] as DrawTool[]) {
    const a = recorder();
    const b = recorder();
    paintBrushStroke(a.ctx, stroke(tool), 800, 600);
    paintBrushStroke(b.ctx, stroke(tool, { seed: 999 }), 800, 600);
    assert.notDeepEqual(a.log, b.log, tool);
  }
});

test('the picture scales with the board: a board twice as big gives the same marks at twice the size', () => {
  // Same number and kind of calls; every dot centre doubles.
  const a = recorder();
  const b = recorder();
  paintBrushStroke(a.ctx, stroke('spray'), 400, 300);
  paintBrushStroke(b.ctx, stroke('spray'), 800, 600);
  const arcs = (log: string[]) => log.filter((l) => l.startsWith('arc(')).map((l) => l.slice(4, -1).split(',').map(Number));
  const small = arcs(a.log);
  const big = arcs(b.log);
  assert.equal(small.length, big.length);
  assert.ok(small.length > 10);
  small.forEach((s, i) => {
    assert.ok(Math.abs(big[i][0] - s[0] * 2) < 0.01);
    assert.ok(Math.abs(big[i][1] - s[1] * 2) < 0.01);
  });
});

test('every tool paints something and restores the context', () => {
  for (const tool of BRUSH_TOOLS) {
    const rec = recorder();
    paintBrushStroke(rec.ctx, stroke(tool), 800, 600);
    assert.equal(rec.depth(), 0, `${tool} unbalanced save/restore`);
    assert.ok(rec.log.some((l) => l === 'fill()' || l === 'stroke()'), `${tool} drew nothing`);
  }
});

test('a single tap draws a mark with every tool', () => {
  for (const tool of BRUSH_TOOLS) {
    const rec = recorder();
    paintBrushStroke(rec.ctx, stroke(tool, { points: [5000, 5000] }), 800, 600);
    assert.ok(rec.log.some((l) => l === 'fill()' || l === 'stroke()'), tool);
  }
});

test('only the eraser erases', () => {
  for (const tool of DRAW_TOOLS) {
    const rec = recorder();
    paintBrushStroke(rec.ctx, stroke(tool), 800, 600);
    assert.equal(rec.log.includes('globalCompositeOperation=destination-out'), tool === 'eraser', tool);
  }
});

test('a huge scribble is capped, so one stroke cannot freeze the board', () => {
  const points: number[] = [];
  for (let i = 0; i < 10000; i += 1) points.push(i % 2 === 0 ? 0 : 10000, (i * 7) % 10000);
  for (const tool of ['pencil', 'crayon', 'spray', 'glitter', 'stamp'] as DrawTool[]) {
    const rec = recorder();
    paintBrushStroke(rec.ctx, stroke(tool, { points, size: 1 }), 800, 600);
    const marks = rec.log.filter((l) => l === 'fill()').length;
    assert.ok(marks <= 13000, `${tool}: ${marks}`);
  }
});

test('stamps space out along a drag instead of piling up', () => {
  const rec = recorder();
  const dense: number[] = [];
  for (let x = 1000; x <= 9000; x += 10) dense.push(x, 5000);
  paintBrushStroke(rec.ctx, stroke('stamp', { points: dense, size: 2 }), 800, 600);
  const stamps = rec.log.filter((l) => l === 'fill()').length;
  assert.ok(stamps >= 8 && stamps <= 13, String(stamps));
});

test('unknown colour ids fall back instead of reaching the canvas', () => {
  const rec = recorder();
  paintBrushStroke(rec.ctx, stroke('marker', { color: 'url(javascript:alert(1))' }), 800, 600);
  assert.ok(!rec.log.some((l) => l.includes('javascript')));
});

test('stamp pictures are plain path data', () => {
  for (const shape of STAMP_SHAPES) {
    const d = stampPathData(shape);
    assert.match(d, /^M[-0-9. MLCZ]+$/, shape);
    assert.ok(d.length > 20, shape);
  }
});

test('seededRandom is deterministic and in [0, 1)', () => {
  const a = seededRandom(42);
  const b = seededRandom(42);
  for (let i = 0; i < 1000; i += 1) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test('the brush painter leaves fills to the board', () => {
  const rec = recorder();
  paintBrushStroke(rec.ctx, stroke('fill', { points: [5000, 5000] }), 800, 600);
  assert.equal(rec.log.length, 0);
});
