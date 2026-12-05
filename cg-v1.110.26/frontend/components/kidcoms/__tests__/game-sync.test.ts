import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_MSG_TYPE,
  SHARED_GAME_IDS,
  acceptMove,
  acceptState,
  choosePlayers,
  fromRemote,
  isEpoch,
  makeEpoch,
  opponentOf,
  parseGameMsg,
  resolveGameId,
  roleOf,
} from '../games/game-sync';
// Fresh states, as lib/games init() builds them. (This file must not import
// lib/games: test:theater compiles this folder and its output layout
// depends on every imported file living under components/kidcoms.)
const fill = <T,>(n: number, v: T): T[] => Array(n).fill(v);
const checkersInit = () => {
  const board: ({ p: 0 | 1; king: boolean } | null)[] = fill(64, null);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if ((r + c) % 2 === 1 && r < 3) board[r * 8 + c] = { p: 1, king: false };
    if ((r + c) % 2 === 1 && r > 4) board[r * 8 + c] = { p: 0, king: false };
  }
  return { board, turn: 0, outcome: null, mustContinue: null };
};
const FRESH: Record<string, () => Record<string, unknown>> = {
  'tic-tac-toe': () => ({ board: fill(9, null), turn: 0, outcome: null, line: [] }),
  'connect-four': () => ({ board: fill(42, null), turn: 0, outcome: null, last: null }),
  checkers: checkersInit,
  'dots-and-boxes': () => ({ h: fill(20, null), v: fill(20, null), boxes: fill(16, null), turn: 0, outcome: null, score: [0, 0] }),
  'memory-match': () => ({
    cards: ['🐶', '🐱', '🦊', '🐼', '🐸', '🦁', '🐵', '🐰', '🐶', '🐱', '🦊', '🐼', '🐸', '🦁', '🐵', '🐰'],
    matched: fill(16, null), open: [], turn: 0, outcome: null, score: [0, 0],
  }),
  'question-jar': () => ({ band: 'middle', topic: 'all', seed: 42, n: 0, card: null, turn: 0, outcome: null }),
  'story-stones': () => ({ stones: [3, 14, 0, 22, 9, 31, 7, 40, 18], order: [], turn: 0, outcome: null }),
  'word-hunt': () => ({ level: 'easy', theme: 'animals', seed: 4, found: [], finders: [], turn: 0, outcome: null }),
  jigsaw: () => ({ level: 'p6', picture: 'big-fish', seed: 4, placed: fill(6, null), held: [null, null], turn: 0, outcome: null }),
  'bridge-builder': () => ({ level: 'little', seed: 4, rot: [1, 2, 0, 3], at: [-1, -1, -1, -1], turn: 0, outcome: null }),
  'spot-it': () => ({ scene: 'kitchen', level: 'easy', seed: 4, found: [], finders: [], turn: 0, outcome: null }),
  'colour-mixers': () => ({ level: 'match', painting: 0, seed: 4, filled: fill(6, null), sel: null, pot: [0, 0, 0, 0], turn: 0, outcome: null }),
};
const GAMES = Object.fromEntries(Object.entries(FRESH).map(([k, f]) => [k, { init: () => f() }]));

const EP = 'abc123def456';
const state = (game: string, s: unknown, extra: Record<string, unknown> = {}) => ({
  type: GAME_MSG_TYPE, game, kind: 'state', epoch: EP, seq: 1, host: 'sess-a', state: s, ...extra,
});

test('every shared game has a fixture and its fresh state passes validation', () => {
  // Solar Sprint sends its own messages (type 'cg-race') and never a game state.
  assert.equal(parseGameMsg(state('drone-race', { turn: 0, outcome: null })), null);
  assert.ok(parseGameMsg({ type: GAME_MSG_TYPE, game: 'drone-race', kind: 'invite' }), 'but it can be opened by invite');
  for (const id of SHARED_GAME_IDS) {
    if (id === 'drone-race' || id === 'puck-pond' || id === 'river-run') continue;
    const g = GAMES[id];
    assert.ok(g, `missing game ${id}`);
    assert.ok(parseGameMsg(state(id, g.init())), `init state of ${id} should validate`);
  }
  const won = { ...FRESH['tic-tac-toe'](), board: [0, 0, 0, 1, 1, null, null, null, null], outcome: 0, line: [0, 1, 2] };
  assert.ok(parseGameMsg(state('tic-tac-toe', won)));
});

