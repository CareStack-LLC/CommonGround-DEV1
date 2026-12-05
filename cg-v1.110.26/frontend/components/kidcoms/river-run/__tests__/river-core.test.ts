import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANES, LEVEL_IDS, MAX_LAG, RIVER_MSG, START_CLEAR, act, bumps, chunkItems, decideDelivery, itemsBetween, laneNow, levelOf,
  readRiverMsg, riverMsg, startRunner, steer, stepRunner,
  type Item, type Level, type RiverMsg, type Runner, type RunEvent, type Who,
} from '../river-core';

test('the river: same seed, same river; nothing at the start; sorted', () => {
  for (const level of LEVEL_IDS) {
    const a = itemsBetween(7, level, 0, 2000), b = itemsBetween(7, level, 0, 2000);
    assert.deepEqual(a, b);
    assert.ok(a.every((it) => it.z >= START_CLEAR), 'clear start');
    for (let i = 1; i < a.length; i += 1) assert.ok(a[i - 1].z <= a[i].z);
    assert.equal(new Set(a.map((i) => i.id)).size, a.length, 'unique ids');
  }
  assert.notDeepEqual(itemsBetween(7, 'k2', 0, 800), itemsBetween(8, 'k2', 0, 800));
});

test('a lane is always open: never two obstacles in a layer side by side', () => {
  for (const level of LEVEL_IDS) for (let seed = 1; seed < 30; seed += 1) {
    const obs = itemsBetween(seed, level, 0, 3000).filter((i) => ['log', 'rock', 'gull'].includes(i.kind));
    for (let i = 0; i < obs.length; i += 1) for (let j = i + 1; j < obs.length && obs[j].z - obs[i].z < 7; j += 1) {
      assert.notEqual(obs[i].layer, obs[j].layer, `${level}/${seed}: two ${obs[i].layer} obstacles at ${obs[i].z.toFixed(1)}`);
    }
  }
});

test('there are enough letters for the post bag, in both layers, and houses to take them', () => {
  for (const level of LEVEL_IDS) {
    const spec = levelOf(level);
    const span = Math.max(1200, spec.bag * 40);
    const items = itemsBetween(3, level, 0, span);
    const water = items.filter((i) => i.kind === 'letter' && i.layer === 'water').length;
    const sky = items.filter((i) => i.kind === 'letter' && i.layer === 'sky').length;
    assert.ok(water > spec.bag / 2 && sky > spec.bag / 2, `${level}: ${water} water, ${sky} sky`);
    assert.ok(items.filter((i) => i.kind === 'house').length >= 5);
    assert.equal(items.some((i) => i.kind === 'bridge'), spec.bridges);
  }
});

const drive = (who: Who, level: Level, seed: number, seconds: number, brain: (r: Runner, ahead: Item[]) => void) => {
  const r = startRunner(who);
  const taken = new Set<number>();
  const ev: RunEvent[] = [];
  const speed = levelOf(level).speed;
  for (let t = 0; t < seconds; t += 1 / 60) {
    brain(r, itemsBetween(seed, level, r.d, r.d + 8));
    ev.push(...stepRunner(r, seed, level, t * speed, 1 / 60, taken, null));
  }
  return { r, ev };
};

test('a careful player dodges everything; a sleepy one bumps but always carries on', () => {
  for (const who of ['milo', 'pico'] as Who[]) {
    const careful = drive(who, 'k2', 11, 60, (r, ahead) => {
      for (const it of ahead) {
        if (bumps(it, r) && it.z - r.d < 3) act(r, 'k2');
        if (it.lane === r.lane && ['rock'].includes(it.kind) && it.layer === (who === 'milo' ? 'water' : 'sky')) steer(r, r.lane === 2 ? -1 : 1);
        if (it.lane === r.lane && it.kind === 'gull' && who === 'pico' && it.z - r.d > 3) steer(r, r.lane === 2 ? -1 : 1);
      }
    });
    const sleepy = drive(who, 'k2', 11, 60, () => {});
    assert.ok(sleepy.r.bumps > careful.r.bumps, `${who}: ${sleepy.r.bumps} vs ${careful.r.bumps}`);
    assert.ok(sleepy.r.lag <= MAX_LAG);
    assert.ok(sleepy.r.d > 60 * 8.5 - MAX_LAG - 1, 'still going down the river');
  }
});

test('Milo only grabs water letters, Pico only sky letters; a letter is grabbed once', () => {
  const milo = drive('milo', 'prek', 5, 120, (r, ahead) => { const l = ahead.find((i) => i.kind === 'letter' && i.layer === 'water'); if (l) r.lane = l.lane; });
  const pico = drive('pico', 'prek', 5, 120, (r, ahead) => { const l = ahead.find((i) => i.kind === 'letter' && i.layer === 'sky'); if (l) r.lane = l.lane; });
  const all = itemsBetween(5, 'prek', 0, 1e4);
  const kind = (id: number) => all.find((i) => i.id === id)!;
  const mg = milo.ev.filter((e) => e.kind === 'grab').map((e) => kind(e.item));
  const pg = pico.ev.filter((e) => e.kind === 'grab').map((e) => kind(e.item));
  assert.ok(mg.length > 10 && pg.length > 10, `${mg.length} / ${pg.length}`);
  assert.ok(mg.every((i) => i.layer === 'water') && pg.every((i) => i.layer === 'sky'));
  assert.equal(new Set(mg.map((i) => i.id)).size, mg.length);
});

