import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, CARDS, TOPICS, deckFor, questionJar, type QJState } from '../question-jar';
import { MIN_STONES_TO_END, STONES, STONE_COUNT, storyStones } from '../story-stones';
import { GAMES } from '../index';

// ── Question Jar ─────────────────────────────────────────────────────────

test('question jar: about 150 cards, enough of every topic for every age', () => {
  assert.ok(CARDS.length >= 140, `only ${CARDS.length} cards`);
  for (const band of BANDS) {
    for (const topic of TOPICS) {
      if (topic === 'all') continue;
      const n = deckFor(band, topic, 1).length;
      assert.ok(n >= 12, `${band}/${topic} has only ${n} cards`);
    }
  }
});

test('question jar: no card asks about homes, parents, family or where someone went', () => {
  // Off-limits on calls: questioning a child about the other home or parent,
  // and location-seeking. Keep the jar well clear of all of it.
  const banned = /\b(mom|mum|mommy|mummy|mother|dad|daddy|father|parents?|step\w*|family|families|home|house|houses|live|lives|living|where did you go|where are you|address|weekend|miss|sad|scared|secret)\b/i;
  for (const c of CARDS) {
    assert.ok(!banned.test(c.text), `card needs rewording: "${c.text}"`);
    assert.ok(c.text.length <= 120, `card too long for a phone: "${c.text}"`);
    assert.ok(c.bands.length > 0);
  }
  assert.equal(new Set(CARDS.map((c) => c.text)).size, CARDS.length, 'duplicate cards');
});

test('question jar: deck order depends only on the seed', () => {
  assert.deepEqual(deckFor('middle', 'all', 7), deckFor('middle', 'all', 7));
  assert.notDeepEqual(deckFor('middle', 'all', 7), deckFor('middle', 'all', 8));
  const ids = deckFor('little', 'silly', 3);
  assert.ok(ids.every((i) => CARDS[i].topic === 'silly' && CARDS[i].bands.includes('little')));
});

test('question jar: drawing walks the whole deck without repeats, either player can draw', () => {
  const g = questionJar;
  let s: QJState = { ...g.init(5), topic: 'today', band: 'little' };
  const deck = deckFor('little', 'today', s.seed);
  const seen = new Set<number>();
  for (let i = 0; i < deck.length; i++) {
    s = g.applyMove(s, { kind: 'draw' }, (i % 2) as 0 | 1)!;
    assert.ok(s.card !== null);
    seen.add(s.card!);
  }
  assert.equal(seen.size, deck.length, 'every card once per round');
  // Going round again never shows the same card twice in a row.
  for (let i = 0; i < deck.length * 3; i++) {
    const before = s.card;
    s = g.applyMove(s, { kind: 'draw' }, 0)!;
    assert.notEqual(s.card, before);
  }
});

test('question jar: who answers first alternates, starting with player 0', () => {
  const g = questionJar;
  let s = g.applyMove(g.init(1), { kind: 'draw' }, 1)!;
  assert.equal(s.turn, 0);
  s = g.applyMove(s, { kind: 'draw' }, 1)!;
  assert.equal(s.turn, 1);
  s = g.applyMove(s, { kind: 'draw' }, 1)!;
  assert.equal(s.turn, 0);
  assert.equal(g.outcome(s), null, 'nobody wins a talk game');
});

