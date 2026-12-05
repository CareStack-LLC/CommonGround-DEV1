import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  WH_BLOCKED, WH_LEVELS, WH_LEVEL_SPEC, WH_THEMES, WORDS, buildPuzzle, lineCells, wordHunt, type WHState,
} from '../word-hunt';
import { JIGSAW_LEVELS, JIGSAW_PICTURES, JIGSAW_SPEC, jigsaw, pieceCount, pieceEdges, tabsFor, trayOrder } from '../jigsaw';
import { GAMES } from '../index';

// ── Word Hunt ────────────────────────────────────────────────────────────

const dirOf = (size: number, a: number, b: number) => {
  const dx = Math.sign((b % size) - (a % size)), dy = Math.sign(Math.floor(b / size) - Math.floor(a / size));
  return `${dx},${dy}`;
};

test('word hunt: every level and theme fits all its words, spelled right, in allowed directions', () => {
  for (const level of WH_LEVELS) {
    const spec = WH_LEVEL_SPEC[level];
    const allowed = new Set(spec.dirs.map(([dx, dy]) => `${dx},${dy}`));
    for (const theme of WH_THEMES) {
      for (let seed = 1; seed <= 60; seed += 1) {
        const p = buildPuzzle(level, theme, seed);
        assert.equal(p.letters.length, spec.size * spec.size);
        assert.equal(p.words.length, spec.count, `${level}/${theme}/${seed} placed ${p.words.length}`);
        for (const w of p.words) {
          assert.equal(w.cells.map((c) => p.letters[c]).join(''), w.word);
          assert.ok(allowed.has(dirOf(p.size, w.start, w.end)), `${w.word} in a direction ${level} doesn't use`);
          assert.deepEqual(lineCells(p.size, w.start, w.end), w.cells);
        }
      }
    }
  }
});

test('word hunt: no unkind word hides in the filler letters, in any direction', () => {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]];
  for (const level of WH_LEVELS) {
    for (const theme of WH_THEMES) {
      for (let seed = 1; seed <= 80; seed += 1) {
        const p = buildPuzzle(level, theme, seed);
        const fixed = new Set(p.words.flatMap((w) => w.cells));
        for (let c = 0; c < p.letters.length; c += 1) {
          for (const [dx, dy] of dirs) {
            let s = '';
            const cells: number[] = [];
            for (let k = 0; k < 6; k += 1) {
              const x = (c % p.size) + dx * k, y = Math.floor(c / p.size) + dy * k;
              if (x < 0 || y < 0 || x >= p.size || y >= p.size) break;
              s += p.letters[y * p.size + x];
              cells.push(y * p.size + x);
              if (WH_BLOCKED.includes(s)) assert.ok(cells.every((q) => fixed.has(q)), `${level}/${theme}/${seed}: "${s}" in the grid`);
            }
          }
        }
      }
    }
  }
});

test('word hunt: word lists are kind, upper case and fit the hard grid', () => {
  for (const theme of WH_THEMES) {
    for (const w of WORDS[theme]) {
      assert.match(w, /^[A-Z]{3,12}$/);
      assert.ok(!WH_BLOCKED.includes(w), w);
    }
    assert.ok(WORDS[theme].filter((w) => w.length <= 6).length >= 8, `${theme} needs short words for Easy`);
  }
});

test('word hunt: the same seed gives the same grid; another seed, another grid', () => {
  assert.deepEqual(buildPuzzle('hard', 'space', 9), buildPuzzle('hard', 'space', 9));
  assert.notEqual(buildPuzzle('hard', 'space', 9).letters, buildPuzzle('hard', 'space', 10).letters);
});

test('word hunt: finding words, either way round, by either player, until all are found', () => {
  const g = wordHunt;
  let s: WHState = g.init(3);
  const p = buildPuzzle(s.level, s.theme, s.seed);
  const w0 = p.words[0];
  assert.equal(g.applyMove(s, { kind: 'find', a: w0.start, b: w0.start }, 0), null, 'one letter is not a word');
  s = g.applyMove(s, { kind: 'find', a: w0.end, b: w0.start }, 1)!;
  assert.deepEqual(s.found, [0]);
  assert.deepEqual(s.finders, [1]);
  assert.equal(g.applyMove(s, { kind: 'find', a: w0.start, b: w0.end }, 0), null, 'already found');
  assert.equal(g.applyMove(s, { kind: 'find', a: -1, b: 2 }, 0), null);
  assert.equal(g.applyMove(s, { kind: 'find', a: 0, b: 9999 }, 0), null);
  p.words.slice(1).forEach((w, k) => { s = g.applyMove(s, { kind: 'find', a: w.start, b: w.end }, (k % 2) as 0 | 1)!; });
  assert.equal(s.outcome, 'draw', 'done together');
  assert.equal(g.applyMove(s, { kind: 'find', a: w0.start, b: w0.end }, 0), null);
});

