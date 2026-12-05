import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SI_H, SI_LEVELS, SI_MAX_SPOTS, SI_SCENES, SI_SPEC, SI_SPOTS, SI_W, buildRound, spotAt, spotIt, type SIState } from '../spot-it';

test('spot it: every spot is inside the picture, and tapping its middle finds it', () => {
  for (const scene of SI_SCENES) {
    const spots = SI_SPOTS[scene];
    assert.ok(spots.length >= 10 && spots.length <= SI_MAX_SPOTS);
    spots.forEach((sp, i) => {
      const [x, y, w, h] = sp.box;
      assert.ok(x >= 0 && y >= 0 && x + w <= SI_W && y + h <= SI_H, `${scene}: ${sp.name} outside the picture`);
      assert.equal(spotAt(scene, x + w / 2, y + h / 2), i, `${scene}: middle of ${sp.name}`);
      assert.ok(sp.looks >= 2 && sp.looks <= 3);
      assert.ok(sp.ask.endsWith('?'));
    });
    assert.equal(spotAt(scene, -5, -5), null);
  }
});

test('spot it: rounds have the right number of differences, of the right size, different in exactly those spots', () => {
  for (const scene of SI_SCENES) for (const level of SI_LEVELS) for (let seed = 1; seed < 60; seed += 1) {
    const r = buildRound(scene, level, seed);
    const spots = SI_SPOTS[scene];
    assert.equal(r.diffs.length, SI_SPEC[level].diffs);
    assert.equal(new Set(r.diffs).size, r.diffs.length);
    if (level === 'easy') assert.ok(r.diffs.every((i) => spots[i].size === 'big'));
    if (level === 'hard') assert.ok(r.diffs.every((i) => spots[i].size === 'small'));
    spots.forEach((sp, i) => {
      const [a, b] = [r.looks[0][i], r.looks[1][i]];
      assert.ok(a >= 0 && a < sp.looks && b >= 0 && b < sp.looks);
      assert.equal(a !== b, r.diffs.includes(i), `${scene}/${level}/${seed}: ${sp.name}`);
    });
  }
});

test('spot it: same seed, same round; different seeds give variety', () => {
  assert.deepEqual(buildRound('beach', 'medium', 9), buildRound('beach', 'medium', 9));
  const seen = new Set<string>();
  for (let seed = 1; seed < 40; seed += 1) seen.add(JSON.stringify(buildRound('space', 'medium', seed)));
  assert.ok(seen.size > 30);
});

test('spot it: either player finds differences; wrong taps and repeats are refused; done when all are found', () => {
  let st: SIState | null = spotIt.applyMove(spotIt.init(1), { kind: 'new', scene: 'kitchen', level: 'medium', seed: 42 }, 0);
  assert.ok(st);
  const r = buildRound('kitchen', 'medium', 42);
  const same = SI_SPOTS.kitchen.findIndex((_, i) => !r.diffs.includes(i));
  assert.equal(spotIt.applyMove(st!, { kind: 'tap', spot: same }, 0), null, 'not a difference');
  assert.equal(spotIt.applyMove(st!, { kind: 'tap', spot: 99 }, 0), null);
  r.diffs.forEach((d, k) => {
    const next = spotIt.applyMove(st!, { kind: 'tap', spot: d }, (k % 2) as 0 | 1);
    assert.ok(next);
    assert.equal(spotIt.applyMove(next!, { kind: 'tap', spot: d }, 1), null, 'already found');
    st = next;
  });
  assert.equal(st!.outcome, 'draw');
  assert.deepEqual(st!.finders, r.diffs.map((_, k) => k % 2));
  assert.equal(spotIt.applyMove(st!, { kind: 'tap', spot: r.diffs[0] }, 0), null, 'finished');
  assert.equal(spotIt.applyMove(st!, { kind: 'new', scene: 'moon' as never, level: 'easy', seed: 1 }, 0), null);
  const again = spotIt.applyMove(st!, { kind: 'new', scene: 'space', level: 'hard', seed: 5 }, 1);
  assert.deepEqual(again, { scene: 'space', level: 'hard', seed: 5, found: [], finders: [], turn: 0, outcome: null });
});
