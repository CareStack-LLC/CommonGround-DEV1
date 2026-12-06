import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_IDS, CRUISE, DRONES, HEAD_START, RACE_MSG, THROTTLE_RANGE, TUBE, assistBlend, awards, buildTrack, frameAt, hits, raceMsg, readRaceMsg, startFlight, stepFlight,
  type ControlMode, type Controls, type Flight, type ObstacleKind, type RaceResult, type Track,
} from '../race-core';

type Pilot = (t: Track, f: Flight) => Omit<Controls, 'mode'>;
const hands0: Pilot = () => ({ steerX: 0, steerY: 0 });
const fly = (biome: string, seed: number, laps: number, mode: ControlMode, headStart = 0, pilot: Pilot = hands0) => {
  const t = buildTrack(biome, seed);
  const f = startFlight(t, laps, headStart);
  let frames = 0;
  while (!f.finished && frames < 60 * 600) { stepFlight(t, f, { ...pilot(t, f), mode }, 1 / 60); frames += 1; }
  return { t, f };
};
/** A simple human-like pilot: steer at the next ring, like a child with a stick would. */
const ringChaser: Pilot = (t, f) => {
  const r = t.rings[(f.nextRing + t.rings.length) % t.rings.length];
  return { steerX: Math.max(-1, Math.min(1, (r.x - f.x) * 0.8)), steerY: Math.max(-1, Math.min(1, (r.y - f.y) * 0.8)) };
};
const steps = (t: Track, f: Flight, c: Controls, n: number) => { for (let i = 0; i < n; i += 1) stepFlight(t, f, c, 1 / 60); };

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
    const { t, f } = fly(biome, seed, 1, 'assist');
    assert.ok(f.finished);
    bumps += f.bumps;
    ringsMissed += t.rings.length - f.rings;
  }
  assert.equal(bumps, 0);
  assert.equal(ringsMissed, 0);
});

test('flight: a lap takes about 30 to 70 seconds, and laps are counted', () => {
  const { t, f } = fly('garden-city', 5, 2, 'assist');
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
    const ev = stepFlight(t, f, { steerX: -1, steerY: -1, mode: 'manual' }, 1 / 60);
    if (ev.includes('bump')) { bumped = true; assert.ok(f.speed > 5, 'never stopped dead'); assert.ok(f.wobble > 0); }
  }
  assert.ok(bumped, 'this line hits something');
  assert.ok(f.finished);
});

test('flight: a head start puts you ahead and you finish sooner', () => {
  const plain = fly('garden-city', 9, 1, 'assist').f;
  const ahead = fly('garden-city', 9, 1, 'assist', HEAD_START).f;
  assert.ok(ahead.time < plain.time - 1);
});

test("controls, assisted: the player's own steering always moves the drone", () => {
  // The help only fills in the room the player leaves.
  assert.equal(assistBlend(0, 0.7), 0.7);
  assert.equal(assistBlend(1, -1), 1);
  assert.equal(assistBlend(-1, 1), -1);
  assert.ok(assistBlend(0.5, -1) === 0, 'half a push against full help holds steady');
  assert.ok(assistBlend(0.6, -1) > 0, 'a firmer push wins');
  // In flight: holding right ends up on the right wall, help or no help.
  const t = buildTrack('garden-city', 4);
  const f = startFlight(t, 1);
  steps(t, f, { steerX: 1, steerY: 0, mode: 'assist' }, 90);
  assert.equal(f.x, TUBE.x);
  const g = startFlight(t, 1);
  steps(t, g, { steerX: 0, steerY: -1, mode: 'assist' }, 90);
  assert.equal(g.y, TUBE.yMin);
});

test('controls, assisted: the throttle is ignored, speed stays automatic', () => {
  const t = buildTrack('garden-city', 6);
  const a = startFlight(t, 1), b = startFlight(t, 1);
  steps(t, a, { steerX: 0, steerY: 0, mode: 'assist', throttle: 1 }, 120);
  steps(t, b, { steerX: 0, steerY: 0, mode: 'assist' }, 120);
  assert.equal(a.speed, b.speed);
  assert.equal(a.d, b.d);
});

test('controls, manual: no help; hands off the stick keeps the line', () => {
  const t = buildTrack('sun-canyon', 2);
  const f = startFlight(t, 1, 0, -2);
  steps(t, f, { steerX: 0, steerY: 0, mode: 'manual' }, 600);
  assert.equal(f.x, -2);
  assert.equal(f.y, 1);
  // Whereas assisted, with the same hands off, wanders off towards the rings.
  const g = startFlight(t, 1, 0, -2);
  steps(t, g, { steerX: 0, steerY: 0, mode: 'assist' }, 600);
  assert.ok(Math.abs(g.x + 2) > 0.5 || Math.abs(g.y - 1) > 0.5);
});

