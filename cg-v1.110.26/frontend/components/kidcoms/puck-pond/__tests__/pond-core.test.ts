import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SPEED, MAX_SPEED_HELP, POND, POND_TIP, PUCK_MSG, PUCK_R, ROCKET_SPEED, SNOWMAN_R, WIDE_MOUTH, acceptPuck, rng, shotOf, snowmenSpots, tokenSpot, clampPaddle, crossed, fishAt, fishPaths, fishTouched,
  inside, matchOver, paddleRFor, puckMsg, readPuckMsg, scores, speedFor, stepPuck,
  type Paddle, type Puck, type PuckEvent, type PuckMsg, type Role,
} from '../pond-core';

const run = (p: Puck, seconds: number, open: [boolean, boolean] = [true, true], paddle: Paddle | null = null) => {
  const ev: PuckEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 240) {
    ev.push(...stepPuck(p, 1 / 240, { paddle, maxSpeed: MAX_SPEED, open }));
    if (ev.some((e) => e.kind === 'goal')) break;
  }
  return ev;
};

test('the stone never leaves a closed pond, whatever it is thrown at', () => {
  for (let i = 0; i < 200; i += 1) {
    const a = (i / 200) * Math.PI * 2;
    const p: Puck = { x: Math.sin(i) * 0.5, y: Math.cos(i * 1.7) * 0.8, vx: Math.cos(a) * MAX_SPEED, vy: Math.sin(a) * MAX_SPEED };
    for (let k = 0; k < 2400; k += 1) {
      const ev = stepPuck(p, 1 / 240, { maxSpeed: MAX_SPEED, open: [false, false] });
      assert.ok(!ev.some((e) => e.kind === 'goal'), 'no goals when the mouths are closed');
      assert.ok(inside(p.x, p.y, PUCK_R - 1e-6), `left the pond at ${p.x.toFixed(3)},${p.y.toFixed(3)}`);
    }
  }
});

test('straight down the middle is a goal in that end; off-centre bounces off the rim', () => {
  const down: Puck = { x: 0, y: 0, vx: 0, vy: 2.5 };
  const ev = run(down, 3);
  assert.deepEqual(ev.find((e) => e.kind === 'goal'), { kind: 'goal', end: 0 }, 'y > 0 is the host end');
  const up: Puck = { x: 0.05, y: 0, vx: 0, vy: -2.5 };
  assert.deepEqual(run(up, 3).find((e) => e.kind === 'goal'), { kind: 'goal', end: 1 });
  const wide: Puck = { x: 0.75, y: 0, vx: 0, vy: 2.5 };
  const evWide = run(wide, 0.6);
  assert.ok(!evWide.some((e) => e.kind === 'goal'));
  assert.ok(evWide.some((e) => e.kind === 'wall'), 'hits the curved end');
});

test('friction slows the stone, and it settles', () => {
  const p: Puck = { x: 0, y: 0, vx: 1, vy: 0.3 };
  run(p, 20, [false, false]);
  assert.ok(Math.hypot(p.vx, p.vy) < 0.01);
});

test('a paddle swing sends the stone away, no faster than the cap', () => {
  const p: Puck = { x: 0, y: 0.5, vx: 0, vy: 0 };
  const paddle: Paddle = { x: 0, y: 0.5 + PUCK_R + 0.14, vx: 0, vy: -8, r: 0.15 };
  const ev = stepPuck(p, 1 / 240, { paddle, maxSpeed: MAX_SPEED, open: [true, true] });
  assert.ok(ev.some((e) => e.kind === 'hit'));
  assert.ok(p.vy < -1, 'heads up the pond');
  assert.ok(Math.hypot(p.vx, p.vy) <= MAX_SPEED + 1e-9);
  const slow: Puck = { x: 0, y: 0.5, vx: 0, vy: 0 };
  stepPuck(slow, 1 / 240, { paddle: { ...paddle }, maxSpeed: MAX_SPEED_HELP, open: [true, true] });
  assert.ok(Math.hypot(slow.vx, slow.vy) <= MAX_SPEED_HELP + 1e-9);
});