test('talk game states: only well-formed ids and settings pass', () => {
  const qj = FRESH['question-jar']();
  assert.ok(parseGameMsg(state('question-jar', { ...qj, card: 17, n: 3, turn: 1 })));
  assert.equal(parseGameMsg(state('question-jar', { ...qj, band: 'huge' })), null);
  assert.equal(parseGameMsg(state('question-jar', { ...qj, topic: '<b>hi</b>' })), null);
  assert.equal(parseGameMsg(state('question-jar', { ...qj, card: 'What is your address?' })), null);
  assert.equal(parseGameMsg(state('question-jar', { ...qj, card: 5000 })), null);
  assert.equal(parseGameMsg(state('question-jar', { ...qj, n: -1 })), null);
  const ss = FRESH['story-stones']() as { stones: number[] };
  assert.ok(parseGameMsg(state('story-stones', { ...ss, order: [4, 0, 8], turn: 1 })));
  assert.ok(parseGameMsg(state('story-stones', { ...ss, order: [0, 1, 2, 3, 4, 5, 6, 7, 8], outcome: 'draw' })));
  assert.equal(parseGameMsg(state('story-stones', { ...ss, order: [1, 1] })), null, 'a stone twice');
  assert.equal(parseGameMsg(state('story-stones', { ...ss, order: [9] })), null);
  assert.equal(parseGameMsg(state('story-stones', { ...ss, stones: ['dragon', ...ss.stones.slice(1)] })), null);
  assert.equal(parseGameMsg(state('story-stones', { ...ss, stones: ss.stones.slice(1) })), null);
});

test('puzzle states: only well-formed levels, ids and piece lists pass', () => {
  const wh = FRESH['word-hunt']();
  assert.ok(parseGameMsg(state('word-hunt', { ...wh, found: [2, 0], finders: [1, 0] })));
  assert.equal(parseGameMsg(state('word-hunt', { ...wh, found: [2, 2], finders: [1, 0] })), null, 'a word twice');
  assert.equal(parseGameMsg(state('word-hunt', { ...wh, found: [2], finders: [] })), null);
  assert.equal(parseGameMsg(state('word-hunt', { ...wh, found: ['CAT'], finders: [0] })), null);
  assert.equal(parseGameMsg(state('word-hunt', { ...wh, theme: 'Rude Words' })), null);
  assert.equal(parseGameMsg(state('word-hunt', { ...wh, level: 'impossible' })), null);
  const jg = FRESH.jigsaw();
  assert.ok(parseGameMsg(state('jigsaw', { ...jg, placed: [0, null, 1, null, null, null], held: [1, 3] })));
  assert.equal(parseGameMsg(state('jigsaw', { ...jg, placed: fill(7, null) })), null, 'wrong piece count');
  assert.equal(parseGameMsg(state('jigsaw', { ...jg, held: [9, null] })), null);
  assert.equal(parseGameMsg(state('jigsaw', { ...jg, held: [null] })), null);
  assert.equal(parseGameMsg(state('jigsaw', { ...jg, picture: '../../etc' })), null);
  assert.equal(parseGameMsg(state('jigsaw', { ...jg, level: 'p1000' })), null);
});