test('houses: one door event each, true only in the window lane', () => {
  const { ev } = drive('milo', 'k2', 9, 90, (r, ahead) => { const h = ahead.find((i) => i.kind === 'house'); if (h) r.lane = h.lanes![0]; });
  const doors = ev.filter((e): e is Extract<RunEvent, { kind: 'door' }> => e.kind === 'door');
  assert.ok(doors.length >= 3);
  assert.equal(new Set(doors.map((d) => d.item)).size, doors.length);
  assert.ok(doors.every((d) => d.inLane));
  const pre = chunkItems(9, 'prek', 8).find((i) => i.kind === 'house')!;
  assert.equal(pre.lanes!.length, 2, 'Pre-K windows are two lanes wide');
});

test('swooping and jumping', () => {
  const r = startRunner('pico');
  const bridge: Item = { id: 1, z: 10, kind: 'bridge', layer: 'sky', lane: -1, look: 0 };
  assert.ok(bumps(bridge, r));
  assert.ok(act(r, 'k2'));
  assert.ok(!bumps(bridge, r));
  assert.ok(!act(startRunner('milo'), 'prek'), 'no jumping in Pre-K');
  const m = startRunner('milo');
  assert.ok(!bumps(bridge, m), 'Milo swims under bridges');
  const log: Item = { id: 2, z: 10, kind: 'log', layer: 'water', lane: 1, look: 0 };
  assert.ok(bumps(log, m)); act(m, 'k2'); assert.ok(!bumps(log, m));
  steer(m, -1); steer(m, -1); steer(m, -1);
  assert.equal(m.lane, 0);
  assert.equal(laneNow(m), 1, 'still gliding across');
});

test('pulling level: beside your partner you catch up much faster', () => {
  const alone = startRunner('milo'), helped = startRunner('pico');
  alone.lag = helped.lag = 10;
  alone.d = helped.d = 90; alone.far = helped.far = 90;
  const taken = new Set<number>();
  for (let t = 0; t < 2; t += 1 / 60) {
    stepRunner(alone, 1, 'prek', 100 + t * 6, 1 / 60, taken, null);
    stepRunner(helped, 1, 'prek', 100 + t * 6, 1 / 60, taken, { lane: 1, d: 100 + t * 6 });
  }
  assert.ok(helped.lag < alone.lag - 4, `${helped.lag} vs ${alone.lag}`);
  assert.ok(helped.pulled > 1);
});

test('deliveries need both of you at the window', () => {
  assert.deepEqual(decideDelivery({ inLane: true, held: 2 }, { inLane: true, held: 3 }, false), { ok: true, took: [2, 3] });
  assert.deepEqual(decideDelivery({ inLane: true, held: 2 }, { inLane: false, held: 3 }, false), { ok: false, took: [0, 0] });
  assert.deepEqual(decideDelivery({ inLane: true, held: 0 }, { inLane: true, held: 0 }, false), { ok: false, took: [0, 0] });
  assert.deepEqual(decideDelivery({ inLane: true, held: 4 }, null, true), { ok: true, took: [4, 0] });
});

test('messages: well-formed ones round-trip, anything odd is dropped', () => {
  const ok = [
    { kind: 'lobby', ready: false },
    { kind: 'setup', level: 'g36', milo: 1, at: 1712345678901 },
    { kind: 'go', game: 'abcDEF123', level: 'prek', milo: 0, seed: 77 },
    { kind: 'me', game: 'abcDEF123', d: 123.4, x: -2.4, lane: 0, act: true, held: 3, grabbed: 7, wobble: false },
    { kind: 'grab', game: 'abcDEF123', item: 645 },
    { kind: 'door', game: 'abcDEF123', house: 512, inLane: true, held: 2 },
    { kind: 'deliver', game: 'abcDEF123', house: 512, ok: true, took: [2, 1], total: 9 },
    { kind: 'leave' },
  ] as RiverMsg[];
  for (const m of ok) {
    const wire = JSON.parse(JSON.stringify(riverMsg(m)));
    assert.equal(wire.type, RIVER_MSG);
    assert.deepEqual(readRiverMsg(wire), m);
  }
  const bad = [
    null, [], { type: RIVER_MSG, v: 2, kind: 'leave' },
    { type: RIVER_MSG, v: 1, kind: 'setup', level: 'expert', milo: 0, at: 1 },
    { type: RIVER_MSG, v: 1, kind: 'me', game: 'abcDEF123', d: 1, x: 0, lane: LANES, act: false, held: 0, grabbed: 0, wobble: false },
    { type: RIVER_MSG, v: 1, kind: 'me', game: 'abcDEF123', d: NaN, x: 0, lane: 1, act: false, held: 0, grabbed: 0, wobble: false },
    { type: RIVER_MSG, v: 1, kind: 'deliver', game: 'abcDEF123', house: 1, ok: true, took: [1], total: 1 },
    { type: RIVER_MSG, v: 1, kind: 'grab', game: 'x', item: 1 },
  ];
  for (const m of bad) assert.equal(readRiverMsg(m), null, JSON.stringify(m));
});