test('paddles stay on their own half and inside the rim', () => {
  for (const role of [0, 1] as Role[]) {
    for (let i = 0; i < 300; i += 1) {
      const r = paddleRFor(role, i % 2 ? role : null);
      const [x, y] = clampPaddle(role, Math.sin(i) * 3, Math.cos(i * 0.7) * 4, r);
      assert.ok(inside(x, y, r - 1e-9), 'inside');
      assert.ok(role === 0 ? y > 0 : y < 0, 'own half');
    }
  }
});

test('help: slower stone on the helped half, wider paddle for the helped player', () => {
  assert.equal(speedFor(1, 1), MAX_SPEED_HELP);
  assert.equal(speedFor(0, 1), MAX_SPEED);
  assert.equal(speedFor(0, null), MAX_SPEED);
  assert.ok(paddleRFor(1, 1) > paddleRFor(0, 1));
});

test('ownership: newer hand-overs win, old ones and echoes are ignored', () => {
  assert.ok(acceptPuck({ hand: 3, owner: 1 }, 0, { hand: 3, owner: 1 }), 'owner keeps reporting');
  assert.ok(acceptPuck({ hand: 3, owner: 1 }, 0, { hand: 4, owner: 0 }), 'handed to me');
  assert.ok(!acceptPuck({ hand: 4, owner: 0 }, 0, { hand: 3, owner: 1 }), 'old');
  assert.ok(!acceptPuck({ hand: 4, owner: 0 }, 0, { hand: 4, owner: 0 }), 'echo of the hand I hold');
  assert.ok(crossed(0, { x: 0, y: -0.01, vx: 0, vy: -1 }));
  assert.ok(!crossed(1, { x: 0, y: -0.01, vx: 0, vy: -1 }));
});

test('a shared stone: two simulated devices, 300 ms apart, agree on every goal', () => {
  // Each device steps only while it owns the stone and passes it on at the middle line.
  type Dev = { role: Role; own: boolean; hand: number; p: Puck; against: number };
  const devs: Dev[] = [
    { role: 0, own: true, hand: 0, p: { x: 0.1, y: 0.4, vx: 0.4, vy: -2.6 }, against: 0 },
    { role: 1, own: false, hand: 0, p: { x: 0, y: 0, vx: 0, vy: 0 }, against: 0 },
  ];
  const queue: { at: number; to: Role; m: { hand: number; owner: Role; p: Puck } }[] = [];
  const dt = 1 / 120, delay = 0.3;
  let t = 0, owners = 0;
  for (; t < 60; t += dt) {
    for (const q of queue.filter((q) => q.at <= t)) {
      const d = devs[q.to];
      if (acceptPuck({ hand: d.hand, owner: d.own ? d.role : ((1 - d.role) as Role) }, d.role, q.m)) {
        d.hand = q.m.hand; d.own = q.m.owner === d.role; d.p = { ...q.m.p };
      }
    }
    queue.splice(0, queue.length, ...queue.filter((q) => q.at > t));
    for (const d of devs) {
      if (!d.own) continue;
      // A defender that always stands in front of its own goal, swinging up the pond.
      const s = d.role === 0 ? 1 : -1;
      const pad: Paddle = { x: Math.max(-0.5, Math.min(0.5, d.p.x)), y: s * (POND_TIP - 0.35), vx: 0, vy: -s * 2.5, r: 0.15 };
      const ev = stepPuck(d.p, dt, { paddle: pad, maxSpeed: MAX_SPEED, open: [true, true] });
      if (ev.some((e) => e.kind === 'goal')) {
        d.against += 1;
        d.hand += 1;
        d.p = { x: 0, y: s * 0.42, vx: 0.3, vy: -s * 2, };
        queue.push({ at: t + delay, to: (1 - d.role) as Role, m: { hand: d.hand, owner: d.role, p: { ...d.p } } });
      } else if (crossed(d.role, d.p)) {
        d.own = false; d.hand += 1; owners += 1;
        queue.push({ at: t + delay, to: (1 - d.role) as Role, m: { hand: d.hand, owner: (1 - d.role) as Role, p: { ...d.p } } });
      }
    }
    const nOwners = devs.filter((d) => d.own).length;
    assert.ok(nOwners <= 1, 'never two owners at once');
  }
  assert.ok(owners > 5, `the stone crossed ${owners} times`);
  assert.equal(devs[0].hand, devs[1].hand, 'both devices end on the same hand-over');
});

