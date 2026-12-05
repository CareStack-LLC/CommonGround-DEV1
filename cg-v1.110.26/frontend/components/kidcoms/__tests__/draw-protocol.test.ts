import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COORD_MAX,
  MAX_MESSAGE_BYTES,
  MAX_POINTS_PER_CHUNK,
  PALETTE,
  SWATCH_ROWS,
  applyDrawMessage,
  chunkStroke,
  drawMessage,
  emptyDrawState,
  isNewerPage,
  messageBytes,
  normalize,
  pageMessage,
  quantizePoint,
  readDrawMessage,
  snapshotMessages,
  strokeKey,
  strokeMessage,
  undoMessage,
  type DrawMessage,
  type DrawState,
} from '../draw-protocol';

/** A wild 2,000-point scribble using the widest coordinates. */
function scribble(count: number, seed = 1): number[] {
  const out: number[] = [];
  let s = seed;
  for (let i = 0; i < count; i += 1) {
    s = (s * 9301 + 49297) % 233280;
    out.push(Math.floor((s / 233280) * (COORD_MAX + 1)));
    s = (s * 9301 + 49297) % 233280;
    out.push(Math.max(1000, Math.floor((s / 233280) * (COORD_MAX + 1))));
  }
  return out;
}

function strokeChunks(sender: string, strokeId: string, points: number[]): DrawMessage[] {
  const chunks = chunkStroke(points, MAX_POINTS_PER_CHUNK);
  return chunks.map((p, seq) =>
    strokeMessage(sender, {
      strokeId,
      seq,
      color: 'blue',
      size: 2,
      tool: 'pen',
      points: p,
      done: seq === chunks.length - 1,
    }),
  );
}

function applyAll(state: DrawState, msgs: DrawMessage[]): DrawState {
  return msgs.reduce(applyDrawMessage, state);
}

const LONG_SENDER = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

test('every chunk of a 2,000-point scribble stays under the size cap', () => {
  const points = scribble(2000);
  const msgs = strokeChunks(LONG_SENDER, 'stroke-abcdefghijklmnopqrstuvwxyz-0123456789', points);
  assert.equal(msgs.length, Math.ceil(2000 / MAX_POINTS_PER_CHUNK));
  for (const m of msgs) {
    const withAuthor = { ...m, data: { ...m.data, author: LONG_SENDER } };
    assert.ok(messageBytes(withAuthor) < MAX_MESSAGE_BYTES, `chunk is ${messageBytes(withAuthor)} bytes`);
    assert.ok(readDrawMessage(JSON.parse(JSON.stringify(m))), 'chunk round-trips the validator');
  }
});

test('a worst-case full chunk is still well under the cap', () => {
  const points = new Array(MAX_POINTS_PER_CHUNK * 2).fill(COORD_MAX);
  const [m] = strokeChunks(LONG_SENDER, 'x'.repeat(64), points);
  assert.ok(messageBytes({ ...m, data: { ...m.data, author: LONG_SENDER } }) < MAX_MESSAGE_BYTES);
});

test('messageBytes counts UTF-8 bytes', () => {
  assert.equal(messageBytes('a'), 3); // "a" with quotes
  assert.equal(messageBytes('é'), 4);
  assert.equal(messageBytes('😀'), 6);
});

test('chunkStroke splits on point boundaries and keeps everything', () => {
  const points = scribble(450);
  const chunks = chunkStroke(points, 200);
  assert.deepEqual(chunks.map((c) => c.length), [400, 400, 100]);
  assert.deepEqual(chunks.flat(), points);
  assert.deepEqual(chunkStroke([], 200), [[]]);
});

test('normalize and quantize clamp to integers in range', () => {
  assert.equal(normalize(50, 100), 5000);
  assert.equal(normalize(-5, 100), 0);
  assert.equal(normalize(500, 100), COORD_MAX);
  assert.equal(normalize(10, 0), 0);
  assert.deepEqual(quantizePoint(33.3, 75, 100, 150), [3330, 5000]);
});

