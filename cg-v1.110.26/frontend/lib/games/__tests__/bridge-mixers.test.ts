import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BB_LEVELS, BB_SPEC, E, N, S, W, bridgeBuilder, buildLayout, pathAcross, sidesOf, type BBState } from '../bridge-builder';
import {
  CLOSE_ENOUGH, CM_LEVELS, MATCH_PAINTS, MIX_PAINTS, PAINTINGS, buildRound, closeness, colourMixers, potColour, type CMState, type Pot,
} from '../colour-mixers';
import { GAMES } from '../index';

// ── Bridge Builder ───────────────────────────────────────────────────────

test('bridge builder: tile sides turn clockwise', () => {
  assert.equal(sidesOf('straight', 0), N | S);
  assert.equal(sidesOf('straight', 1), E | W);
  assert.equal(sidesOf('corner', 0), N | E);
  assert.equal(sidesOf('corner', 1), E | S);
  assert.equal(sidesOf('corner', 3), W | N);
  assert.equal(sidesOf('tee', 2), S | W | N);
  assert.equal(sidesOf('corner', 4), sidesOf('corner', 0));
});

test('bridge builder: every level can be solved, with the tiles split between both players', () => {
  for (const level of BB_LEVELS) {
    const spec = BB_SPEC[level];
    for (let seed = 1; seed <= 300; seed += 1) {
      const l = buildLayout(level, seed);
      assert.ok(l.solution.length >= spec.minPath && l.solution.length <= spec.maxPath, `${level}/${seed}: path ${l.solution.length}`);
      assert.equal(l.tiles.length, l.solution.length + spec.extras);
      const counts = [0, 0];
      l.tiles.forEach((t) => { counts[t.owner] += 1; });
      assert.ok(Math.abs(counts[0] - counts[1]) <= 1, 'tiles shared out evenly');
      assert.ok(l.solution.every((st) => !l.rocks.includes(st.cell)), 'no rock on the path');
      const rot = l.startRot.slice(), at = l.tiles.map(() => -1);
      assert.equal(pathAcross(l, rot, at), null, 'not solved at the start');
      for (const st of l.solution) { rot[st.tile] = st.rot; at[st.tile] = st.cell; }
      assert.ok(pathAcross(l, rot, at), `${level}/${seed}: the solution must join the banks`);
    }
  }
});

test('bridge builder: the same seed gives the same river on every device', () => {
  assert.deepEqual(buildLayout('big', 42), buildLayout('big', 42));
  assert.notDeepEqual(buildLayout('big', 42).solution, buildLayout('big', 43).solution);
});

test('bridge builder: only your own tiles from your hand; anyone turns or lifts tiles on the river', () => {
  const g = bridgeBuilder;
  let s: BBState = g.applyMove(g.init(1), { kind: 'new', level: 'middle', seed: 7 }, 0)!;
  const l = buildLayout('middle', 7);
  const mine = l.tiles.findIndex((t) => t.owner === 0);
  const theirs = l.tiles.findIndex((t) => t.owner === 1);
  const freeCell = Array.from({ length: l.n * l.n }, (_, c) => c).find((c) => !l.rocks.includes(c))!;
  assert.equal(g.applyMove(s, { kind: 'place', tile: theirs, cell: freeCell }, 0), null, "not my tile");
  assert.equal(g.applyMove(s, { kind: 'turn', tile: theirs }, 0), null, "can't turn their tile in their hand");
  if (l.rocks.length) assert.equal(g.applyMove(s, { kind: 'place', tile: mine, cell: l.rocks[0] }, 0), null, 'not on a rock');
  s = g.applyMove(s, { kind: 'place', tile: mine, cell: freeCell }, 0)!;
  assert.equal(s.at[mine], freeCell);
  assert.equal(g.applyMove(s, { kind: 'place', tile: theirs, cell: freeCell }, 1), null, 'spot taken');
  const r0 = s.rot[mine];
  s = g.applyMove(s, { kind: 'turn', tile: mine }, 1)!;
  assert.equal(s.rot[mine], (r0 + 1) % 4, 'the other player can turn it on the river');
  s = g.applyMove(s, { kind: 'lift', tile: mine }, 1)!;
  assert.equal(s.at[mine], -1);
  assert.equal(g.applyMove(s, { kind: 'lift', tile: mine }, 1), null);
  assert.equal(g.applyMove(s, { kind: 'turn', tile: 99 }, 0), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s, { kind: 'new', level: 'ocean', seed: 1 } as any, 0), null);
});