test('scores and the end of a match', () => {
  assert.deepEqual(scores(2, 4), [4, 2], 'goals let in by the guest are the host\'s goals');
  assert.equal(matchOver([5, 3]), 0);
  assert.equal(matchOver([2, 5]), 1);
  assert.equal(matchOver([4, 4]), null);
});

test('fish: same seed, same paths; always under the ice, away from the holes', () => {
  const a = fishPaths(42), b = fishPaths(42);
  assert.deepEqual(a, b);
  for (const f of a) {
    for (let t = 0; t < 200; t += 0.5) {
      const p = fishAt(f, t);
      assert.ok(inside(p.x, p.y, 0.05), 'inside the pond');
    }
  }
  const at = fishAt(a[0], 10);
  assert.deepEqual(fishTouched(a, 10, { x: at.x, y: at.y, vx: 0, vy: 0 }).includes(0), true);
});

test('messages: well-formed ones round-trip, anything odd is dropped', () => {
  const ok = [
    { kind: 'lobby', ready: true },
    { kind: 'setup', mode: 'keep', help: 1, at: 1712345678901 },
    { kind: 'setup', mode: 'match', help: null, at: 1 },
    { kind: 'go', game: 'abcDEF123', mode: 'match', help: null, seed: 99, serve: 1 },
    { kind: 'pad', game: 'abcDEF123', x: 0.2, y: -1.1, against: 2, fed: 0 },
    { kind: 'puck', game: 'abcDEF123', hand: 7, owner: 0, x: 0.1, y: 0.2, vx: -1.5, vy: 2, by: 1 },
    { kind: 'puck', game: 'abcDEF123', hand: 8, owner: 1, x: 0.1, y: -0.2, vx: 0, vy: 0, by: null },
    { kind: 'goal', game: 'abcDEF123', against: 3, shot: 'bank' },
    { kind: 'spawn', game: 'abcDEF123', id: 4, what: 'snowmen', x: 0.3, y: 0.5 },
    { kind: 'power', game: 'abcDEF123', id: 4, what: 'double', to: 0 },
    { kind: 'fed', game: 'abcDEF123', fish: 4, fed: 6 },
    { kind: 'leave' },
  ] as PuckMsg[];
  for (const m of ok) {
    const wire = JSON.parse(JSON.stringify(puckMsg(m)));
    assert.equal(wire.type, PUCK_MSG);
    assert.deepEqual(readPuckMsg(wire), m);
  }
  const bad = [
    null, 'x', { type: PUCK_MSG, v: 2, kind: 'leave' }, { type: 'cg-race', v: 1, kind: 'leave' },
    { type: PUCK_MSG, v: 1, kind: 'setup', mode: 'hockey', help: null, at: 1 },
    { type: PUCK_MSG, v: 1, kind: 'setup', mode: 'match', help: 2, at: 1 },
    { type: PUCK_MSG, v: 1, kind: 'go', game: 'no spaces!', mode: 'match', help: null, seed: 1, serve: 0 },
    { type: PUCK_MSG, v: 1, kind: 'pad', game: 'abcDEF123', x: 9, y: 0, against: 0, fed: 0 },
    { type: PUCK_MSG, v: 1, kind: 'puck', game: 'abcDEF123', hand: 1.5, owner: 0, x: 0, y: 0, vx: 0, vy: 0 },
    { type: PUCK_MSG, v: 1, kind: 'puck', game: 'abcDEF123', hand: 1, owner: 0, x: 0, y: 0, vx: Infinity, vy: 0 },
    { type: PUCK_MSG, v: 1, kind: 'fed', game: 'abcDEF123', fish: 9, fed: 1 },
    { type: PUCK_MSG, v: 1, kind: 'goal', game: 'abcDEF123', against: 1, shot: 'slapshot' },
    { type: PUCK_MSG, v: 1, kind: 'puck', game: 'abcDEF123', hand: 1, owner: 0, x: 0, y: 0, vx: 0, vy: 0, by: 2 },
    { type: PUCK_MSG, v: 1, kind: 'spawn', game: 'abcDEF123', id: 1, what: 'rocket', x: 0, y: 0 },
    { type: PUCK_MSG, v: 1, kind: 'power', game: 'abcDEF123', id: 1, what: 'snowmen', to: 0 },
    { type: PUCK_MSG, v: 1, kind: 'dance' },
  ];
  for (const m of bad) assert.equal(readPuckMsg(m), null, JSON.stringify(m));
  assert.ok(POND.mouth < POND.R);
});

