import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectFour, COLS } from '../connect-four';
import { dotsAndBoxes, N } from '../dots-and-boxes';
import { memoryMatch } from '../memory-match';
import { checkers } from '../checkers';
import type { GameDef } from '../types';

function play<S, M>(g: GameDef<S, M>, moves: Array<[M, 0 | 1]>, seed = 1): S {
  let s = g.init(seed);
  for (const [m, p] of moves) {
    const n = g.applyMove(s, m, p);
    assert.ok(n, `illegal move ${JSON.stringify(m)} by ${p}`);
    s = n!;
  }
  return s;
}

test('connect four: vertical win and turn enforcement', () => {
  const g = connectFour;
  assert.equal(g.applyMove(g.init(1), { col: 0 }, 1), null, 'player 1 cannot move first');
  const s = play(g, [[{ col: 0 }, 0], [{ col: 1 }, 1], [{ col: 0 }, 0], [{ col: 1 }, 1], [{ col: 0 }, 0], [{ col: 1 }, 1], [{ col: 0 }, 0]]);
  assert.equal(g.outcome(s), 0);
  assert.equal(g.applyMove(s, { col: 2 }, 1), null, 'no moves after a win');
});

test('connect four: full column rejected', () => {
  const g = connectFour;
  let s = g.init(1);
  for (let i = 0; i < 6; i++) s = g.applyMove(s, { col: 3 }, (i % 2) as 0 | 1)!;
  assert.equal(g.applyMove(s, { col: 3 }, 0), null);
  assert.equal(g.applyMove(s, { col: COLS }, 0), null);
});

test('dots and boxes: closing a box scores and keeps the turn', () => {
  const g = dotsAndBoxes;
  // box (0,0): h[0], h[N], v[0], v[1]
  const s = play(g, [[{ kind: 'h', index: 0 }, 0], [{ kind: 'h', index: N }, 1], [{ kind: 'v', index: 0 }, 0], [{ kind: 'v', index: 1 }, 1]]);
  assert.deepEqual(s.score, [0, 1]);
  assert.equal(g.turn(s), 1, 'player who closed the box goes again');
  assert.equal(g.applyMove(s, { kind: 'h', index: 0 }, 1), null, 'line already drawn');
});

test('memory match: deterministic deck, match keeps turn, miss passes after hide', () => {
  const g = memoryMatch;
  const a = g.init(42), b = g.init(42);
  assert.deepEqual(a.cards, b.cards, 'same seed, same deck on both devices');
  const i = 0, j = a.cards.indexOf(a.cards[0], 1);
  let s = play(g, [[{ kind: 'flip', index: i }, 0], [{ kind: 'flip', index: j }, 0]], 42);
  assert.deepEqual(s.score, [1, 0]);
  assert.equal(g.turn(s), 0);
  const k = s.cards.findIndex((c, x) => s.matched[x] === null);
  const l = s.cards.findIndex((c, x) => s.matched[x] === null && c !== s.cards[k]);
  s = g.applyMove(s, { kind: 'flip', index: k }, 0)!;
  s = g.applyMove(s, { kind: 'flip', index: l }, 0)!;
  assert.equal(g.applyMove(s, { kind: 'flip', index: 5 }, 0), null, 'must hide first');
  s = g.applyMove(s, { kind: 'hide' }, 0)!;
  assert.equal(g.turn(s), 1);
});

test('checkers: forward move, capture, no backward move for men', () => {
  const g = checkers;
  let s = g.init(1);
  // player 0 piece at (5,0) -> (4,1)
  s = g.applyMove(s, { from: 40, to: 33 }, 0)!;
  assert.ok(s);
  assert.equal(g.applyMove(s, { from: 33, to: 40 }, 1), null, 'not your piece');
  // player 1 (2,3)->(3,2)
  s = g.applyMove(s, { from: 19, to: 26 }, 1)!;
  // player 0 jumps (4,1) over (3,2) to (2,3)
  s = g.applyMove(s, { from: 33, to: 19 }, 0)!;
  assert.ok(s, 'capture allowed');
  assert.equal(s.board[26], null, 'captured piece removed');
  assert.equal(g.applyMove(g.init(1), { from: 40, to: 49 }, 0), null, 'men cannot move backwards');
});