test('word hunt: a new puzzle needs a real level, theme and seed', () => {
  const g = wordHunt;
  const s = g.init(1);
  assert.equal(g.applyMove(s, { kind: 'new', level: 'hard', theme: 'ocean', seed: 5 }, 1)?.level, 'hard');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s, { kind: 'new', level: 'huge', theme: 'ocean', seed: 5 } as any, 1), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s, { kind: 'new', level: 'easy', theme: 'family', seed: 5 } as any, 1), null);
  assert.equal(g.applyMove(s, { kind: 'new', level: 'easy', theme: 'ocean', seed: -1 }, 1), null);
  assert.equal(lineCells(6, 0, 8), null, 'not a straight line');
  assert.deepEqual(lineCells(6, 14, 0), [14, 7, 0]);
});

// ── Jigsaw Together ──────────────────────────────────────────────────────

test('jigsaw: tray order is a shuffle of every piece, the same on both devices', () => {
  for (const level of JIGSAW_LEVELS) {
    const a = trayOrder(level, 77);
    assert.deepEqual(a, trayOrder(level, 77));
    assert.deepEqual(a.slice().sort((x, y) => x - y), Array.from({ length: pieceCount(level) }, (_, i) => i));
  }
});

test('jigsaw: neighbouring pieces fit (a tab out meets a tab in), outside edges are flat', () => {
  for (const level of JIGSAW_LEVELS) {
    const { cols, rows } = JIGSAW_SPEC[level];
    const tabs = tabsFor(level, 5);
    for (let i = 0; i < cols * rows; i += 1) {
      const [top, right, bottom, left] = pieceEdges(level, tabs, i);
      const c = i % cols, r = Math.floor(i / cols);
      if (r === 0) assert.equal(top, 0); else assert.equal(top, -pieceEdges(level, tabs, i - cols)[2]);
      if (c === 0) assert.equal(left, 0); else assert.equal(left, -pieceEdges(level, tabs, i - 1)[1]);
      if (r === rows - 1) assert.equal(bottom, 0); else assert.notEqual(bottom, 0);
      if (c === cols - 1) assert.equal(right, 0); else assert.notEqual(right, 0);
    }
  }
});

test('jigsaw: pick up, put down, and no grabbing the piece the other person holds', () => {
  const g = jigsaw;
  let s = g.init(2);
  s = g.applyMove(s, { kind: 'hold', piece: 3 }, 0)!;
  assert.deepEqual(s.held, [3, null]);
  assert.equal(g.applyMove(s, { kind: 'hold', piece: 3 }, 1), null, 'Parent has it');
  assert.equal(g.applyMove(s, { kind: 'place', piece: 3, slot: 3 }, 1), null, 'not yours to place');
  assert.equal(g.applyMove(s, { kind: 'place', piece: 3, slot: 4 }, 0), null, 'wrong spot bounces');
  s = g.applyMove(s, { kind: 'hold', piece: 1 }, 1)!;
  s = g.applyMove(s, { kind: 'place', piece: 3, slot: 3 }, 0)!;
  assert.equal(s.placed[3], 0);
  assert.deepEqual(s.held, [null, 1], 'placing frees your hand only');
  assert.equal(g.applyMove(s, { kind: 'hold', piece: 3 }, 1), null, 'placed pieces stay put');
  assert.equal(g.applyMove(s, { kind: 'hold', piece: 99 }, 0), null);
  s = g.applyMove(s, { kind: 'hold', piece: null }, 1)!;
  assert.deepEqual(s.held, [null, null]);
  assert.equal(g.applyMove(s, { kind: 'hold', piece: null }, 1), null, 'nothing to put back');
});

test('jigsaw: placing every piece finishes the picture for both', () => {
  const g = jigsaw;
  let s = g.applyMove(g.init(1), { kind: 'new', level: 'p12', picture: 'castle', seed: 8 }, 1)!;
  assert.equal(s.placed.length, 12);
  for (let i = 0; i < 12; i += 1) s = g.applyMove(s, { kind: 'place', piece: i, slot: i }, (i % 2) as 0 | 1)!;
  assert.equal(s.outcome, 'draw');
  assert.equal(g.applyMove(s, { kind: 'hold', piece: 0 }, 0), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s, { kind: 'new', level: 'p1000', picture: 'castle', seed: 8 } as any, 0), null);
  assert.equal(g.applyMove(s, { kind: 'new', level: 'p6', picture: '<script>', seed: 8 }, 0), null);
  assert.equal(g.applyMove(s, { kind: 'new', level: 'p6', picture: 'castle', seed: 1.5 }, 0), null);
});

test('jigsaw: every picture is a real colouring page; puzzles are registered', () => {
  const src = readFileSync(join(process.cwd(), 'components/kidcoms/colouring-pages.ts'), 'utf8');
  const ids = new Set([...src.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]));
  for (const id of JIGSAW_PICTURES) assert.ok(ids.has(id), `${id} is not a colouring page`);
  assert.equal(GAMES['word-hunt'], wordHunt);
  assert.equal(GAMES.jigsaw, jigsaw);
  // States stay far under Daily's 4 KB app-message limit.
  const big = jigsaw.applyMove(jigsaw.init(1), { kind: 'new', level: 'p48', picture: 'city', seed: 2 ** 31 - 1 }, 0)!;
  assert.ok(JSON.stringify(big).length < 600);
});