test('out-of-order chunks reassemble in seq order', () => {
  const points = scribble(500);
  const msgs = strokeChunks('alice', 's1', points);
  const shuffled = [msgs[2], msgs[0], msgs[1]];
  let state = emptyDrawState();
  state = applyDrawMessage(state, shuffled[0]);
  const partial = state.strokes.get(strokeKey('alice', 's1'));
  assert.ok(partial);
  assert.equal(partial.done, false, 'last chunk alone is not done');
  state = applyAll(state, shuffled.slice(1));
  const stroke = state.strokes.get(strokeKey('alice', 's1'));
  assert.ok(stroke);
  assert.deepEqual(stroke.points, points);
  assert.equal(stroke.done, true);
});

test('a duplicate chunk is ignored', () => {
  const msgs = strokeChunks('alice', 's1', scribble(300));
  const once = applyAll(emptyDrawState(), msgs);
  const twice = applyAll(once, msgs);
  assert.equal(twice, once, 'state object unchanged');
  assert.equal(twice.strokes.get(strokeKey('alice', 's1'))?.points.length, 600);
});

test('undo removes only that stroke, and only for its author', () => {
  let state = applyAll(emptyDrawState(), [
    ...strokeChunks('alice', 's1', scribble(10, 1)),
    ...strokeChunks('alice', 's2', scribble(10, 2)),
    ...strokeChunks('bob', 's1', scribble(10, 3)),
  ]);
  assert.equal(state.strokes.size, 3);

  // Bob cannot undo Alice's s2.
  state = applyDrawMessage(state, undoMessage('bob', 's2'));
  assert.equal(state.strokes.size, 3);

  state = applyDrawMessage(state, undoMessage('alice', 's2'));
  assert.deepEqual(Array.from(state.strokes.keys()), [strokeKey('alice', 's1'), strokeKey('bob', 's1')]);

  // A late chunk of the undone stroke does not bring it back.
  state = applyAll(state, strokeChunks('alice', 's2', scribble(10, 2)));
  assert.equal(state.strokes.has(strokeKey('alice', 's2')), false);
});

test('clear empties the board and ignores late chunks of cleared strokes', () => {
  let state = applyAll(emptyDrawState(), [
    ...strokeChunks('alice', 's1', scribble(10)),
    ...strokeChunks('bob', 's1', scribble(10)),
  ]);
  state = applyDrawMessage(state, drawMessage('clear', 'bob'));
  assert.equal(state.strokes.size, 0);
  state = applyAll(state, strokeChunks('alice', 's1', scribble(10)));
  assert.equal(state.strokes.size, 0);
  state = applyAll(state, strokeChunks('alice', 's2', scribble(10)));
  assert.equal(state.strokes.size, 1, 'new strokes after a clear still draw');
});

test('a snapshot replays every stroke with its author', () => {
  const original = applyAll(emptyDrawState(), [
    ...strokeChunks('alice', 's1', scribble(450, 1)),
    ...strokeChunks('bob', 's9', scribble(20, 2)),
  ]);
  const msgs = snapshotMessages(original, 'bob');
  assert.equal(msgs[0].data.kind, 'snapshot_begin');
  assert.equal(msgs[msgs.length - 1].data.kind, 'snapshot_end');
  const replayed = applyAll(
    emptyDrawState(),
    msgs.map((m) => {
      assert.ok(messageBytes(m) < MAX_MESSAGE_BYTES);
      const read = readDrawMessage(JSON.parse(JSON.stringify(m)));
      assert.ok(read);
      return read;
    }),
  );
  assert.deepEqual(Array.from(replayed.strokes.keys()), Array.from(original.strokes.keys()));
  for (const [key, s] of original.strokes) {
    assert.deepEqual(replayed.strokes.get(key)?.points, s.points);
    assert.equal(replayed.strokes.get(key)?.done, true);
  }
});

const good = {
  type: 'draw_together',
  data: { v: 1, kind: 'stroke', senderId: 'alice', strokeId: 's1', seq: 0, color: 'red', size: 1, tool: 'pen', points: [1, 2, 3, 4], done: false },
};

function withData(patch: Record<string, unknown>): unknown {
  return { ...good, data: { ...good.data, ...patch } };
}

test('validator accepts a good stroke and drops unknown fields', () => {
  const msg = readDrawMessage(withData({ href: 'https://example.com', label: '<b>hi</b>' }));
  assert.ok(msg);
  assert.equal('href' in msg.data, false);
  assert.equal('label' in msg.data, false);
});