test('bridge and paint states: only well-formed tiles, patches and pots pass', () => {
  const bb = FRESH['bridge-builder']();
  assert.ok(parseGameMsg(state('bridge-builder', { ...bb, at: [3, -1, 0, 8] })));
  assert.equal(parseGameMsg(state('bridge-builder', { ...bb, at: [3, 3, -1, -1] })), null, 'two tiles on one spot');
  assert.equal(parseGameMsg(state('bridge-builder', { ...bb, rot: [4, 0, 0, 0] })), null);
  assert.equal(parseGameMsg(state('bridge-builder', { ...bb, at: [99, -1, -1, -1] })), null);
  assert.equal(parseGameMsg(state('bridge-builder', { ...bb, rot: [0, 0, 0] })), null, 'lists must match');
  const cm = FRESH['colour-mixers']();
  assert.ok(parseGameMsg(state('colour-mixers', { ...cm, sel: 2, pot: [1, 0, 2, 1], filled: [0, null, 1, null, null, null] })));
  assert.equal(parseGameMsg(state('colour-mixers', { ...cm, pot: [9, 0, 0, 0] })), null);
  assert.equal(parseGameMsg(state('colour-mixers', { ...cm, pot: [1, 0, 0] })), null);
  assert.equal(parseGameMsg(state('colour-mixers', { ...cm, sel: 6 })), null);
  assert.equal(parseGameMsg(state('colour-mixers', { ...cm, level: 'rainbow' })), null);
});

test('resolveGameId: Goodnight ids map safely; unknown ids fall back to the list', () => {
  assert.equal(resolveGameId('memory-game'), 'memory-match');
  assert.equal(resolveGameId('drawing-pad'), null);
  assert.equal(resolveGameId('checkers'), 'checkers');
  assert.equal(resolveGameId('nope'), null);
  assert.equal(resolveGameId(null), null);
  assert.equal(resolveGameId(''), null);
});

test('parseGameMsg: drops unknown kinds, games and malformed fields', () => {
  assert.equal(parseGameMsg(null), null);
  assert.equal(parseGameMsg('x'), null);
  assert.equal(parseGameMsg({ type: 'other', game: 'checkers', kind: 'hello' }), null);
  assert.equal(parseGameMsg({ type: GAME_MSG_TYPE, game: 'chess', kind: 'hello' }), null);
  assert.equal(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'boom' }), null);
  assert.deepEqual(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'invite', extra: '<b>' }), {
    type: GAME_MSG_TYPE, game: 'checkers', kind: 'invite',
  });
  assert.ok(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'leave' }));
  // move needs an epoch and an object move
  assert.equal(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'move', move: { from: 1, to: 2 } }), null);
  assert.equal(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'move', epoch: EP, move: [1] }), null);
  assert.ok(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'move', epoch: EP, move: { from: 1, to: 2 } }));
  assert.equal(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'reset' }), null);
  assert.ok(parseGameMsg({ type: GAME_MSG_TYPE, game: 'checkers', kind: 'reset', epoch: EP }));
});

test('parseGameMsg: state needs epoch, positive seq, host id and a plausible board', () => {
  const ttt = GAMES['tic-tac-toe'].init();
  assert.ok(parseGameMsg(state('tic-tac-toe', ttt)));
  assert.equal(parseGameMsg(state('tic-tac-toe', ttt, { seq: 0 })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', ttt, { seq: 1.5 })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', ttt, { epoch: 'x' })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', ttt, { host: '' })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', ttt, { host: '<script>' })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', { ...ttt, board: [1, 2] })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', { ...ttt, turn: 2 })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', { ...ttt, outcome: 'won' })), null);
  assert.equal(parseGameMsg(state('tic-tac-toe', null)), null);
  const mm = GAMES['memory-match'].init();
  assert.equal(parseGameMsg(state('memory-match', { ...mm, cards: (mm.cards as string[]).map(() => '<img src=x onerror=alert(1)>') })), null);
  const ck = GAMES['checkers'].init();
  assert.equal(parseGameMsg(state('checkers', { ...ck, board: (ck.board as unknown[]).map(() => ({ p: 3, king: false })) })), null);
});

test('makeEpoch: valid, random-looking ids', () => {
  const a = makeEpoch();
  const b = makeEpoch();
  assert.ok(isEpoch(a) && isEpoch(b));
  assert.notEqual(a, b);
  assert.ok(isEpoch(makeEpoch(() => 0)));
});