test('bridge builder: playing the solution finishes it together, then the river is still', () => {
  const g = bridgeBuilder;
  let s: BBState = g.applyMove(g.init(1), { kind: 'new', level: 'big', seed: 11 }, 1)!;
  const l = buildLayout('big', 11);
  for (const st of l.solution) {
    const owner = l.tiles[st.tile].owner;
    s = g.applyMove(s, { kind: 'place', tile: st.tile, cell: st.cell }, owner)!;
    while (s.rot[st.tile] !== st.rot && s.outcome === null) s = g.applyMove(s, { kind: 'turn', tile: st.tile }, owner)!;
  }
  assert.equal(s.outcome, 'draw');
  assert.equal(g.applyMove(s, { kind: 'turn', tile: l.solution[0].tile }, 0), null);
  assert.ok(JSON.stringify(s).length < 400, 'well under the 4 KB message limit');
});

// ── Colour Mixers ────────────────────────────────────────────────────────

test('colour mixers: paint mixes like paint', () => {
  const hue = (p: Pot) => { const [r, g, b] = potColour(p); return { r, g, b }; };
  const orange = hue([1, 1, 0, 0]);
  assert.ok(orange.r > 200 && orange.g > 90 && orange.g < 170 && orange.b < 60, 'red + yellow = orange');
  const green = hue([0, 1, 1, 0]);
  assert.ok(green.g > green.r && green.g > green.b, 'yellow + blue = green');
  const purple = hue([1, 0, 1, 0]);
  assert.ok(purple.b > purple.g && purple.r > purple.g, 'red + blue = purple');
  const pink = hue([1, 0, 0, 1]);
  assert.ok(pink.r > 230 && pink.g > 120, 'red + white = pink');
  assert.deepEqual(potColour([0, 0, 0, 0]), [255, 255, 255]);
  assert.deepEqual(potColour([2, 2, 0, 0]), potColour([1, 1, 0, 0]), 'same amounts, same colour');
  assert.equal(closeness([10, 20, 30], [10, 20, 30]), 1);
  assert.ok(closeness([255, 0, 0], [0, 0, 255]) < 0.5);
});

test('colour mixers: every paint has its own shape (for colour-blind players)', () => {
  for (const set of [MATCH_PAINTS, MIX_PAINTS]) assert.equal(new Set(set.map((p) => p.shape)).size, set.length);
});

test('colour mixers: rounds need both players, and every target can be made', () => {
  for (const level of CM_LEVELS) {
    for (let painting = 0; painting < PAINTINGS.length; painting += 1) {
      for (let seed = 1; seed <= 60; seed += 1) {
        const r = buildRound(level, painting, seed);
        assert.equal(r.targets.length, PAINTINGS[painting].patches.length);
        assert.equal(new Set([...r.hands[0], ...r.hands[1]]).size, level === 'match' ? 6 : level === 'mix' ? 3 : 4);
        if (level === 'match') {
          const owners = new Set(r.targets.map((t) => (r.hands[0].includes(t.paint!) ? 0 : 1)));
          assert.equal(owners.size, 2, 'both people paint');
        } else {
          for (const t of r.targets) {
            const held = [...r.hands[0], ...r.hands[1]];
            MIX_PAINTS.forEach((p, i) => { if (t.recipe![i] > 0) assert.ok(held.includes(p.id), `${p.id} needed but nobody has it`); });
            assert.ok(closeness(potColour(t.recipe!), t.rgb) >= CLOSE_ENOUGH[level as 'mix' | 'shade']);
          }
        }
      }
    }
  }
});