test('validator rejects bad colors', () => {
  assert.equal(readDrawMessage(withData({ color: '#ff0000' })), null);
  assert.equal(readDrawMessage(withData({ color: 'url(javascript:alert(1))' })), null);
  assert.equal(readDrawMessage(withData({ color: 'toString' })), null);
  assert.equal(readDrawMessage(withData({ color: '__proto__' })), null);
});

test('validator rejects huge point arrays', () => {
  assert.equal(readDrawMessage(withData({ points: new Array(MAX_POINTS_PER_CHUNK * 2 + 2).fill(1) })), null);
  assert.equal(readDrawMessage(withData({ points: new Array(100000).fill(1) })), null);
});

test('validator rejects non-integer, out-of-range and odd-length points', () => {
  assert.equal(readDrawMessage(withData({ points: [1.5, 2] })), null);
  assert.equal(readDrawMessage(withData({ points: [-1, 2] })), null);
  assert.equal(readDrawMessage(withData({ points: [COORD_MAX + 1, 2] })), null);
  assert.equal(readDrawMessage(withData({ points: ['1', '2'] })), null);
  assert.equal(readDrawMessage(withData({ points: [NaN, 2] })), null);
  assert.equal(readDrawMessage(withData({ points: [1, 2, 3] })), null);
  assert.equal(readDrawMessage(withData({ points: 'https://evil.example/x.png' })), null);
  assert.equal(readDrawMessage(withData({ points: [] })), null, 'empty only allowed on the done chunk');
  assert.ok(readDrawMessage(withData({ points: [], done: true })));
});

test('validator rejects missing or bad senderId and ids', () => {
  const { senderId: _omit, ...noSender } = good.data;
  void _omit;
  assert.equal(readDrawMessage({ type: 'draw_together', data: noSender }), null);
  assert.equal(readDrawMessage(withData({ senderId: '' })), null);
  assert.equal(readDrawMessage(withData({ senderId: 42 })), null);
  assert.equal(readDrawMessage(withData({ senderId: 'a/b' })), null);
  assert.equal(readDrawMessage(withData({ strokeId: 'x'.repeat(65) })), null);
  assert.equal(readDrawMessage(withData({ author: 'https://evil' })), null);
});

test('validator rejects strings where numbers are expected and unknown kinds', () => {
  assert.equal(readDrawMessage(withData({ seq: '0' })), null);
  assert.equal(readDrawMessage(withData({ seq: 1000 })), null);
  assert.equal(readDrawMessage(withData({ size: '2' })), null);
  assert.equal(readDrawMessage(withData({ size: 4 })), null);
  assert.equal(readDrawMessage(withData({ tool: 'image' })), null);
  assert.equal(readDrawMessage(withData({ done: 'true' })), null);
  assert.equal(readDrawMessage(withData({ v: 2 })), null);
  assert.equal(readDrawMessage(withData({ kind: 'embed' })), null);
  assert.equal(readDrawMessage({ type: 'whiteboard_scene', data: good.data }), null);
  assert.equal(readDrawMessage(null), null);
  assert.equal(readDrawMessage('draw_together'), null);
});

test('simple kinds validate to a bare message', () => {
  for (const kind of ['open', 'close', 'clear', 'sync_request', 'snapshot_begin', 'snapshot_end']) {
    const msg = readDrawMessage({ type: 'draw_together', data: { v: 1, kind, senderId: 'bob', extra: 'x' } });
    assert.deepEqual(msg, { type: 'draw_together', data: { v: 1, kind, senderId: 'bob' } });
  }
  assert.deepEqual(readDrawMessage({ type: 'draw_together', data: { v: 1, kind: 'undo', senderId: 'bob', strokeId: 's1' } }), undoMessage('bob', 's1'));
  assert.equal(readDrawMessage({ type: 'draw_together', data: { v: 1, kind: 'undo', senderId: 'bob' } }), null);
});

// ── Brushes and colours (version 2 of the pad) ───────────────────────────

