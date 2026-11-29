'use client';

/**
 * Play-together games over a Daily call.
 *
 * Sync model (host authority): the participant with the smaller Daily
 * session id is the host and player 1 ("you go first"); the other is
 * player 2. Every move goes through the host, which checks it with the
 * game's pure rules (lib/games) and broadcasts the full state with an
 * increasing sequence number. A guest that joins late or reconnects says
 * "hello" until it receives the state. States are small (< 4 KB, Daily's
 * app-message limit).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { X, CircleDot, Crown, PenLine, Brain, type LucideIcon } from 'lucide-react';
import { GAMES, type Player } from '@/lib/games';
import { COLS, ROWS, type C4State } from '@/lib/games/connect-four';
import { N, type DBState } from '@/lib/games/dots-and-boxes';
import type { MMState } from '@/lib/games/memory-match';
import type { CKState } from '@/lib/games/checkers';

type Msg =
  | { type: 'cg-game'; game: string; kind: 'hello' }
  | { type: 'cg-game'; game: string; kind: 'move'; move: unknown }
  | { type: 'cg-game'; game: string; kind: 'state'; state: unknown; seq: number }
  | { type: 'cg-game'; game: string; kind: 'reset' };

function useSharedGame(gameId: string, call: DailyCall | null) {
  const game = GAMES[gameId];
  const [state, setState] = useState<unknown>(null);
  const [seq, setSeq] = useState(0);
  const stateRef = useRef<{ state: unknown; seq: number }>({ state: null, seq: 0 });

  const ids = call ? (() => {
    const ps = call.participants();
    const local = ps.local?.session_id;
    const remote = Object.values(ps).find((p) => !p.local)?.session_id;
    return { local, remote };
  })() : { local: undefined, remote: undefined };
  const isHost = !!ids.local && (!ids.remote || ids.local < ids.remote);
  const me: Player = isHost ? 0 : 1;

  const send = useCallback((msg: Msg) => {
    try { call?.sendAppMessage(msg, '*'); } catch { /* not joined yet */ }
  }, [call]);

  const publish = useCallback((next: unknown) => {
    const s = stateRef.current.seq + 1;
    stateRef.current = { state: next, seq: s };
    setState(next);
    setSeq(s);
    send({ type: 'cg-game', game: gameId, kind: 'state', state: next, seq: s });
  }, [gameId, send]);

  // Host starts the game.
  useEffect(() => {
    if (isHost && stateRef.current.state === null) publish(game.init(Date.now() % 2147483647));
  }, [isHost, game, publish]);

  // Guest asks for the state until it has one.
  useEffect(() => {
    if (isHost) return;
    const ask = () => { if (stateRef.current.state === null) send({ type: 'cg-game', game: gameId, kind: 'hello' }); };
    ask();
    const id = window.setInterval(ask, 2000);
    return () => window.clearInterval(id);
  }, [isHost, gameId, send]);

  useEffect(() => {
    if (!call) return;
    const onMsg = (ev: { data?: unknown }) => {
      const m = ev?.data as Msg | undefined;
      if (!m || m.type !== 'cg-game' || m.game !== gameId) return;
      if (isHost) {
        if (m.kind === 'hello') send({ type: 'cg-game', game: gameId, kind: 'state', state: stateRef.current.state, seq: stateRef.current.seq });
        if (m.kind === 'move') {
          const next = game.applyMove(stateRef.current.state, m.move, 1);
          if (next) publish(next);
        }
        if (m.kind === 'reset') publish(game.init(Date.now() % 2147483647));
      } else if (m.kind === 'state' && m.seq > stateRef.current.seq && m.state) {
        stateRef.current = { state: m.state, seq: m.seq };
        setState(m.state);
        setSeq(m.seq);
      }
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [call, gameId, game, isHost, publish, send]);

  const play = useCallback((move: unknown) => {
    if (isHost) {
      const next = game.applyMove(stateRef.current.state, move, 0);
      if (next) publish(next);
    } else {
      send({ type: 'cg-game', game: gameId, kind: 'move', move });
    }
  }, [isHost, game, gameId, publish, send]);

  const reset = useCallback(() => {
    if (isHost) publish(game.init(Date.now() % 2147483647));
    else send({ type: 'cg-game', game: gameId, kind: 'reset' });
  }, [isHost, game, gameId, publish, send]);

  return { game, state, seq, me, isHost, play, reset, connected: !!ids.remote };
}

// ---------------------------------------------------------------------------

// Game pieces are decoration (non-text), so the bright hues are fine here.
const COLORS = ['bg-cg-sage-bright', 'bg-cg-amber-bright'];
// Token colours with fallbacks: this dialog also opens on parent call pages.
const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
const MUTED = 'text-[var(--portal-muted,var(--muted-foreground))]';
const NAMES = ['Green', 'Gold'];

function Status({ outcome, turn, me }: { outcome: unknown; turn: Player; me: Player }) {
  let text: string;
  if (outcome === 'draw') text = "It's a tie.";
  else if (outcome === 0 || outcome === 1) text = outcome === me ? 'You won. Nice one!' : 'They won this one.';
  else text = turn === me ? 'Your turn' : 'Their turn…';
  return <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{text}</p>;
}

function ConnectFourBoard({ s, me, play }: { s: C4State; me: Player; play: (m: unknown) => void }) {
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

function DotsBoard({ s, me, play }: { s: DBState; me: Player; play: (m: unknown) => void }) {
  const cell = 'h-12 w-12 sm:h-14 sm:w-14';
  const can = s.turn === me && s.outcome === null;
  const Line = ({ kind, index, horizontal }: { kind: 'h' | 'v'; index: number; horizontal: boolean }) => {
    const owner = (kind === 'h' ? s.h : s.v)[index];
    return (
      <button type="button" disabled={!can || owner !== null} onClick={() => play({ kind, index })}
              aria-label={`${horizontal ? 'Across' : 'Down'} line ${index + 1}${owner !== null ? ', drawn' : ''}`}
              className={`${horizontal ? 'h-3 w-12 sm:w-14' : 'h-12 w-3 sm:h-14'} rounded-full ${owner === null ? 'bg-cg-slate/20 hover:bg-cg-slate/50' : COLORS[owner]} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cg-sage`} />
    );
  };
  return (
    <div className="mx-auto inline-flex flex-col items-center">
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
      <p className={`mt-3 text-lg font-semibold ${INK}`}>Boxes — {NAMES[0]}: {s.score[0]} · {NAMES[1]}: {s.score[1]}</p>
    </div>
  );
}

function MemoryBoard({ s, me, play }: { s: MMState; me: Player; play: (m: unknown) => void }) {
  const can = s.turn === me && s.outcome === null;
  useEffect(() => {
    if (can && s.open.length === 2) {
      const t = window.setTimeout(() => play({ kind: 'hide' }), 1200);
      return () => window.clearTimeout(t);
    }
  }, [can, s.open.length, play]);
  return (
    <div>
      <div className="mx-auto grid max-w-md grid-cols-4 gap-2">
        {s.cards.map((face, i) => {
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
      <p className={`mt-3 text-center text-lg font-semibold ${INK}`}>Pairs — {NAMES[0]}: {s.score[0]} · {NAMES[1]}: {s.score[1]}</p>
    </div>
  );
}

function CheckersBoard({ s, me, play }: { s: CKState; me: Player; play: (m: unknown) => void }) {
  const [from, setFrom] = useState<number | null>(null);
  const can = s.turn === me && s.outcome === null;
  // Show the board from each player's side.
  const order = useMemo(() => {
    const cells = Array.from({ length: 64 }, (_, i) => i);
    return me === 0 ? cells : cells.reverse();
  }, [me]);
  return (
    <div className="mx-auto grid max-w-md grid-cols-8 overflow-hidden rounded-xl border-4 border-cg-slate">
      {order.map((i) => {
        const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
        const piece = s.board[i];
        const selected = from === i;
        const label = `Row ${Math.floor(i / 8) + 1}, column ${(i % 8) + 1}${piece ? `, ${NAMES[piece.p]}${piece.king ? ' king' : ''}` : ''}${selected ? ', selected' : ''}`;
        return (
          <button key={i} type="button" disabled={!can || !dark} aria-label={label} aria-pressed={selected}
                  onClick={() => {
                    if (piece && piece.p === me) setFrom(i);
                    else if (from !== null) { play({ from, to: i }); setFrom(null); }
                  }}
                  className={`flex aspect-square items-center justify-center ${dark ? 'bg-cg-slate/70' : 'bg-cg-sand'} ${selected ? 'ring-4 ring-inset ring-cg-amber-bright' : ''} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white`}>
            {piece && (
              <span aria-hidden="true" className={`flex h-4/5 w-4/5 items-center justify-center rounded-full border-2 border-white text-lg font-bold text-cg-ink ${COLORS[piece.p]}`}>
                {piece.king ? '♔' : ''}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SharedGame({ gameId, call, onExit }: { gameId: string; call: DailyCall | null; onExit: () => void }) {
  const { game, state, me, play, reset, connected } = useSharedGame(gameId, call);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = state as any;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="game-title"
         className="fixed inset-0 z-[110] flex flex-col bg-[var(--portal-background,var(--background))] p-4">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <h2 id="game-title" className={`text-2xl font-bold ${INK}`}>{game.title}</h2>
        <button type="button" onClick={onExit} aria-label="Leave game"
                className={`flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--portal-border,var(--border))] bg-[var(--portal-surface,var(--card))] p-0 ${INK} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]`}>
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>
      <p className={`mx-auto mt-1 max-w-md text-center text-base ${MUTED}`}>{game.howTo}</p>
      <p className={`mx-auto mt-1 text-base ${MUTED}`}>You are <span className="font-semibold">{NAMES[me]}</span></p>
      <div className="mt-4 flex-1 overflow-auto">
        {!connected && <p className={`text-center text-lg ${INK}`}>Waiting for someone to join the call…</p>}
        {connected && !s && <p className={`text-center text-lg ${INK}`}>Getting the game ready…</p>}
        {connected && s && (
          <div className="space-y-4">
            <Status outcome={s.outcome} turn={s.turn} me={me} />
            {gameId === 'connect-four' && <ConnectFourBoard s={s} me={me} play={play} />}
            {gameId === 'dots-and-boxes' && <DotsBoard s={s} me={me} play={play} />}
            {gameId === 'memory-match' && <MemoryBoard s={s} me={me} play={play} />}
            {gameId === 'checkers' && <CheckersBoard s={s} me={me} play={play} />}
            {s.outcome !== null && (
              <div className="text-center">
                <button type="button" onClick={reset}
                        className="min-h-16 rounded-3xl bg-[var(--portal-primary)] px-8 py-3 text-lg font-bold text-white hover:bg-[var(--portal-primary-hover)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-secondary)]">
                  Play again
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const SHARED_GAMES: { id: string; title: string; icon: LucideIcon }[] = [
  { id: 'connect-four', title: 'Four in a Row', icon: CircleDot },
  { id: 'checkers', title: 'Checkers', icon: Crown },
  { id: 'dots-and-boxes', title: 'Dots and Boxes', icon: PenLine },
  { id: 'memory-match', title: 'Memory Match', icon: Brain },
];