test('choosePlayers: smallest session id hosts, identical on both sides', () => {
  const p1 = choosePlayers(['b', 'a']);
  const p2 = choosePlayers(['a', 'b']);
  assert.deepEqual(p1, { host: 'a', guest: 'b' });
  assert.deepEqual(p1, p2);
  assert.deepEqual(choosePlayers(['b']), { host: 'b', guest: null });
  assert.deepEqual(choosePlayers(['c', 'a', 'b', 'a', '']), { host: 'a', guest: 'b' });
  const p = choosePlayers(['c', 'a', 'b']);
  assert.equal(roleOf('a', p), 0);
  assert.equal(roleOf('b', p), 1);
  assert.equal(roleOf('c', p), null, 'third person watches');
  assert.equal(roleOf(undefined, p), null);
  assert.equal(opponentOf('a', p), 'b');
  assert.equal(opponentOf('b', p), 'a');
  assert.equal(opponentOf('c', p), null);
});

test('role flip: a smaller id joining takes over as host on both devices', () => {
  // A alone hosts; B (smaller id) joins: both now compute B as host.
  assert.equal(choosePlayers(['sess-m']).host, 'sess-m');
  const both = choosePlayers(['sess-m', 'sess-c']);
  assert.equal(both.host, 'sess-c');
  assert.equal(roleOf('sess-m', both), 1);
  assert.equal(roleOf('sess-c', both), 0);
});

test('acceptState: new epoch wins regardless of seq; same epoch needs higher seq', () => {
  const msg = (epoch: string, seq: number, host = 'h') => ({ epoch, seq, host });
  // host restarted (seq back to 1) with a new epoch: accepted
  assert.equal(acceptState({ epoch: 'old000', seq: 40 }, msg('new000', 1), 'h', 'h'), true);
  // first state ever
  assert.equal(acceptState({ epoch: null, seq: 0 }, msg('new000', 7), 'h', 'h'), true);
  // same epoch
  assert.equal(acceptState({ epoch: 'e00000', seq: 5 }, msg('e00000', 6), 'h', 'h'), true);
  assert.equal(acceptState({ epoch: 'e00000', seq: 5 }, msg('e00000', 5), 'h', 'h'), false);
  assert.equal(acceptState({ epoch: 'e00000', seq: 5 }, msg('e00000', 4), 'h', 'h'), false);
});

test('acceptState: only from the expected host, and the message must name its sender', () => {
  const m = { epoch: 'e00000', seq: 9, host: 'h' };
  assert.equal(acceptState({ epoch: null, seq: 0 }, m, 'x', 'h'), false, 'sender is not the host');
  assert.equal(acceptState({ epoch: null, seq: 0 }, m, 'h', 'x'), false, 'host changed');
  assert.equal(acceptState({ epoch: null, seq: 0 }, { ...m, host: 'x' }, 'h', 'h'), false, 'spoofed host field');
  assert.equal(acceptState({ epoch: null, seq: 0 }, m, undefined, 'h'), false);
  assert.equal(acceptState({ epoch: null, seq: 0 }, m, 'h', null), false);
});

test('acceptMove: only the guest, only in the current epoch', () => {
  const p = choosePlayers(['a', 'b', 'c']);
  assert.equal(acceptMove('b', p, 'e00000', 'e00000'), true);
  assert.equal(acceptMove('c', p, 'e00000', 'e00000'), false, 'spectator cannot move');
  assert.equal(acceptMove('a', p, 'e00000', 'e00000'), false, 'host does not send moves');
  assert.equal(acceptMove('b', p, 'old000', 'e00000'), false, 'move against an old game');
  assert.equal(acceptMove('b', p, 'e00000', null), false, 'no game yet');
  assert.equal(acceptMove(undefined, p, 'e00000', 'e00000'), false);
});

test('fromRemote: invites and leaves only from someone else on the call', () => {
  assert.equal(fromRemote('b', 'a', ['b']), true);
  assert.equal(fromRemote('a', 'a', ['b']), false);
  assert.equal(fromRemote('z', 'a', ['b']), false);
  assert.equal(fromRemote(undefined, 'a', ['b']), false);
});