test('question jar: level and topic changes are checked', () => {
  const g = questionJar;
  const s0 = g.applyMove(g.applyMove(g.init(1), { kind: 'draw' }, 0)!, { kind: 'draw' }, 0)!;
  const s1 = g.applyMove(s0, { kind: 'band', band: 'big' }, 1)!;
  assert.equal(s1.band, 'big');
  assert.equal(s1.n, 0, 'new level starts a fresh deck');
  assert.equal(s1.card, s0.card, 'the card on the table stays until the next draw');
  assert.equal(g.applyMove(s1, { kind: 'band', band: 'big' }, 0), null, 'no-op change');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s1, { kind: 'band', band: 'huge' } as any, 0), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s1, { kind: 'topic', topic: 'secrets' } as any, 0), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s1, { kind: 'boom' } as any, 0), null);
  const s2 = g.applyMove(s1, { kind: 'topic', topic: 'imagine' }, 0)!;
  const s3 = g.applyMove(s2, { kind: 'draw' }, 0)!;
  assert.equal(CARDS[s3.card!].topic, 'imagine');
  assert.ok(CARDS[s3.card!].bands.includes('big'));
});

// ── Story Stones ─────────────────────────────────────────────────────────

test('story stones: nine different stones, same on both devices for a seed', () => {
  const a = storyStones.init(11), b = storyStones.init(11);
  assert.deepEqual(a.stones, b.stones);
  assert.equal(a.stones.length, STONE_COUNT);
  assert.equal(new Set(a.stones).size, STONE_COUNT);
  assert.ok(a.stones.every((i) => i >= 0 && i < STONES.length));
  assert.notDeepEqual(storyStones.init(11).stones, storyStones.init(12).stones);
});

test('story stones: take turns, no stone twice, story ends after nine', () => {
  const g = storyStones;
  let s = g.init(3);
  assert.equal(g.applyMove(s, { kind: 'flip', index: 0 }, 1), null, 'player 0 starts');
  for (let i = 0; i < STONE_COUNT; i++) {
    const p = (i % 2) as 0 | 1;
    assert.equal(g.applyMove(s, { kind: 'flip', index: i }, (1 - p) as 0 | 1), null, 'not your turn');
    if (i > 0) assert.equal(g.applyMove(s, { kind: 'flip', index: i - 1 }, p), null, 'already turned over');
    s = g.applyMove(s, { kind: 'flip', index: i }, p)!;
    assert.ok(s);
  }
  assert.deepEqual(s.order, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(g.outcome(s), 'draw', 'everyone finishes together');
  assert.equal(g.applyMove(s, { kind: 'flip', index: 0 }, 1), null);
  assert.equal(g.applyMove(g.init(1), { kind: 'flip', index: 9 }, 0), null);
  assert.equal(g.applyMove(g.init(1), { kind: 'flip', index: -1 }, 0), null);
  assert.equal(g.applyMove(g.init(1), { kind: 'flip', index: 1.5 }, 0), null);
});

test('story stones: either player can end the story once it has a few lines', () => {
  const g = storyStones;
  let s = g.init(3);
  for (let i = 0; i < MIN_STONES_TO_END - 1; i++) s = g.applyMove(s, { kind: 'flip', index: i }, (i % 2) as 0 | 1)!;
  assert.equal(g.applyMove(s, { kind: 'end' }, 0), null, 'too short to end');
  s = g.applyMove(s, { kind: 'flip', index: 5 }, s.turn)!;
  const ended = g.applyMove(s, { kind: 'end' }, (1 - s.turn) as 0 | 1)!;
  assert.equal(ended.outcome, 'draw');
  assert.equal(g.applyMove(ended, { kind: 'end' }, 0), null);
});

test('talk games are registered, and fit the sync validator shapes', () => {
  assert.equal(GAMES['question-jar'], questionJar);
  assert.equal(GAMES['story-stones'], storyStones);
  // components/kidcoms/games/game-sync.ts: SHAPES.storyStones, MAX_CARD_ID, MAX_STONE_ID
  assert.equal(STONE_COUNT, 9);
  assert.ok(CARDS.length < 1000);
  assert.ok(STONES.length < 100);
  // Every state stays far under Daily's 4 KB app-message limit.
  let q = questionJar.init(1);
  for (let i = 0; i < 500; i++) q = questionJar.applyMove(q, { kind: 'draw' }, 0)!;
  assert.ok(JSON.stringify(q).length < 300);
});
