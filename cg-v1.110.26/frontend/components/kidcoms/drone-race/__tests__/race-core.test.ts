import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_IDS, DRONES, HEAD_START, RACE_MSG, TUBE, awards, buildTrack, frameAt, hits, raceMsg, readRaceMsg, startFlight, stepFlight,
  type ObstacleKind, type RaceResult,
} from '../race-core';

const fly = (biome: string, seed: number, laps: number, easy: boolean, headStart = 0) => {
  const t = buildTrack(biome, seed);
  const f = startFlight(t, laps, headStart);
  let frames = 0;
  while (!f.finished && frames < 60 * 600) { stepFlight(t, f, { steerX: 0, steerY: 0, easy }, 1 / 60); frames += 1; }
  return { t, f };
};

test('tracks: same seed, same track; a closed loop of sensible length', () => {
  for (const biome of BIOME_IDS) {
    const a = buildTrack(biome, 12345), b = buildTrack(biome, 12345);
    assert.equal(a, b, 'cached');
    assert.ok(a.length > 1000 && a.length < 2600, `${biome}: ${a.length} m`);
    const first = frameAt(a, 0).pos, last = frameAt(a, a.length - 0.01).pos;
    assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 3, 'the loop closes');
  }
  assert.notDeepEqual(Array.from(buildTrack('garden-city', 1).pos.slice(0, 9)), Array.from(buildTrack('garden-city', 2).pos.slice(0, 9)));
});

test('tracks: frames are at right angles, and the track stays above the ground', () => {
  const t = buildTrack('sun-canyon', 77);
  for (let d = 0; d < t.length; d += 37) {
    const f = frameAt(t, d);
    const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    assert.ok(Math.abs(dot(f.fwd, f.right)) < 1e-3 && Math.abs(dot(f.fwd, f.up)) < 1e-3 && Math.abs(dot(f.right, f.up)) < 1e-3);
    assert.ok(f.pos[1] > 10, 'well above the hills (terrain stays under 13 m)');
  }
});

test('tracks: rings sit inside the tube, obstacles keep clear of rings, scenery keeps clear of the track', () => {
  for (const biome of BIOME_IDS) {
    for (let seed = 1; seed <= 10; seed += 1) {
      const t = buildTrack(biome, seed);
      assert.ok(t.rings.length >= 12);
      for (const r of t.rings) assert.ok(Math.abs(r.x) <= TUBE.x - 2 && r.y >= TUBE.yMin && r.y <= TUBE.yMax);
      for (const o of t.obstacles) assert.ok(t.rings.every((r) => Math.abs(r.d - o.d) > 15), 'room to line up for the next ring');
      for (const p of t.props) {
        let min = Infinity;
        for (let k = 0; k < t.count; k += 3) min = Math.min(min, Math.hypot(t.pos[k * 3] - p.x, t.pos[k * 3 + 2] - p.z));
        assert.ok(min > 12, `${biome}/${seed}: ${p.kind} only ${min.toFixed(1)} m from the track`);
      }
    }
  }
});

test('obstacles: each one leaves a way through the tube', () => {
  const kinds: ObstacleKind[] = ['lantern', 'beam-high', 'beam-low', 'wall-left', 'wall-right'];
  for (const kind of kinds) {
    const o = { d: 0, kind, x: kind === 'lantern' ? 2 : 0, y: kind === 'lantern' ? 1 : 0 };
    let free = false;
    for (let x = -TUBE.x; x <= TUBE.x; x += 0.5) for (let y = TUBE.yMin; y <= TUBE.yMax; y += 0.5) if (!hits(o, x, y)) free = true;
    assert.ok(free, `${kind} blocks the whole tube`);
    assert.ok(hits(o, o.x, kind === 'beam-low' ? -1 : kind === 'beam-high' ? 3 : o.y), `${kind} must block something`);
  }
});

test('flight: steering help collects every ring and misses every obstacle', () => {
  let bumps = 0, ringsMissed = 0;
  for (const biome of BIOME_IDS) for (let seed = 1; seed <= 10; seed += 1) {
    const { t, f } = fly(biome, seed, 1, true);
    assert.ok(f.finished);
    bumps += f.bumps;
    ringsMissed += t.rings.length - f.rings;
  }
  assert.equal(bumps, 0);
  assert.equal(ringsMissed, 0);
});