test('snowmen bounce the stone, and never trap it', () => {
  const p: Puck = { x: 0, y: -0.3, vx: 0, vy: 1.5 };
  const bumpers = [{ x: 0, y: 0.3, r: SNOWMAN_R }];
  let bounced = false;
  for (let t = 0; t < 0.6; t += 1 / 240) {
    if (stepPuck(p, 1 / 240, { maxSpeed: MAX_SPEED, open: [false, false], bumpers }).some((e) => e.kind === 'bumper')) bounced = true;
    assert.ok(Math.hypot(p.x - 0, p.y - 0.3) >= SNOWMAN_R + PUCK_R - 1e-6, 'never inside a snowman');
  }
  assert.ok(bounced && p.vy < 0, 'sent back up the pond');
  const slow: Puck = { x: 0, y: 0.3 - SNOWMAN_R - PUCK_R + 0.01, vx: 0, vy: 0.05 };
  stepPuck(slow, 1 / 240, { maxSpeed: MAX_SPEED, open: [false, false], bumpers });
  assert.ok(Math.hypot(slow.vx, slow.vy) > 0.5, 'a slow stone gets a nudge');
});

test('a wide goal lets in a shot that would hit the post; a shield closes the goal', () => {
  const shot = (mouths: [number, number], open: [boolean, boolean]) => {
    const p: Puck = { x: 0.42, y: 0, vx: 0, vy: 2.5 };
    for (let t = 0; t < 2; t += 1 / 240) if (stepPuck(p, 1 / 240, { maxSpeed: MAX_SPEED, open, mouths }).some((e) => e.kind === 'goal')) return true;
    return false;
  };
  assert.equal(shot([POND.mouth, POND.mouth], [true, true]), false);
  assert.equal(shot([WIDE_MOUTH, POND.mouth], [true, true]), true);
  assert.equal(shot([WIDE_MOUTH, POND.mouth], [false, true]), false);
});

test('power-ups land on the ice, clear of the middle; snowmen come in mirrored pairs', () => {
  const r = rng(7);
  for (let i = 0; i < 200; i += 1) {
    const [x, y] = tokenSpot(r);
    assert.ok(inside(x, y, 0.3) && Math.abs(y) > 0.2);
    const [a, b] = snowmenSpots(r);
    assert.deepEqual([a.x, a.y], [-b.x, -b.y]);
    assert.ok(inside(a.x, a.y, a.r + PUCK_R * 2) && a.y > 0.2);
  }
});

test('shots: fast is a rocket, off the wall is a bank shot', () => {
  assert.equal(shotOf(ROCKET_SPEED + 0.1, 0), 'rocket');
  assert.equal(shotOf(1.2, 2), 'bank');
  assert.equal(shotOf(1.2, 0), 'plain');
});