test('controls, manual: sharper handling than assisted', () => {
  const t = buildTrack('garden-city', 4);
  const m = startFlight(t, 1), a = startFlight(t, 1);
  steps(t, m, { steerX: 1, steerY: 0, mode: 'manual' }, 10);
  steps(t, a, { steerX: 1, steerY: 0, mode: 'assist' }, 10);
  assert.ok(m.x > a.x, `manual ${m.x.toFixed(2)} vs assisted ${a.x.toFixed(2)}`);
});

test('controls, manual: the throttle speeds up and slows down, within limits', () => {
  const t = buildTrack('coral-coast', 8);
  // Fly a straight line along the right edge of the tube, wide of the rings (so no boost).
  const fast = startFlight(t, 1, 0, TUBE.x), slow = startFlight(t, 1, 0, TUBE.x), cruise = startFlight(t, 1, 0, TUBE.x);
  steps(t, fast, { steerX: 0, steerY: 0, mode: 'manual', throttle: 1 }, 300);
  steps(t, slow, { steerX: 0, steerY: 0, mode: 'manual', throttle: -1 }, 300);
  steps(t, cruise, { steerX: 0, steerY: 0, mode: 'manual' }, 300);
  assert.equal(fast.rings + slow.rings + cruise.rings, 0, 'no ring boosts in this check');
  assert.ok(Math.abs(cruise.speed - CRUISE) < 0.01);
  assert.ok(Math.abs(fast.speed - CRUISE * (1 + THROTTLE_RANGE.fast)) < 0.01, `fast ${fast.speed}`);
  assert.ok(Math.abs(slow.speed - CRUISE * (1 - THROTTLE_RANGE.slow)) < 0.01, `slow ${slow.speed}`);
  assert.ok(fast.d > cruise.d && cruise.d > slow.d);
  // Silly values are clamped, never break the flight.
  const odd = startFlight(t, 1);
  steps(t, odd, { steerX: Number.NaN, steerY: 5, mode: 'manual', throttle: 99 }, 150);
  assert.ok(Number.isFinite(odd.x) && odd.y === TUBE.yMax && odd.speed <= CRUISE * (1 + THROTTLE_RANGE.fast) + 1e-9);
});

test('controls, manual: a player who steers for the rings collects them and finishes', () => {
  let rings = 0, total = 0;
  for (const biome of BIOME_IDS) for (let seed = 1; seed <= 5; seed += 1) {
    const { t, f } = fly(biome, seed, 1, 'manual', 0, ringChaser);
    assert.ok(f.finished);
    rings += f.rings;
    total += t.rings.length;
  }
  assert.ok(rings / total > 0.9, `${rings} of ${total} rings`);
  // Hands off in manual: the drone does not fly itself through the rings.
  const { t, f } = fly('garden-city', 3, 1, 'manual');
  assert.ok(f.finished);
  assert.ok(f.rings < t.rings.length / 2, `${f.rings} of ${t.rings.length} without steering`);
});

test('controls: either mode can be switched mid-race', () => {
  const t = buildTrack('garden-city', 11);
  const f = startFlight(t, 1);
  let frame = 0;
  while (!f.finished && frame < 60 * 600) {
    const mode: ControlMode = Math.floor(frame / 600) % 2 ? 'manual' : 'assist';
    stepFlight(t, f, { ...ringChaser(t, f), mode, throttle: mode === 'manual' ? 0.5 : 0 }, 1 / 60);
    frame += 1;
  }
  assert.ok(f.finished);
  assert.ok(f.rings > t.rings.length * 0.9);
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
  ok({ kind: 'lobby', drone: 'comet', ready: false, gift: true, mode: 'manual' });
  ok({ kind: 'lobby', drone: 'prism', ready: false, gift: false, mode: 'assist' });
  ok({ kind: 'setup', biome: 'sun-canyon', laps: 3, at: 1765000000000 });
  ok({ kind: 'go', race: 'abc123def456', biome: 'coral-coast', seed: 42, laps: 2, gifts: [true, false] });
  ok({ kind: 'pose', race: 'abc123def456', d: 1234.5, x: -3.2, y: 2, s: 31.4 });
  ok({ kind: 'done', race: 'abc123def456', result: { time: 81.2, best: 40.1, rings: 33, bumps: 1, top: 42.9 } });
  ok({ kind: 'leave' });
  const bad = [
    null, 'x', { type: RACE_MSG, v: 2, kind: 'leave' }, { type: 'other', v: 1, kind: 'leave' },
    raceMsg({ kind: 'lobby', drone: 'comet', ready: true, gift: false }) && { type: RACE_MSG, v: 1, kind: 'lobby', drone: 'tank', ready: true, gift: false },
    { type: RACE_MSG, v: 1, kind: 'lobby', drone: 'comet', ready: true, gift: false, mode: 'autopilot' },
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
