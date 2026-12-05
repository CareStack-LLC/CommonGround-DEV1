import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelRegions, regionAt, regionMask } from '../colouring-fill';
import { COLOURING_PAGES, LINE_WIDTH, PAGE_BANDS, PAGE_H, PAGE_W, pageById } from '../colouring-pages';
import { BOARD_ASPECT } from '../draw-protocol';

/** A w×h grid with a hollow square wall from (x0,y0) to (x1,y1). */
function boxGrid(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const walls = new Uint8Array(w * h);
  for (let x = x0; x <= x1; x += 1) { walls[y0 * w + x] = 1; walls[y1 * w + x] = 1; }
  for (let y = y0; y <= y1; y += 1) { walls[y * w + x0] = 1; walls[y * w + x1] = 1; }
  return walls;
}

test('fill: a closed box splits the page into inside and outside', () => {
  const w = 20, h = 15;
  const { labels, count } = labelRegions(boxGrid(w, h, 5, 4, 14, 10), w, h);
  assert.equal(count, 2);
  const outside = regionAt(labels, w, h, 1, 1);
  const inside = regionAt(labels, w, h, 9, 7);
  assert.ok(outside > 0 && inside > 0 && outside !== inside);
  assert.equal(labels[4 * w + 5], 0, 'walls have no region');
});

test('fill: a gap in the line lets the colour through', () => {
  const w = 20, h = 15;
  const walls = boxGrid(w, h, 5, 4, 14, 10);
  walls[4 * w + 9] = 0; // a gap in the top edge
  const { count } = labelRegions(walls, w, h);
  assert.equal(count, 1);
});

test('fill: a tap on a line picks the nearest shape, the same way every time', () => {
  const w = 20, h = 15;
  const { labels } = labelRegions(boxGrid(w, h, 5, 4, 14, 10), w, h);
  const inside = regionAt(labels, w, h, 9, 7);
  // Just inside the left wall, on the wall itself: nearest open cell is inside or outside.
  const onWall = regionAt(labels, w, h, 5, 7);
  assert.ok(onWall > 0);
  assert.equal(regionAt(labels, w, h, 5, 7), onWall, 'deterministic');
  assert.equal(regionAt(labels, w, h, 9.4, 7.4), inside, 'rounds to the nearest cell');
  assert.equal(regionAt(labels, w, h, -50, 400), regionAt(labels, w, h, 0, h - 1), 'clamped to the page');
});

test('fill: nothing to fill when the tap is deep inside a thick line', () => {
  const w = 30, h = 30;
  const walls = new Uint8Array(w * h).fill(1);
  const { labels, count } = labelRegions(walls, w, h);
  assert.equal(count, 0);
  assert.equal(regionAt(labels, w, h, 15, 15), 0);
});

test('fill: the mask covers the shape and grows into the line, never past it', () => {
  const w = 20, h = 15;
  const { labels } = labelRegions(boxGrid(w, h, 5, 4, 14, 10), w, h);
  const inside = regionAt(labels, w, h, 9, 7);
  const mask = regionMask(labels, w, h, inside, 1);
  assert.equal(mask[7 * w + 9], 1, 'inside is painted');
  assert.equal(mask[7 * w + 5], 1, 'grows one cell into the wall');
  assert.equal(mask[7 * w + 3], 0, 'outside stays clean');
  assert.equal(mask[1 * w + 1], 0);
});

test('pages: ids are unique and safe, every age has pages, page is 4:3 like the board', () => {
  const ids = COLOURING_PAGES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]{1,40}$/, 'must pass the draw protocol page id check');
  for (const { band } of PAGE_BANDS) {
    assert.ok(COLOURING_PAGES.filter((p) => p.band === band).length >= 3, `${band} needs pages`);
    assert.ok(LINE_WIDTH[band] >= 3, 'lines thick enough to hold a fill');
  }
  assert.equal(PAGE_W / PAGE_H, BOARD_ASPECT);
});

test('pages: path data is plain SVG commands and numbers, inside the page', () => {
  for (const p of COLOURING_PAGES) {
    assert.ok(p.title.length > 0 && p.paths.length > 0, p.id);
    for (const d of p.paths) {
      assert.match(d, /^[MLHVCQAZ0-9 .\-]+$/, `${p.id}: unexpected characters in path`);
      for (const v of (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)) {
        assert.ok(v >= -40 && v <= PAGE_W + 40, `${p.id}: ${v} is off the page`);
      }
    }
  }
});

test('pages: lookup by id; unknown ids give nothing', () => {
  assert.equal(pageById('big-fish')?.title, 'Big fish');
  assert.equal(pageById('nope'), undefined);
  assert.equal(pageById(''), undefined);
  assert.equal(pageById(null), undefined);
});