test('flight: a lap takes about 30 to 70 seconds, and laps are counted', () => {
  const { t, f } = fly('garden-city', 5, 2, true);
  assert.equal(f.laps.length, 2);
  for (const lap of f.laps) assert.ok(lap > 25 && lap < 75, `lap ${lap.toFixed(1)} s`);
  assert.ok(f.d >= 2 * t.length);
});

test('flight: a bump only slows you down, and you still finish', () => {
  const t = buildTrack('coral-coast', 3);
  const f = startFlight(t, 1);
  let bumped = false;
  // Fly into everything: hold hard left and down.
  while (!f.finished) {
    const ev = stepFlight(t, f, { steerX: -1, steerY: -1, easy: false }, 1 / 60);
    if (ev.includes('bump')) { bumped = true; assert.ok(f.speed > 5, 'never stopped dead'); assert.ok(f.wobble > 0); }
  }
  assert.ok(bumped, 'this line hits something');
  assert.ok(f.finished);
});

test('flight: a head start puts you ahead and you finish sooner', () => {
  const plain = fly('garden-city', 9, 1, true).f;
  const ahead = fly('garden-city', 9, 1, true, HEAD_START).f;
  assert.ok(ahead.time < plain.time - 1);
});

test('awards: everyone gets at least one; ties go to both', () => {
  const a: RaceResult = { time: 80, best: 39, rings: 30, bumps: 0, top: 43 };
  const b: RaceResult = { time: 95, best: 46, rings: 22, bumps: 4, top: 40 };
  const [wa, wb] = awards(a, b);
  assert.equal(wa.length, 5);
  assert.deepEqual(wb.map((x) => x.title), ['Never gave up']);
  const [ta, tb] = awards(a, { ...a });
  assert.equal(ta.length, 5);
  assert.equal(tb.length, 5);
  const [, mixed] = awards(a, { ...b, rings: 31 });
  assert.deepEqual(mixed.map((x) => x.title), ['Ring collector']);
});

test('messages: well-formed ones read back; anything else is dropped', () => {
  const ok = (m: Parameters<typeof raceMsg>[0]) => assert.deepEqual(readRaceMsg(raceMsg(m)), m);
  ok({ kind: 'lobby', drone: 'comet', ready: true, gift: false });
  ok({ kind: 'setup', biome: 'sun-canyon', laps: 3, at: 1765000000000 });
  ok({ kind: 'go', race: 'abc123def456', biome: 'coral-coast', seed: 42, laps: 2, gifts: [true, false] });
  ok({ kind: 'pose', race: 'abc123def456', d: 1234.5, x: -3.2, y: 2, s: 31.4 });
  ok({ kind: 'done', race: 'abc123def456', result: { time: 81.2, best: 40.1, rings: 33, bumps: 1, top: 42.9 } });
  ok({ kind: 'leave' });
  const bad = [
    null, 'x', { type: RACE_MSG, v: 2, kind: 'leave' }, { type: 'other', v: 1, kind: 'leave' },
    raceMsg({ kind: 'lobby', drone: 'comet', ready: true, gift: false }) && { type: RACE_MSG, v: 1, kind: 'lobby', drone: 'tank', ready: true, gift: false },
    { type: RACE_MSG, v: 1, kind: 'setup', biome: 'moon', laps: 2, at: 1 },
    { type: RACE_MSG, v: 1, kind: 'setup', biome: 'sun-canyon', laps: 9, at: 1 },
    { type: RACE_MSG, v: 1, kind: 'go', race: 'x', biome: 'sun-canyon', seed: 1, laps: 1, gifts: [false, false] },
    { type: RACE_MSG, v: 1, kind: 'go', race: 'abc123def456', biome: 'sun-canyon', seed: -1, laps: 1, gifts: [false, false] },
    { type: RACE_MSG, v: 1, kind: 'go', race: 'abc123def456', biome: 'sun-canyon', seed: 1, laps: 1, gifts: [false] },
    { type: RACE_MSG, v: 1, kind: 'pose', race: 'abc123def456', d: 10, x: 99, y: 0, s: 30 },
    { type: RACE_MSG, v: 1, kind: 'pose', race: 'abc123def456', d: 10, x: 0, y: 0, s: Number.NaN },
    { type: RACE_MSG, v: 1, kind: 'done', race: 'abc123def456', result: { time: 'fast', best: 1, rings: 1, bumps: 0, top: 30 } },
    { type: RACE_MSG, v: 1, kind: 'boom' },
  ];
  for (const m of bad) assert.equal(readRaceMsg(m), null, JSON.stringify(m));
  assert.equal(new Set(DRONES.map((d) => d.id)).size, 6, 'six drones');
});