test('the palette has 40 colours, 8 skin tones and 8 neutrals, all distinct ids', () => {
  const ids = SWATCH_ROWS.flatMap((r) => r.swatches.map((s) => s.id));
  assert.equal(ids.length, 56);
  assert.equal(new Set(ids).size, 56);
  assert.equal(SWATCH_ROWS.filter((r) => r.swatches.every((s) => /^[a-z]+-[1-5]$/.test(s.id) && !s.id.startsWith('skin') && !s.id.startsWith('grey') && !s.id.startsWith('brown'))).length, 5);
  for (const id of ids) assert.match(PALETTE[id], /^#[0-9A-F]{6}$/);
});

test('colour ids from the first version still read', () => {
  for (const legacy of ['black', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink']) {
    assert.ok(readDrawMessage(withData({ color: legacy })), legacy);
  }
  assert.equal(PALETTE.blue, PALETTE['blue-3']);
});

test('new tools validate, and unknown tools do not', () => {
  for (const tool of ['pencil', 'crayon', 'marker', 'paint', 'watercolor', 'spray', 'glitter', 'rainbow', 'eraser', 'pen']) {
    assert.ok(readDrawMessage(withData({ tool })), tool);
  }
  assert.equal(readDrawMessage(withData({ tool: 'flamethrower' })), null);
  assert.equal(readDrawMessage(withData({ tool: 'constructor' })), null);
});

test('a stamp needs a known shape; other tools drop a stray stamp field', () => {
  assert.equal(readDrawMessage(withData({ tool: 'stamp' })), null);
  assert.equal(readDrawMessage(withData({ tool: 'stamp', stamp: 'skull' })), null);
  const ok = readDrawMessage(withData({ tool: 'stamp', stamp: 'heart' }));
  assert.ok(ok && ok.data.kind === 'stroke' && ok.data.stamp === 'heart');
  const crayon = readDrawMessage(withData({ tool: 'crayon', stamp: 'heart' }));
  assert.ok(crayon && crayon.data.kind === 'stroke' && crayon.data.stamp === undefined);
});

test('seed must be an unsigned 32-bit integer', () => {
  assert.ok(readDrawMessage(withData({ seed: 0 })));
  assert.ok(readDrawMessage(withData({ seed: 0xffffffff })));
  for (const seed of [-1, 0x100000000, 1.5, '7', null]) {
    assert.equal(readDrawMessage(withData({ seed })), null, String(seed));
  }
});

test('seed and stamp survive a snapshot, and a full chunk with them stays under the cap', () => {
  const points = scribble(MAX_POINTS_PER_CHUNK * 3);
  const msgs = chunkStroke(points).map((p, seq, all) =>
    strokeMessage('alice', {
      strokeId: 's1', seq, color: 'skin-6', size: 3, tool: 'stamp', stamp: 'flower', seed: 0xffffffff,
      points: p, done: seq === all.length - 1,
    }),
  );
  for (const m of msgs) assert.ok(messageBytes(m) < MAX_MESSAGE_BYTES);
  const state = applyAll(emptyDrawState(), msgs);
  const snap = snapshotMessages(state, 'bob').map((m) => readDrawMessage(JSON.parse(JSON.stringify(m))));
  const replayed = applyAll(emptyDrawState(), snap.filter((m): m is DrawMessage => m !== null));
  const stroke = replayed.strokes.get(strokeKey('alice', 's1'));
  assert.ok(stroke);
  assert.equal(stroke.seed, 0xffffffff);
  assert.equal(stroke.stamp, 'flower');
  assert.equal(stroke.color, 'skin-6');
  assert.deepEqual(stroke.points, points);
});

// ── Colouring pages and fill ─────────────────────────────────────────────

const fillStroke = (over: Record<string, unknown> = {}) => ({
  type: 'draw_together',
  data: { v: 1, kind: 'stroke', senderId: 'a', strokeId: 'f1', seq: 0, color: 'red-3', size: 2, tool: 'fill', seed: 0, points: [5000, 5000], done: true, ...over },
});

test('a fill is one point, sent whole', () => {
  assert.ok(readDrawMessage(fillStroke()));
  assert.equal(readDrawMessage(fillStroke({ points: [1, 2, 3, 4] })), null);
  assert.equal(readDrawMessage(fillStroke({ points: [] })), null);
  assert.equal(readDrawMessage(fillStroke({ seq: 1 })), null);
  assert.equal(readDrawMessage(fillStroke({ done: false })), null);
});

test('page messages validate ids, times and choosers', () => {
  assert.deepEqual(readDrawMessage(pageMessage('a', 'big-fish', 100)), pageMessage('a', 'big-fish', 100, 'a'));
  assert.ok(readDrawMessage(pageMessage('a', '', 100)), 'blank page');
  const bad = (data: Record<string, unknown>) =>
    readDrawMessage({ type: 'draw_together', data: { v: 1, kind: 'page', senderId: 'a', page: 'big-fish', at: 5, by: 'a', ...data } });
  assert.equal(bad({ page: '<img>' }), null);
  assert.equal(bad({ page: 'Big Fish' }), null);
  assert.equal(bad({ page: 7 }), null);
  assert.equal(bad({ at: -1 }), null);
  assert.equal(bad({ at: 1.5 }), null);
  assert.equal(bad({ at: '5' }), null);
  assert.equal(bad({ by: '' }), null);
});

test('starting a page clears the board; the later choice wins on every device', () => {
  let s: DrawState = emptyDrawState();
  s = applyDrawMessage(s, strokeMessage('a', { strokeId: 's1', seq: 0, color: 'blue-3', size: 2, tool: 'crayon', points: [1, 1, 2, 2], done: true }));
  s = applyDrawMessage(s, pageMessage('a', 'apple', 100));
  assert.equal(s.page?.id, 'apple');
  assert.equal(s.strokes.size, 0, 'board cleared');
  assert.ok(s.removed.has(strokeKey('a', 's1')), 'late chunks of old strokes ignored');

  // Two people pick at once: both devices converge whatever order they hear it in.
  const p1 = pageMessage('a', 'car', 200);
  const p2 = pageMessage('b', 'cat-face', 200);
  const x = applyDrawMessage(applyDrawMessage(s, p1), p2);
  const y = applyDrawMessage(applyDrawMessage(s, p2), p1);
  assert.equal(x.page?.id, 'cat-face');
  assert.equal(y.page?.id, 'cat-face');

  const older = applyDrawMessage(x, pageMessage('a', 'rocket', 150));
  assert.equal(older, x, 'an older choice changes nothing');
  assert.equal(isNewerPage(null, { id: '', at: 0, by: 'a' }), true);
});

test('clear and undo keep the page; a snapshot sends the page before the strokes', () => {
  let s: DrawState = applyDrawMessage(emptyDrawState(), pageMessage('a', 'flower', 100));
  s = applyDrawMessage(s, strokeMessage('a', { strokeId: 'f1', seq: 0, color: 'red-3', size: 2, tool: 'fill', points: [5000, 4000], done: true }));
  s = applyDrawMessage(s, strokeMessage('a', { strokeId: 's2', seq: 0, color: 'green-3', size: 2, tool: 'crayon', points: [1, 1, 9, 9], done: true }));
  const snap = snapshotMessages(s, 'b');
  assert.equal(snap[1].data.kind, 'page');
  assert.deepEqual(readDrawMessage(snap[1]), pageMessage('b', 'flower', 100, 'a'), 'keeps who chose it');

  // A late joiner with an older page lands on the same picture.
  let joiner: DrawState = applyDrawMessage(emptyDrawState(), pageMessage('c', 'apple', 50));
  for (const m of snap) {
    const read = readDrawMessage(m);
    assert.ok(read);
    joiner = applyDrawMessage(joiner, read!);
  }
  assert.equal(joiner.page?.id, 'flower');
  assert.deepEqual(Array.from(joiner.strokes.keys()), Array.from(s.strokes.keys()));
  assert.equal(joiner.strokes.get(strokeKey('a', 'f1'))?.tool, 'fill');

  const undone = applyDrawMessage(s, undoMessage('a', 'f1'));
  assert.equal(undone.page?.id, 'flower');
  const cleared = applyDrawMessage(s, drawMessage('clear', 'a'));
  assert.equal(cleared.page?.id, 'flower');
  assert.equal(cleared.strokes.size, 0);
});
