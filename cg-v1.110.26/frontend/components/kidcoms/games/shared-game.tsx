'use client';

/**
 * Play-together games over a Daily call.
 *
 * The protocol (host authority, epochs, seq numbers, invites, leaving) is in
 * ./game-sync.ts. In short: the participant with the smallest Daily session
 * id hosts and plays first; every move goes through the host, which checks
 * it with the game's pure rules (lib/games) and broadcasts the full state
 * with its epoch and an increasing seq. States are small (< 4 KB, Daily's
 * app-message limit).
 *
 * The host's game is kept for the rest of the call (module store keyed by
 * the call object and game id), so closing and reopening the game resumes it.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { X, Circle, CircleDot, Crown, PenLine, Brain, Grid3x3, MessageCircleQuestion, BookOpen, Puzzle, WholeWord, Waypoints, Palette, Drone, Snowflake, Waves, ScanSearch, type LucideIcon } from 'lucide-react';
import { GAMES, type Player } from '@/lib/games';
import { COLS, ROWS, type C4State } from '@/lib/games/connect-four';
import { N, type DBState } from '@/lib/games/dots-and-boxes';
import { PAIRS, type MMState } from '@/lib/games/memory-match';
import { checkers, type CKState } from '@/lib/games/checkers';
import type { TTTState } from '@/lib/games/tic-tac-toe';
import { QuestionJarBoard, StoryStonesBoard } from './talk-games';
import { WordHuntBoard } from './word-hunt-board';
import { JigsawBoard } from './jigsaw-board';
import { BridgeBuilderBoard } from './bridge-builder-board';
import { ColourMixersBoard } from './colour-mixers-board';
import { SpotItBoard } from './spot-it-board';
import {
  GAME_MSG_TYPE,
  acceptMove,
  acceptState,
  choosePlayers,
  makeEpoch,
  opponentOf,
  parseGameMsg,
  roleOf,
  type GameMsg,
  type SharedGameId,
} from './game-sync';

export interface GameParticipant {
  odId: string;
  odName: string;
  isLocal: boolean;
}

interface Stored {
  state: unknown;
  seq: number;
  epoch: string | null;
  /** Session id of the host that produced this state. */
  owner: string | null;
}

const EMPTY: Stored = { state: null, seq: 0, epoch: null, owner: null };
/** Games kept for the rest of a call, so closing and reopening resumes. */
const STORE = new WeakMap<DailyCall, Map<string, Stored>>();
const HIDE_DELAY_MS = 1200;

function recall(call: DailyCall | null, gameId: string): Stored | undefined {
  return call ? STORE.get(call)?.get(gameId) : undefined;
}
function remember(call: DailyCall | null, gameId: string, v: Stored) {
  if (!call) return;
  let m = STORE.get(call);
  if (!m) { m = new Map(); STORE.set(call, m); }
  m.set(gameId, v);
}