test('colour mixers: Match fills a patch with the right colour only', () => {
  const g = colourMixers;
  let s: CMState = g.applyMove(g.init(1), { kind: 'new', level: 'match', painting: 0, seed: 3 }, 0)!;
  const r = buildRound('match', 0, 3);
  const need = r.targets[0].paint!;
  const holder = r.hands[0].includes(need) ? 0 : 1;
  const wrong = r.hands[holder].find((id) => id !== need)!;
  assert.equal(g.applyMove(s, { kind: 'drop', paint: need }, holder), null, 'pick a patch first');
  s = g.applyMove(s, { kind: 'select', patch: 0 }, 0)!;
  assert.equal(g.applyMove(s, { kind: 'drop', paint: need }, (1 - holder) as 0 | 1), null, "can't use paint you don't have");
  assert.equal(g.applyMove(s, { kind: 'drop', paint: wrong }, holder), null, 'wrong colour does nothing');
  s = g.applyMove(s, { kind: 'drop', paint: need }, holder)!;
  assert.equal(s.filled[0], holder);
  assert.equal(s.sel, null);
  assert.equal(g.applyMove(s, { kind: 'select', patch: 0 }, 0), null, 'already painted');
});

test('colour mixers: Mix and Shade fill from the shared pot when it is close enough', () => {
  for (const level of ['mix', 'shade'] as const) {
    const g = colourMixers;
    let s: CMState = g.applyMove(g.init(1), { kind: 'new', level, painting: 2, seed: 5 }, 0)!;
    const r = buildRound(level, 2, 5);
    for (let p = 0; p < r.targets.length; p += 1) {
      s = g.applyMove(s, { kind: 'select', patch: p }, 1)!;
      assert.equal(g.applyMove(s, { kind: 'paint' }, 0), null, 'empty pot');
      const recipe = r.targets[p].recipe!;
      MIX_PAINTS.forEach((paint, i) => {
        const who = r.hands[0].includes(paint.id) ? 0 : 1;
        for (let k = 0; k < recipe[i]; k += 1) s = g.applyMove(s, { kind: 'drop', paint: paint.id }, who)!;
      });
      s = g.applyMove(s, { kind: 'paint' }, (p % 2) as 0 | 1)!;
      assert.ok(s, `${level}: patch ${p} should paint`);
      assert.deepEqual(s.pot, [0, 0, 0, 0], 'pot is emptied after painting');
    }
    assert.equal(s.outcome, 'draw');
  }
});

test('colour mixers: the pot has a limit, and a wrong mix does not paint', () => {
  const g = colourMixers;
  let s: CMState = g.applyMove(g.init(1), { kind: 'new', level: 'shade', painting: 0, seed: 9 }, 0)!;
  const r = buildRound('shade', 0, 9);
  s = g.applyMove(s, { kind: 'select', patch: 0 }, 0)!;
  const paint = r.hands[0][0];
  for (let k = 0; k < 8; k += 1) s = g.applyMove(s, { kind: 'drop', paint }, 0)!;
  assert.equal(g.applyMove(s, { kind: 'drop', paint }, 0), null, 'pot full');
  const single = potColour(s.pot);
  if (closeness(single, r.targets[0].rgb) < CLOSE_ENOUGH.shade) assert.equal(g.applyMove(s, { kind: 'paint' }, 0), null);
  s = g.applyMove(s, { kind: 'empty' }, 1)!;
  assert.deepEqual(s.pot, [0, 0, 0, 0]);
  assert.equal(g.applyMove(s, { kind: 'empty' }, 1), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(g.applyMove(s, { kind: 'new', level: 'match', painting: 99, seed: 1 } as any, 0), null);
  assert.equal(GAMES['colour-mixers'], colourMixers);
  assert.equal(GAMES['bridge-builder'], bridgeBuilder);
});