/** One game's state, readable outside render and subscribable from it. */
function createGameStore(initial: Stored) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: Stored) => {
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const seed = () => Date.now() % 2147483647;
/** A message without its envelope (distributes over the union). */
type MsgBody = GameMsg extends infer T ? (T extends GameMsg ? Omit<T, 'type' | 'game'> : never) : never;

function useSharedGame(gameId: SharedGameId, call: DailyCall | null, participants: Map<string, GameParticipant>) {
  const game = GAMES[gameId];

  const { localId, players } = useMemo(() => {
    const list = Array.from(participants.values());
    return {
      localId: list.find((p) => p.isLocal)?.odId ?? null,
      players: choosePlayers(list.map((p) => p.odId)),
    };
  }, [participants]);
  const role = roleOf(localId, players);
  const isHost = role === 0;
  const opponentId = opponentOf(localId, players);

  // The game as this device knows it. Network messages, timers and effects
  // read and replace it directly; the board re-renders when it changes.
  const [store] = useState(() => createGameStore(recall(call, gameId) ?? EMPTY));
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  /** Session id of the opponent who closed the game, if they did. */
  const [leftId, setLeftId] = useState<string | null>(null);

  const send = useCallback((msg: MsgBody) => {
    try { call?.sendAppMessage({ type: GAME_MSG_TYPE, game: gameId, ...msg }, '*'); } catch { /* not joined yet */ }
  }, [call, gameId]);

  const commit = useCallback((next: Stored) => {
    store.set(next);
    remember(call, gameId, next);
  }, [store, call, gameId]);

  const sendState = useCallback(() => {
    const cur = store.get();
    if (!cur.state || !cur.epoch || !localId || cur.owner !== localId) return;
    send({ kind: 'state', epoch: cur.epoch, seq: cur.seq, host: localId, state: cur.state as Record<string, unknown> });
  }, [store, localId, send]);

  /** Host only: make `next` the game state and tell everyone. */
  const publish = useCallback((next: unknown, newEpoch: boolean) => {
    const cur = store.get();
    const fresh = newEpoch || !cur.epoch || cur.owner !== localId;
    commit({ state: next, seq: fresh ? 1 : cur.seq + 1, epoch: fresh ? makeEpoch() : cur.epoch, owner: localId });
    sendState();
  }, [store, commit, localId, sendState]);

  // Host: start a game, resume ours, or take over the one we were shown
  // (under a new epoch so the old host, now a guest, accepts it).
  useEffect(() => {
    if (!isHost || !localId) return;
    const cur = store.get();
    if (cur.state === null) publish(game.init(seed()), true);
    else if (cur.owner !== localId) publish(cur.state, true);
    else sendState();
  }, [store, isHost, localId, game, publish, sendState]);

  // Guest (or watcher): ask the host for the game until it answers. Asked
  // again whenever the host changes.
  const gotStateRef = useRef(false);
  useEffect(() => {
    if (isHost || !players.host) return;
    gotStateRef.current = false;
    const ask = () => { if (!gotStateRef.current) send({ kind: 'hello' }); };
    ask();
    const id = window.setInterval(ask, 2000);
    return () => window.clearInterval(id);
  }, [isHost, players.host, send]);

  // Tell the other device when we close the game.
  useEffect(() => () => send({ kind: 'leave' }), [send]);

  useEffect(() => {
    if (!call) return;
    const onMsg = (ev: { data?: unknown; fromId?: string }) => {
      const m = parseGameMsg(ev?.data);
      if (!m || m.game !== gameId) return;
      const from = ev.fromId;
      if (from && from === opponentId) {
        if (m.kind === 'leave') { setLeftId(from); return; }
        setLeftId(null);
      }
      if (isHost) {
        if (m.kind === 'hello') sendState();
        else if (m.kind === 'move' && acceptMove(from, players, m.epoch, store.get().epoch)) {
          let next: unknown = null;
          try { next = game.applyMove(store.get().state, m.move, 1); } catch { next = null; }
          if (next) publish(next, false);
        } else if (m.kind === 'reset' && acceptMove(from, players, m.epoch, store.get().epoch)) {
          publish(game.init(seed()), true);
        }
      } else if (m.kind === 'state' && acceptState(store.get(), m, from, players.host)) {
        gotStateRef.current = true;
        commit({ state: m.state, seq: m.seq, epoch: m.epoch, owner: m.host });
      }
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [store, call, gameId, game, isHost, opponentId, players, publish, sendState, commit]);

  // Host: moves the game makes by itself (Memory Match hiding two cards),
  // whoever's turn it is and whether or not their device is open.
  useEffect(() => {
    if (!isHost || !view.state || !game.autoMove) return;
    const auto = game.autoMove(view.state);
    if (!auto) return;
    const { epoch, seq } = view;
    const t = window.setTimeout(() => {
      const cur = store.get();
      if (cur.epoch !== epoch || cur.seq !== seq) return;
      const next = game.applyMove(cur.state, auto.move, auto.player);
      if (next) publish(next, false);
    }, HIDE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [store, isHost, view, game, publish]);

  const play = useCallback((move: Record<string, unknown>) => {
    const cur = store.get();
    if (role === null || !cur.state || !cur.epoch) return;
    if (isHost) {
      const next = game.applyMove(cur.state, move, 0);
      if (next) publish(next, false);
    } else {
      send({ kind: 'move', epoch: cur.epoch, move });
    }
  }, [store, role, isHost, game, publish, send]);

  const reset = useCallback(() => {
    const cur = store.get();
    if (isHost) publish(game.init(seed()), true);
    else if (role === 1 && cur.epoch) send({ kind: 'reset', epoch: cur.epoch });
  }, [store, isHost, role, game, publish, send]);

  return {
    game, state: view.state, seq: view.seq, role, players, opponentId,
    opponentLeft: !!leftId && leftId === opponentId, play, reset,
  };
}

// ---------------------------------------------------------------------------

// Game pieces are decoration (non-text), so the bright hues are fine here.
const COLORS = ['bg-cg-sage-bright', 'bg-cg-amber-bright'];
// Token colours with fallbacks: this also opens on parent call pages.
const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
const MUTED = 'text-[var(--portal-muted,var(--muted-foreground))]';
const SURFACE = 'bg-[var(--portal-surface,var(--card))]';
const BORDER = 'border-[var(--portal-border,var(--border))]';
const COLOR_NAMES = ['Green', 'Gold'];
const PRIMARY_BTN = 'min-h-12 rounded-2xl bg-[var(--portal-primary)] px-6 py-2 text-lg font-bold text-white hover:bg-[var(--portal-primary-hover)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-secondary)]';

type Play = (m: Record<string, unknown>) => void;
/** Display names for player 0 and player 1, from this device's point of view. */
type Names = [string, string];

function Status({ outcome, turn, me, names }: { outcome: unknown; turn: Player; me: Player | null; names: Names }) {
  let text: string;
  if (outcome === 'draw') text = "It's a tie.";
  else if (outcome === 0 || outcome === 1) text = outcome === me ? 'You won. Nice one!' : `${names[outcome]} won this one.`;
  else text = turn === me ? 'Your turn' : `${names[turn]}'s turn…`;
  return <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{text}</p>;
}

function TicTacToeBoard({ s, me, play }: { s: TTTState; me: Player | null; play: Play }) {
  const can = s.turn === me && s.outcome === null;
  return (
    <div className="mx-auto grid max-w-[360px] grid-cols-3 gap-2">
      {s.board.map((cell, i) => {
        const won = s.line.includes(i);
        return (
          <button key={i} type="button" disabled={!can || cell !== null} onClick={() => play({ index: i })}
                  aria-label={`Square ${i + 1}${cell === 0 ? ', X' : cell === 1 ? ', O' : ''}`}
                  className={`flex aspect-square items-center justify-center rounded-3xl border-2 p-0 ${SURFACE} ${won ? 'border-[var(--portal-primary)] bg-[var(--portal-surface-hover,var(--muted))]' : BORDER} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)] disabled:cursor-default`}>
            {cell === 0 && <X className="h-12 w-12 text-[var(--portal-primary)]" strokeWidth={3} aria-hidden="true" />}
            {cell === 1 && <Circle className="h-12 w-12 text-[var(--portal-accent)]" strokeWidth={3} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

function ConnectFourBoard({ s, me, play }: { s: C4State; me: Player | null; play: Play }) {
  return (
    <div className="mx-auto grid max-w-md gap-1 rounded-xl bg-cg-slate p-2" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}>
      {Array.from({ length: COLS }, (_, c) => (
        <button key={`col${c}`} type="button" disabled={s.turn !== me || s.outcome !== null}
                onClick={() => play({ col: c })}
                aria-label={`Drop in column ${c + 1}`}
                className="col-span-1 flex flex-col gap-1 rounded-lg p-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white disabled:cursor-default">
          {Array.from({ length: ROWS }, (_, r) => {
            const v = s.board[r * COLS + c];
            return <span key={r} aria-hidden="true" className={`block aspect-square w-full rounded-full ${v === null ? 'bg-white' : COLORS[v]}`} />;
          })}
        </button>
      ))}
    </div>
  );
}

function DotsBoard({ s, me, play, names }: { s: DBState; me: Player | null; play: Play; names: Names }) {
  const cell = 'h-12 w-12 sm:h-14 sm:w-14';
  const can = s.turn === me && s.outcome === null;
  const Line = ({ kind, index, horizontal }: { kind: 'h' | 'v'; index: number; horizontal: boolean }) => {
    const owner = (kind === 'h' ? s.h : s.v)[index];
    // The visible line stays thin; the invisible ::before stretches the
    // touch target to at least 44px across it.
    return (
      <button type="button" disabled={!can || owner !== null} onClick={() => play({ kind, index })}
              aria-label={`${horizontal ? 'Across' : 'Down'} line ${index + 1}${owner !== null ? ', drawn' : ''}`}
              className={`relative ${horizontal ? 'h-3 w-12 sm:w-14 before:-inset-y-4 before:inset-x-0' : 'h-12 w-3 sm:h-14 before:-inset-x-4 before:inset-y-0'} rounded-full p-0 before:absolute before:content-[''] ${owner === null ? 'bg-cg-slate/20 hover:bg-cg-slate/50' : COLORS[owner]} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cg-sage disabled:cursor-default`} />
    );
  };
  return (
    <div className="flex flex-col items-center">
      <div className="inline-flex flex-col items-center">
        {Array.from({ length: N + 1 }, (_, r) => (
          <div key={r} className="flex flex-col items-center">
            <div className="flex items-center">
              {Array.from({ length: N }, (_, c) => (
                <div key={c} className="flex items-center"><span className="h-3 w-3 rounded-full bg-cg-ink" /><Line kind="h" index={r * N + c} horizontal /></div>
              ))}
              <span className="h-3 w-3 rounded-full bg-cg-ink" />
            </div>
            {r < N && (
              <div className="flex items-center">
                {Array.from({ length: N + 1 }, (_, c) => (
                  <div key={c} className="flex items-center">
                    <Line kind="v" index={r * (N + 1) + c} horizontal={false} />
                    {c < N && <span aria-hidden="true" className={`${cell} m-0 ${s.boxes[r * N + c] === null ? '' : `${COLORS[s.boxes[r * N + c]!]} opacity-60`}`} />}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className={`mt-3 text-lg font-semibold ${INK}`}>Boxes — {names[0]}: {s.score[0]} · {names[1]}: {s.score[1]}</p>
    </div>
  );
}

function MemoryBoard({ s, me, play, names }: { s: MMState; me: Player | null; play: Play; names: Names }) {
  const can = s.turn === me && s.outcome === null;
  // The host turns unmatched cards back over (game.autoMove) on its own.
  return (
    <div>
      <div className="mx-auto grid max-w-md grid-cols-4 gap-2">
        {s.cards.map((raw, i) => {
          // Only render faces from our own deck, never a peer-provided string.
          const face = PAIRS.includes(raw) ? raw : '?';
          const shown = s.matched[i] !== null || s.open.includes(i);
          return (
            <button key={i} type="button" disabled={!can || shown || s.open.length >= 2}
                    onClick={() => play({ kind: 'flip', index: i })}
                    aria-label={shown ? `Card ${i + 1}, ${face}` : `Card ${i + 1}, face down`}
                    className={`aspect-square rounded-xl text-4xl ${shown ? 'bg-white' : 'bg-cg-sage'} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cg-amber-bright`}>
              <span aria-hidden="true">{shown ? face : ''}</span>
            </button>
          );
        })}
      </div>
      <p className={`mt-3 text-center text-lg font-semibold ${INK}`}>Pairs — {names[0]}: {s.score[0]} · {names[1]}: {s.score[1]}</p>
    </div>
  );
}

/** Mounted with key={seq}, so a selection never outlives the turn it was made in. */
function CheckersBoard({ s, me, play }: { s: CKState; me: Player | null; play: Play }) {
  const [picked, setPicked] = useState<number | null>(null);
  const can = s.turn === me && s.outcome === null;
  // Mid multi-jump, the jumping piece is the only one that may move.
  const from = can ? (s.mustContinue ?? picked) : null;
  const targets = useMemo(() => {
    if (from === null || me === null) return new Set<number>();
    const out = new Set<number>();
    for (let to = 0; to < 64; to++) if (checkers.applyMove(s, { from, to }, me)) out.add(to);
    return out;
  }, [s, from, me]);
  // Show the board from each player's side.
  const order = useMemo(() => {
    const cells = Array.from({ length: 64 }, (_, i) => i);
    return me === 1 ? cells.reverse() : cells;
  }, [me]);
  return (
    <div className="mx-auto grid w-full max-w-md grid-cols-8 overflow-hidden rounded-xl border-4 border-cg-slate">
      {order.map((i) => {
        const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
        const piece = s.board[i];
        const selected = from === i;
        const target = targets.has(i);
        const label = `Row ${Math.floor(i / 8) + 1}, column ${(i % 8) + 1}${piece ? `, ${COLOR_NAMES[piece.p]}${piece.king ? ' king' : ''}` : ''}${selected ? ', selected' : ''}${target ? ', you can move here' : ''}`;
        return (
          <button key={i} type="button" disabled={!can || !dark} aria-label={label} aria-pressed={selected}
                  onClick={() => {
                    if (target && from !== null) { play({ from, to: i }); setPicked(null); }
                    else if (piece && piece.p === me && s.mustContinue === null) setPicked(i);
                    else setPicked(null);
                  }}
                  className={`flex aspect-square min-h-11 items-center justify-center p-0 ${dark ? 'bg-cg-slate/70' : 'bg-cg-sand'} ${selected ? 'ring-4 ring-inset ring-cg-amber-bright' : ''} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white disabled:cursor-default`}>
            {piece && (
              <span aria-hidden="true" className={`flex h-4/5 w-4/5 items-center justify-center rounded-full border-2 border-white text-lg font-bold text-cg-ink ${COLORS[piece.p]}`}>
                {piece.king ? '♔' : ''}
              </span>
            )}
            {!piece && target && <span aria-hidden="true" className="h-1/3 w-1/3 rounded-full bg-cg-amber-bright ring-2 ring-white" />}
          </button>
        );
      })}
    </div>
  );
}

interface SharedGameProps {
  gameId: SharedGameId;
  call: DailyCall | null;
  participants: Map<string, GameParticipant>;
  /** Back to the game list. */
  onExit: () => void;
}

/** One play-together game. Renders inside ArcadeMode's shell (no overlay of its own). */
export function SharedGame({ gameId, call, participants, onExit }: SharedGameProps) {
  const { game, state, seq, role, players, opponentId, opponentLeft, play, reset } = useSharedGame(gameId, call, participants);
  const nameOf = (id: string | null) => (id ? participants.get(id)?.odName || 'Your partner' : 'Your partner');
  // Names for player 0 / player 1 as this device shows them.
  const names: Names = [
    role === 0 ? 'You' : nameOf(players.host),
    role === 1 ? 'You' : nameOf(players.guest),
  ];
  const opponentName = nameOf(opponentId);
  const connected = !!players.guest;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = state as any;
  const talk = COOP_GAMES.has(gameId);
  const wide = gameId === 'jigsaw' || gameId === 'bridge-builder' || gameId === 'colour-mixers' || gameId === 'spot-it';
  const mark = (p: number) => (gameId === 'tic-tac-toe' ? (p === 0 ? 'X' : 'O') : COLOR_NAMES[p]);
  return (
    <div className={`mx-auto flex w-full flex-col ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      {/* On phones the other person's video sits top-right: keep text clear of it. */}
      <div className="min-h-[8.5rem] pr-28 md:min-h-0 md:pr-0">
        <div className="flex items-center justify-between gap-3">
          <h2 id="game-title" className={`text-2xl font-bold ${INK}`}>{game.title}</h2>
          <button type="button" onClick={onExit} aria-label="Leave game"
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${BORDER} ${SURFACE} p-0 ${INK} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]`}>
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
        <p className={`mt-1 text-base ${MUTED}`}>{game.howTo}</p>
        {connected && (
          <p className={`mt-1 text-base ${MUTED}`}>
            {role === null
              ? <>{names[0]} and {names[1]} are playing.</>
              : talk
              ? <><span className="font-semibold">You</span> and <span className="font-semibold">{opponentName}</span>, together</>
              : <><span className="font-semibold">You</span> ({mark(role)}) vs <span className="font-semibold">{opponentName}</span> ({mark(1 - role)})</>}
          </p>
        )}
      </div>

      {opponentLeft && (
        <div role="status" className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <p className={`text-lg font-bold ${INK}`}>{opponentName} left the game.</p>
          <button type="button" onClick={onExit} className={PRIMARY_BTN}>Back to games</button>
        </div>
      )}

      <div className="mt-4">
        {!connected && <p className={`text-center text-lg ${INK}`}>Waiting for someone to join the call…</p>}
        {connected && !s && <p className={`text-center text-lg ${INK}`}>Getting the game ready…</p>}
        {connected && s && (
          <div className="space-y-4">
            {!talk && <Status outcome={s.outcome} turn={s.turn} me={role} names={names} />}
            {gameId === 'tic-tac-toe' && <TicTacToeBoard s={s} me={role} play={play} />}
            {gameId === 'connect-four' && <ConnectFourBoard s={s} me={role} play={play} />}
            {gameId === 'dots-and-boxes' && <DotsBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'memory-match' && <MemoryBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'checkers' && <CheckersBoard key={seq} s={s} me={role} play={play} />}
            {gameId === 'question-jar' && <QuestionJarBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'story-stones' && <StoryStonesBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'word-hunt' && <WordHuntBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'jigsaw' && <JigsawBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'bridge-builder' && <BridgeBuilderBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'colour-mixers' && <ColourMixersBoard s={s} me={role} play={play} names={names} />}
            {gameId === 'spot-it' && <SpotItBoard s={s} me={role} play={play} names={names} />}
            {s.outcome !== null && role !== null && !OWN_RESTART.has(gameId) && (
              <div className="text-center">
                <button type="button" onClick={reset} className={`${PRIMARY_BTN} min-h-16 px-8`}>
                  {gameId === 'story-stones' ? 'New story' : 'Play again'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Co-op games: nobody wins, so no score or "your turn" banner from Status. */
const COOP_GAMES = new Set<SharedGameId>(['question-jar', 'story-stones', 'word-hunt', 'jigsaw', 'bridge-builder', 'colour-mixers', 'spot-it']);
/** Games with their own "new puzzle" controls instead of "Play again". */
const OWN_RESTART = new Set<SharedGameId>(['word-hunt', 'jigsaw', 'bridge-builder', 'colour-mixers', 'spot-it']);

export type GameGroup = 'talk' | 'race' | 'puzzle' | 'board';
export const SHARED_GAMES: { id: SharedGameId; title: string; icon: LucideIcon; group: GameGroup }[] = [
  { id: 'question-jar', title: 'Question Jar', icon: MessageCircleQuestion, group: 'talk' },
  { id: 'story-stones', title: 'Story Stones', icon: BookOpen, group: 'talk' },
  { id: 'spot-it', title: 'Spot It Together', icon: ScanSearch, group: 'talk' },
  { id: 'drone-race', title: 'Solar Sprint', icon: Drone, group: 'race' },
  { id: 'puck-pond', title: 'Puck Pond', icon: Snowflake, group: 'race' },
  { id: 'river-run', title: 'River Run', icon: Waves, group: 'race' },
  { id: 'jigsaw', title: 'Jigsaw Together', icon: Puzzle, group: 'puzzle' },
  { id: 'word-hunt', title: 'Word Hunt', icon: WholeWord, group: 'puzzle' },
  { id: 'bridge-builder', title: 'Bridge Builder', icon: Waypoints, group: 'puzzle' },
  { id: 'colour-mixers', title: 'Colour Mixers', icon: Palette, group: 'puzzle' },
  { id: 'tic-tac-toe', title: 'Tic Tac Toe', icon: Grid3x3, group: 'board' },
  { id: 'connect-four', title: 'Four in a Row', icon: CircleDot, group: 'board' },
  { id: 'checkers', title: 'Checkers', icon: Crown, group: 'board' },
  { id: 'dots-and-boxes', title: 'Dots and Boxes', icon: PenLine, group: 'board' },
  { id: 'memory-match', title: 'Memory Match', icon: Brain, group: 'board' },
];
