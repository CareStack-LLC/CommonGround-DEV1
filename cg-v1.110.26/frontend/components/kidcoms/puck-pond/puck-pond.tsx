'use client';

/**
 * Puck Pond: air hockey on a frozen pond, on a call. A friendly match
 * (first to 5, nothing saved) or Keep It In (feed the fish together, no
 * goals). See pond-core.ts for how the stone is shared between devices.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { ChevronLeft, Fish, Timer, Trophy, X } from 'lucide-react';
import { choosePlayers, makeEpoch } from '../games/game-sync';
import {
  FISH_REST_S, GIANT_SCALE, KEEP_FEEDS, KEEP_SECONDS, PADDLE_MAX_SPEED, POND, POWER_GAP_S, POWER_INFO, POWER_KINDS, PUCK_R,
  SNOWMAN_R, SNOWMEN_GAP_S, SNOWMEN_LIFE_S, TOKEN_LIFE_S, TOKEN_R, WIDE_MOUTH, WIN_GOALS,
  acceptPuck, clampPaddle, crossed, fishPaths, fishTouched, halfOf, homeOf, paddleRFor, puckMsg, r3, readPuckMsg,
  serveSpot, shotOf, sideOf, snowmenSpots, speedFor, stepPuck, tokenSpot,
  type Bumper, type Help, type Mode, type Ownership, type Paddle, type PowerKind, type Puck, type PuckMsg, type Role, type Shot, type StepOpts,
} from './pond-core';
import { PLAYER_COLOUR_NAMES, PondView, colourOf } from './pond-view';

interface Participant { odId: string; odName: string; isLocal: boolean }
interface Props {
  call: DailyCall | null;
  participants: Map<string, Participant>;
  onExit: () => void;
}

type Phase = 'lobby' | 'countdown' | 'playing' | 'results';
interface Setup { mode: Mode; help: Help; at: number; by: string }
interface GoInfo { game: string; mode: Mode; help: Help; seed: number; serve: Role; solo: boolean }
interface Seen { ready: boolean; seen: number }
interface Hud { mine: number; theirs: number; fed: number; left: number; paused: boolean; chips: { key: string; text: string; colour: string }[] }
type Outcome = { mode: 'match'; mine: number; theirs: number; stats: Live['stats'] } | { mode: 'keep'; fed: number; timeUp: boolean };

const LOBBY_EVERY_MS = 1500;
const PUCK_EVERY_MS = 50;
const PAD_EVERY_MS = 66;
const HAND_RESEND_MS = 250;
const COUNTDOWN_MS = 3000;
const PAUSE_AFTER_MS = 2500;
const ASSUMED_LAG_S = 0.06;
const SUBSTEPS = 4;
const KEY_SPEED = 2.4;

const INK = '#12355B';
const BTN = 'min-h-12 rounded-2xl px-5 text-base font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12355B]';
/** Square icon buttons (no side padding, so the icon keeps its size). */
const ICON_BTN = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12355B]';
const clock = () => Date.now();

/** One player's side of the scoreboard: colour, name, big score and goal dots. */
function ScoreSide({ name, score, colour, lead }: { name: string; score: number; colour: string; lead: boolean }) {
  return (
    <div className="flex min-w-[5.5rem] flex-col items-center px-2 pb-1.5 pt-1">
      <span className="mb-0.5 h-1.5 w-full rounded-full" style={{ background: colour }} />
      <span className="max-w-[7rem] truncate text-xs font-bold uppercase tracking-wider text-white/85">{name}</span>
      <span key={score} className={`text-4xl font-black leading-none text-white motion-safe:animate-[bounce_0.5s_ease-out_1] ${lead ? 'drop-shadow-[0_0_8px_rgba(255,255,255,0.6)]' : ''}`}
            style={{ fontFamily: 'var(--font-kid-heading)' }}>{score}</span>
      <span className="mt-1 flex gap-1">
        {Array.from({ length: WIN_GOALS }, (_, i) => (
          <span key={i} className="h-2.5 w-2.5 rounded-full border border-white/50" style={i < score ? { background: colour, borderColor: colour } : undefined} />
        ))}
      </span>
    </div>
  );
}

function Scoreboard({ mine, theirs, myColour, theirColour, partnerName }: { mine: number; theirs: number; myColour: string; theirColour: string; partnerName: string }) {
  const close = Math.max(mine, theirs) === WIN_GOALS - 1;
  return (
    <div className="inline-flex flex-col items-center rounded-2xl border-2 border-white/40 bg-[#12355B]/95 shadow-lg">
      <div className="flex items-center">
        <ScoreSide name="You" score={mine} colour={myColour} lead={mine > theirs} />
        <span className="text-2xl font-black text-white/60">:</span>
        <ScoreSide name={partnerName} score={theirs} colour={theirColour} lead={theirs > mine} />
      </div>
      {close && (
        <span className="-mt-0.5 mb-1.5 rounded-full bg-[#F7D046] px-2.5 py-0.5 text-xs font-black uppercase tracking-wider text-[#12355B] motion-safe:animate-pulse">
          {mine === theirs ? 'Next goal wins' : 'Match point'}
        </span>
      )}
    </div>
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Everything the game loop and the message handler share (kept out of React state). */
interface Live {
  go: GoInfo;
  role: Role;
  own: Ownership;
  p: Puck;
  err: [number, number];
  pad: Paddle;
  target: [number, number];
  mateR: number;
  matePads: { x: number; y: number; at: number }[];
  against: number;
  mateAgainst: number;
  fed: number;
  mateFed: number;
  fishRest: number[];
  fedAt: number[];
  frozenUntil: number;
  pendingHand: PuckMsg | null;
  lastHandSend: number;
  lastHeard: number;
  played: number; // seconds of unpaused play
  waveUntil: number;
  events: LiveEvent[];
  /** Who hit the stone last, and how often it bounced since (for "bank shot"). */
  lastHit: Role | null;
  bounces: number;
  /** Power-ups on the ice, snowmen, and when each player's powers run out (in `played` seconds). */
  tokens: { id: number; what: PowerKind; x: number; y: number; born: number }[];
  snowmen: { id: number; list: Bumper[]; born: number }[];
  powers: Record<PowerKind, [number, number]>;
  streak: { who: Role | null; n: number };
  /** Host only: when the next surprises are due, and the next id. */
  nextPower: number;
  nextSnow: number;
  nextId: number;
  /** Highlights for the results screen. */
  stats: { rockets: number; banks: number; powers: number; best: number };
}
type LiveEvent =
  | { goal: 'me' | 'mate'; shot: Shot; pts: number }
  | { hole: true }
  | { fed: true }
  | { power: PowerKind; to: Role; x: number; y: number }
  | { snow: true };

const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** " 2 rocket shots, 1 bank shot, 3 power-ups. Best streak: 3 in a row." */
function highlights(st: Live['stats']): string {
  const bits = [st.rockets && plural(st.rockets, 'rocket shot'), st.banks && plural(st.banks, 'bank shot'), st.powers && plural(st.powers, 'power-up')].filter(Boolean);
  return (bits.length ? ` ${bits.join(', ')}.` : '') + (st.best >= 2 ? ` Best streak: ${st.best} in a row.` : '');
}
/** The parts of the physics that power-ups and snowmen change. */
function arena(L: Live): Pick<StepOpts, 'open' | 'mouths' | 'bumpers'> {
  const t = L.played, p = L.powers;
  return {
    open: [!(p.shield[0] > t), !(p.shield[1] > t)],
    // A "wide goal" won by one player widens the OTHER player's goal.
    mouths: [p.wide[1] > t ? WIDE_MOUTH : POND.mouth, p.wide[0] > t ? WIDE_MOUTH : POND.mouth],
    bumpers: L.snowmen.filter((sm) => t - sm.born < SNOWMEN_LIFE_S).flatMap((sm) => sm.list),
  };
}
function applyPower(L: Live, what: PowerKind, to: Role) {
  L.powers[what][to] = L.played + POWER_INFO[what].seconds;
}

export function PuckPond({ call, participants, onExit }: Props) {
  const { localId, players, partner } = useMemo(() => {
    const list = Array.from(participants.values());
    return {
      localId: list.find((p) => p.isLocal)?.odId ?? null,
      players: choosePlayers(list.map((p) => p.odId)),
      partner: list.find((p) => !p.isLocal) ?? null,
    };
  }, [participants]);
  const isHost = !!localId && localId === players.host;
  const role: Role = isHost ? 0 : 1;
  const mateRole: Role = role === 0 ? 1 : 0;
  const partnerName = partner?.odName || 'Your partner';

  const [phase, setPhase] = useState<Phase>('lobby');
  const [ready, setReady] = useState(false);
  const [setup, setSetup] = useState<Setup>({ mode: 'match', help: null, at: 0, by: '' });
  const [mate, setMate] = useState<Seen | null>(null);
  const [mateLeft, setMateLeft] = useState(false);
  const [go, setGo] = useState<GoInfo | null>(null);
  const [count, setCount] = useState(3);
  const [hud, setHud] = useState<Hud>({ mine: 0, theirs: 0, fed: 0, left: KEEP_SECONDS, paused: false, chips: [] });
  const [toast, setToast] = useState<{ text: string; sub?: string[]; colour?: string; big?: boolean; at: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const send = useCallback((m: PuckMsg) => {
    try { call?.sendAppMessage(puckMsg(m), '*'); } catch { /* not joined */ }
  }, [call]);

  const st = useRef({ phase: phase as Phase, ready, setup, go });
  useEffect(() => { st.current = { phase, ready, setup, go }; });
  const live = useRef<Live | null>(null);

  const startGame = useCallback((g: GoInfo) => {
    const me = role;
    const [hx, hy] = homeOf(me);
    const [sx, sy] = serveSpot(g.serve);
    const paths = fishPaths(g.seed);
    live.current = {
      go: g, role: me, own: { hand: 0, owner: g.serve }, p: { x: sx, y: sy, vx: 0, vy: 0 }, err: [0, 0],
      pad: { x: hx, y: hy, vx: 0, vy: 0, r: paddleRFor(me, g.help) }, target: [hx, hy], mateR: paddleRFor(me === 0 ? 1 : 0, g.help),
      matePads: [], against: 0, mateAgainst: 0, fed: 0, mateFed: 0,
      fishRest: paths.map(() => 0), fedAt: paths.map(() => -1), frozenUntil: 0, pendingHand: null, lastHandSend: 0,
      lastHeard: performance.now(), played: 0, waveUntil: 0, events: [],
      lastHit: null, bounces: 0, tokens: [], snowmen: [],
      powers: { giant: [0, 0], wide: [0, 0], double: [0, 0], shield: [0, 0] },
      streak: { who: null, n: 0 }, nextPower: between([8, 12]), nextSnow: between([16, 24]), nextId: 1,
      stats: { rockets: 0, banks: 0, powers: 0, best: 0 },
    };
    if (process.env.NODE_ENV === 'development') {
      // For the two-player dev harness: lets a test script look inside and hand out powers.
      (window as unknown as Record<string, unknown>)[`__puckPond${me}`] = live.current;
    }
    setGo(g);
    setOutcome(null);
    setReady(false);
    setHud({ mine: 0, theirs: 0, fed: 0, left: KEEP_SECONDS, paused: false, chips: [] });
    setPhase('countdown');
  }, [role]);

  // ── Messages ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!call) return;
    const onMsg = (ev: { data?: unknown; fromId?: string }) => {
      const m = readPuckMsg(ev?.data);
      if (!m || !ev.fromId || ev.fromId === localId) return;
      const cur = st.current;
      const L = live.current;
      const now = performance.now();
      if (L && 'game' in m && m.game === L.go.game) L.lastHeard = now;
      switch (m.kind) {
        case 'lobby':
          setMateLeft(false);
          setMate({ ready: m.ready, seen: clock() });
          // Back in the lobby while we play: they left this game. (Not
          // during the countdown: a lobby message sent just before 'go' can
          // still be on its way.)
          if (cur.phase === 'playing') setMateLeft(true);
          break;
        case 'setup':
          if (m.at > cur.setup.at || (m.at === cur.setup.at && ev.fromId > cur.setup.by)) setSetup({ mode: m.mode, help: m.help, at: m.at, by: ev.fromId });
          break;
        case 'go':
          if (ev.fromId === players.host && (cur.phase === 'lobby' || cur.phase === 'results' || (cur.phase === 'countdown' && cur.go?.game !== m.game))) {
            setMateLeft(false);
            startGame({ game: m.game, mode: m.mode, help: m.help, seed: m.seed, serve: m.serve, solo: false });
          }
          break;
        case 'pad':
          if (!L || m.game !== L.go.game) break;
          L.matePads.push({ x: m.x, y: m.y, at: now });
          if (L.matePads.length > 8) L.matePads.shift();
          L.mateAgainst = Math.max(L.mateAgainst, m.against);
          L.mateFed = Math.max(L.mateFed, m.fed);
          break;
        case 'puck': {
          if (!L || m.game !== L.go.game || !acceptPuck(L.own, L.role, m)) break;
          const shown: [number, number] = [L.p.x + L.err[0], L.p.y + L.err[1]];
          const np: Puck = { x: m.x, y: m.y, vx: m.vx, vy: m.vy };
          // The message is a moment old: slide it on by about one trip.
          if (m.owner !== L.role) stepPuck(np, ASSUMED_LAG_S, { maxSpeed: 10, ...arena(L) });
          L.own = { hand: m.hand, owner: m.owner };
          L.lastHit = m.by;
          if (m.owner === L.role) L.bounces = 0;
          L.p = np;
          L.err = [shown[0] - np.x, shown[1] - np.y];
          if (L.pendingHand && L.pendingHand.kind === 'puck' && m.hand >= L.pendingHand.hand) L.pendingHand = null;
          break;
        }
        case 'goal': {
          if (!L || m.game !== L.go.game || m.against <= L.mateAgainst) break;
          const pts = m.against - L.mateAgainst;
          L.mateAgainst = m.against;
          if (pts > 1) L.powers.double[L.role] = 0; // my double goal is used up
          L.events.push({ goal: 'me', shot: m.shot, pts });
          break;
        }
        case 'spawn': {
          if (!L || m.game !== L.go.game || ev.fromId !== players.host) break;
          if (m.what === 'snowmen') {
            L.snowmen.push({ id: m.id, list: [{ x: m.x, y: m.y, r: SNOWMAN_R }, { x: -m.x, y: -m.y, r: SNOWMAN_R }], born: L.played });
            L.events.push({ snow: true });
          } else {
            L.tokens.push({ id: m.id, what: m.what, x: m.x, y: m.y, born: L.played });
          }
          break;
        }
        case 'power': {
          if (!L || m.game !== L.go.game) break;
          const tk = L.tokens.find((x) => x.id === m.id);
          L.tokens = L.tokens.filter((x) => x.id !== m.id);
          applyPower(L, m.what, m.to);
          L.events.push({ power: m.what, to: m.to, x: tk?.x ?? 0, y: tk?.y ?? 0 });
          break;
        }
        case 'fed':
          if (!L || m.game !== L.go.game) break;
          L.mateFed = Math.max(L.mateFed, m.fed);
          L.fishRest[m.fish] = L.played + FISH_REST_S;
          L.fedAt[m.fish] = L.played;
          L.events.push({ fed: true });
          break;
        case 'leave':
          setMateLeft(true);
          setMate(null);
          break;
      }
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [call, localId, players.host, startGame]);

  useEffect(() => () => send({ kind: 'leave' }), [send]);

  // Lobby: share choices now and every so often (so a late joiner catches up).
  useEffect(() => {
    if (phase !== 'lobby') return;
    const share = () => {
      send({ kind: 'lobby', ready: st.current.ready });
      const s = st.current.setup;
      if (s.at > 0) send({ kind: 'setup', mode: s.mode, help: s.help, at: s.at });
    };
    share();
    const id = window.setInterval(share, LOBBY_EVERY_MS);
    return () => window.clearInterval(id);
  }, [phase, ready, setup, send]);

  const setupRef = useRef(setup);
  useEffect(() => { setupRef.current = setup; }, [setup]);
  const chooseSetup = (change: { mode?: Mode; help?: Help }) => {
    const cur = setupRef.current;
    const next: Setup = {
      mode: change.mode ?? cur.mode, help: change.help !== undefined ? change.help : cur.help,
      at: Math.max(clock(), cur.at + 1), by: localId ?? '',
    };
    setupRef.current = next;
    setSetup(next);
    send({ kind: 'setup', mode: next.mode, help: next.help, at: next.at });
  };

  const [now, setNow] = useState(clock);
  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  const mateFresh = !!mate && now - mate.seen < LOBBY_EVERY_MS * 3;

  // Host starts once when both are ready; one game id per start.
  const sentGo = useRef<string | null>(null);
  const goTimer = useRef<number | null>(null);
  useEffect(() => {
    if (phase === 'lobby' && !ready) sentGo.current = null;
    if (!isHost || phase !== 'lobby' || !ready || !mate?.ready || !mateFresh || sentGo.current) return;
    const g: GoInfo = {
      game: makeEpoch(), mode: setup.mode, help: setup.help, seed: Math.floor(Math.random() * 2 ** 31),
      serve: setup.help ?? (Math.random() < 0.5 ? 0 : 1), solo: false,
    };
    sentGo.current = g.game;
    send({ kind: 'go', game: g.game, mode: g.mode, help: g.help, seed: g.seed, serve: g.serve });
    goTimer.current = window.setTimeout(() => startGame(g), 120);
  }, [isHost, phase, ready, mate, mateFresh, setup, send, startGame]);
  useEffect(() => () => { if (goTimer.current !== null) window.clearTimeout(goTimer.current); }, []);

  // ── Play ───────────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<PondView | null>(null);
  const keys = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!go || !canvasRef.current) return;
    const L = live.current;
    if (!L) return;
    let alive = true, raf = 0;
    const view = new PondView(canvasRef.current, { role, mode: go.mode, seed: go.seed, paths: fishPaths(go.seed), reducedMotion: prefersReducedMotion() });
    viewRef.current = view;
    const fit = () => { const c = canvasRef.current; if (c) view.resize(c.clientWidth, c.clientHeight); };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvasRef.current);
    const paths = fishPaths(go.seed);
    const solo = go.solo;
    const begin = performance.now();
    let last = begin, lastPuck = 0, lastPad = 0, lastHud = 0, started = false, ended = false;

    const sendPuck = () => {
      send({ kind: 'puck', game: go.game, hand: L.own.hand, owner: L.own.owner, x: r3(L.p.x), y: r3(L.p.y), vx: r3(L.p.vx), vy: r3(L.p.vy), by: L.lastHit });
    };
    const finish = (o: Outcome) => {
      if (ended) return;
      ended = true;
      window.setTimeout(() => { if (alive) { setOutcome(o); setPhase('results'); } }, 1300);
    };

    const loop = (frameT: number) => {
      // A frame's timestamp can be a little before `begin`.
      const t = Math.max(frameT, last);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (!started) {
        const left = COUNTDOWN_MS - (t - begin);
        setCount(Math.max(0, Math.ceil(left / 1000)));
        if (left <= 0) { started = true; setPhase('playing'); }
      }
      const paused = !solo && t - L.lastHeard > PAUSE_AFTER_MS;

      // A giant paddle while that power lasts.
      L.pad.r = paddleRFor(L.role, go.help) * (L.powers.giant[L.role] > L.played ? GIANT_SCALE : 1);
      // My paddle: chase the finger (or keys), never faster than a real arm.
      const prev: [number, number] = [L.pad.x, L.pad.y];
      if (keys.current.x || keys.current.y) {
        const f = sideOf(L.role);
        L.target = clampPaddle(L.role, L.target[0] + keys.current.x * KEY_SPEED * dt * f, L.target[1] + keys.current.y * KEY_SPEED * dt * f, L.pad.r);
      }
      let dx = L.target[0] - L.pad.x, dy = L.target[1] - L.pad.y;
      const d = Math.hypot(dx, dy), maxStep = PADDLE_MAX_SPEED * dt;
      if (d > maxStep && d > 0) { dx *= maxStep / d; dy *= maxStep / d; }
      [L.pad.x, L.pad.y] = clampPaddle(L.role, L.pad.x + dx, L.pad.y + dy, L.pad.r);
      L.pad.vx = dt > 0 ? (L.pad.x - prev[0]) / dt : 0;
      L.pad.vy = dt > 0 ? (L.pad.y - prev[1]) / dt : 0;

      const live2 = started && !paused && !ended;
      if (live2) L.played += dt;
      const mine = L.own.owner === L.role;
      if (live2 && t > L.frozenUntil) {
        const h = dt / SUBSTEPS;
        let hit = false;
        for (let i = 1; i <= SUBSTEPS; i += 1) {
          const k = i / SUBSTEPS;
          const paddle = mine ? { ...L.pad, x: prev[0] + (L.pad.x - prev[0]) * k, y: prev[1] + (L.pad.y - prev[1]) * k } : null;
          const ev = stepPuck(L.p, h, { paddle, maxSpeed: mine ? speedFor(halfOf(L.p.y), go.help) : 10, ...arena(L) });
          if (ev.some((e) => e.kind === 'hit')) { hit = true; view.chips(L.p.x, L.p.y); if (mine) { L.lastHit = L.role; L.bounces = 0; } }
          if (mine) L.bounces += ev.filter((e) => e.kind === 'wall' || e.kind === 'bumper').length;
          if (ev.some((e) => e.kind === 'bumper')) view.chips(L.p.x, L.p.y);
          const goal = ev.find((e) => e.kind === 'goal');
          if (goal && goal.kind === 'goal') {
            if (!mine) { L.p.vx = 0; L.p.vy = 0; break; } // wait for the owner to say what happened
            const [sx, sy] = serveSpot(L.role);
            // The splash is in the scorer's colour: whoever defends the other end.
            view.splash(goal.end, colourOf(goal.end === 0 ? 1 : 0));
            if (go.mode === 'match' && !solo) {
              const scorer: Role = L.role === 0 ? 1 : 0;
              const pts = L.powers.double[scorer] > L.played ? 2 : 1;
              L.powers.double[scorer] = 0;
              const shot = shotOf(Math.hypot(L.p.vx, L.p.vy), L.bounces);
              L.against += pts;
              send({ kind: 'goal', game: go.game, against: L.against, shot });
              L.events.push({ goal: 'mate', shot, pts });
            } else {
              L.events.push({ hole: true });
            }
            L.lastHit = null;
            L.bounces = 0;
            L.p = { x: sx, y: sy, vx: 0, vy: 0 };
            L.err = [0, 0];
            L.own = { hand: L.own.hand + 1, owner: L.role };
            L.frozenUntil = t + 1000;
            sendPuck();
            break;
          }
        }
        if (mine && go.mode === 'keep') {
          for (const i of fishTouched(paths, L.played, L.p)) {
            if (L.played < L.fishRest[i]) continue;
            L.fishRest[i] = L.played + FISH_REST_S;
            L.fedAt[i] = L.played;
            L.fed += 1;
            L.events.push({ fed: true });
            send({ kind: 'fed', game: go.game, fish: i, fed: L.fed });
          }
        }
        // The stone slides over a power-up: whoever hit it last gets it.
        if (mine && go.mode === 'match' && L.lastHit !== null) {
          for (const tk of L.tokens) {
            if (Math.hypot(tk.x - L.p.x, tk.y - L.p.y) > PUCK_R + TOKEN_R) continue;
            L.tokens = L.tokens.filter((x) => x.id !== tk.id);
            applyPower(L, tk.what, L.lastHit);
            L.events.push({ power: tk.what, to: L.lastHit, x: tk.x, y: tk.y });
            if (!solo) send({ kind: 'power', game: go.game, id: tk.id, what: tk.what, to: L.lastHit });
          }
        }
        if (mine && !solo && crossed(L.role, L.p)) {
          // Over the middle line: the stone is theirs now.
          L.own = { hand: L.own.hand + 1, owner: L.role === 0 ? 1 : 0 };
          const m: PuckMsg = { kind: 'puck', game: go.game, hand: L.own.hand, owner: L.own.owner, x: r3(L.p.x), y: r3(L.p.y), vx: r3(L.p.vx), vy: r3(L.p.vy), by: L.lastHit };
          L.pendingHand = m;
          L.lastHandSend = t;
          send(m);
        } else if (mine && !solo && (hit || t - lastPuck > PUCK_EVERY_MS)) {
          lastPuck = t;
          sendPuck();
        }
      }
      // Surprises, chosen by the host: power-ups in a match, snowmen in both games.
      if (live2) {
        L.tokens = L.tokens.filter((tk) => L.played - tk.born < TOKEN_LIFE_S);
        L.snowmen = L.snowmen.filter((sm) => L.played - sm.born < SNOWMEN_LIFE_S);
        if (L.role === 0 || solo) {
          if (go.mode === 'match' && !solo && L.played >= L.nextPower) {
            L.nextPower = L.played + between(POWER_GAP_S);
            if (!L.tokens.length) {
              const what = POWER_KINDS[Math.floor(Math.random() * POWER_KINDS.length)];
              const [x, y] = tokenSpot(Math.random);
              const tk = { id: L.nextId++, what, x: r3(x), y: r3(y), born: L.played };
              L.tokens.push(tk);
              send({ kind: 'spawn', game: go.game, id: tk.id, what, x: tk.x, y: tk.y });
            }
          }
          if (L.played >= L.nextSnow) {
            L.nextSnow = L.played + between(SNOWMEN_GAP_S);
            if (!L.snowmen.length) {
              const list = snowmenSpots(Math.random).map((b) => ({ ...b, x: r3(b.x), y: r3(b.y) }));
              const id = L.nextId++;
              L.snowmen.push({ id, list, born: L.played });
              L.events.push({ snow: true });
              if (!solo) send({ kind: 'spawn', game: go.game, id, what: 'snowmen', x: list[0].x, y: list[0].y });
            }
          }
        }
      }

      // A lost hand-over would leave nobody moving the stone: keep offering it.
      if (L.pendingHand && t - L.lastHandSend > HAND_RESEND_MS) { L.lastHandSend = t; send(L.pendingHand); }
      const fade = Math.exp(-10 * dt);
      L.err = [L.err[0] * fade, L.err[1] * fade];

      if (!solo && t - lastPad > PAD_EVERY_MS) {
        lastPad = t;
        send({ kind: 'pad', game: go.game, x: r3(L.pad.x), y: r3(L.pad.y), against: L.against, fed: L.fed });
      }

      // The other paddle, about 100 ms behind its latest position.
      let matePad: Paddle | null = null;
      const ps = L.matePads;
      if (ps.length) {
        const tr = t - 100;
        let a = ps[0], b = ps[ps.length - 1];
        for (let i = 0; i < ps.length - 1; i += 1) if (ps[i].at <= tr && ps[i + 1].at >= tr) { a = ps[i]; b = ps[i + 1]; break; }
        const span = b.at - a.at, k = span > 0 ? Math.max(0, Math.min(1, (tr - a.at) / span)) : 1;
        matePad = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, vx: 0, vy: 0, r: L.mateR * (L.powers.giant[mateRole] > L.played ? GIANT_SCALE : 1) };
      }

      // Goals, holes and fish: effects and words.
      for (const e of L.events.splice(0)) {
        if ('goal' in e) {
          const scorer: Role = e.goal === 'me' ? role : mateRole;
          if (e.goal === 'me') { view.splash(mateRole, colourOf(role)); L.waveUntil = L.played + 1.2; }
          view.celebrate(colourOf(scorer));
          L.streak = L.streak.who === scorer ? { who: scorer, n: L.streak.n + 1 } : { who: scorer, n: 1 };
          if (e.shot === 'rocket') L.stats.rockets += 1;
          if (e.shot === 'bank') L.stats.banks += 1;
          L.stats.best = Math.max(L.stats.best, L.streak.n);
          const sub: string[] = [];
          if (e.shot === 'rocket') sub.push('Rocket shot!');
          else if (e.shot === 'bank') sub.push('Bank shot!');
          if (e.pts > 1) sub.push(`Double goal: ${e.pts} points!`);
          if (L.streak.n === 2) sub.push('Two in a row!');
          else if (L.streak.n === 3) sub.push('Hat trick!');
          else if (L.streak.n >= 4) sub.push('Unstoppable!');
          const my = L.mateAgainst, th = L.against;
          if (my < WIN_GOALS && th < WIN_GOALS) {
            if (my === WIN_GOALS - 1 && th === WIN_GOALS - 1) sub.push('Next goal wins!');
            else if (my === WIN_GOALS - 1 || th === WIN_GOALS - 1) sub.push('Match point!');
            else if (my === th) sub.push('All square!');
          }
          sub.push(`You ${my} – ${th} ${partnerName}`);
          setToast({ text: scorer === role ? 'GOAL!' : `${partnerName} scores!`, sub, colour: colourOf(scorer), big: true, at: clock() });
        } else if ('hole' in e) {
          setToast({ text: 'Plop! The stone popped back out.', at: clock() });
        } else if ('fed' in e) {
          view.ring(L.p.x, L.p.y, '#F4C152');
        } else if ('power' in e) {
          L.stats.powers += 1;
          view.pop(e.x, e.y, colourOf(e.to));
          const me = e.to === role, p = partnerName;
          const blurb = {
            giant: me ? 'Your paddle is huge!' : `${p}'s paddle is huge!`,
            wide: me ? `${p}'s goal got wider!` : 'Your goal got wider. Defend!',
            double: me ? 'Your next goal counts twice!' : `${p}'s next goal counts twice!`,
            shield: me ? 'An ice wall guards your goal!' : `An ice wall guards ${p}'s goal!`,
          }[e.power];
          setToast({ text: `${me ? 'You' : p} got ${POWER_INFO[e.power].name}!`, sub: [blurb], colour: colourOf(e.to), at: clock() });
        } else if ('snow' in e) {
          setToast({ text: 'Snowmen on the ice!', sub: ['Bounce the stone off them.'], at: clock() });
        }
      }

      const ar = arena(L);
      view.frame(dt, {
        t: L.played, puck: { ...L.p, x: L.p.x + L.err[0], y: L.p.y + L.err[1] }, me: L.pad, mate: matePad,
        fedAt: L.fedAt, waveUntil: L.waveUntil,
        tokens: L.tokens.map((tk) => ({ id: tk.id, what: tk.what, x: tk.x, y: tk.y, age: L.played - tk.born, life: TOKEN_LIFE_S })),
        snowmen: L.snowmen.flatMap((sm) => sm.list.map((b) => ({ ...b, age: L.played - sm.born, life: SNOWMEN_LIFE_S }))),
        shields: [!ar.open[0], !ar.open[1]], mouths: ar.mouths ?? [POND.mouth, POND.mouth], lastHit: L.lastHit,
      });

      const myScore = L.mateAgainst, theirScore = L.against, fedAll = L.fed + L.mateFed;
      if (started && !ended) {
        if (go.mode === 'match' && !solo && (myScore >= WIN_GOALS || theirScore >= WIN_GOALS)) finish({ mode: 'match', mine: myScore, theirs: theirScore, stats: { ...L.stats } });
        if (go.mode === 'keep' && (fedAll >= KEEP_FEEDS || L.played >= KEEP_SECONDS)) finish({ mode: 'keep', fed: fedAll, timeUp: fedAll < KEEP_FEEDS });
      }
      if (t - lastHud > 100) {
        lastHud = t;
        setHud((h) => {
          const chips: Hud['chips'] = [];
          for (const what of POWER_KINDS) for (const r of [role, mateRole] as Role[]) {
            const left = Math.ceil(L.powers[what][r] - L.played);
            if (left <= 0) continue;
            const who = r === role ? 'You' : partnerName;
            chips.push({ key: `${what}${r}`, colour: colourOf(r), text: what === 'double' ? `${who}: double goal ready` : `${who}: ${POWER_INFO[what].name} ${left}s` });
          }
          const n: Hud = { mine: myScore, theirs: theirScore, fed: Math.min(KEEP_FEEDS, fedAll), left: Math.max(0, Math.ceil(KEEP_SECONDS - L.played)), paused: paused && started, chips };
          const same = h.mine === n.mine && h.theirs === n.theirs && h.fed === n.fed && h.left === n.left && h.paused === n.paused
            && JSON.stringify(h.chips) === JSON.stringify(n.chips);
          return same ? h : n;
        });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); view.dispose(); viewRef.current = null; };
    // The loop lives for one game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);

  // Keys: arrows / WASD move the paddle.
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'countdown') return;
    const down = new Set<string>();
    const apply = () => {
      keys.current.x = (down.has('ArrowRight') || down.has('d') ? 1 : 0) - (down.has('ArrowLeft') || down.has('a') ? 1 : 0);
      keys.current.y = (down.has('ArrowDown') || down.has('s') ? 1 : 0) - (down.has('ArrowUp') || down.has('w') ? 1 : 0);
    };
    const kd = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's'].includes(k)) { e.preventDefault(); down.add(k); apply(); }
    };
    const ku = (e: KeyboardEvent) => { down.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); apply(); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); keys.current = { x: 0, y: 0 }; };
  }, [phase]);

  const aim = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const L = live.current, view = viewRef.current;
    if (!L || !view) return;
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top);
    // Aim a little above the finger, so a thumb doesn't hide the paddle.
    const lift = e.pointerType === 'touch' ? 0.12 * sideOf(L.role) * -1 : 0;
    L.target = clampPaddle(L.role, x, y + lift, L.pad.r);
  };

  const leave = () => { send({ kind: 'leave' }); onExit(); };
  const backToLobby = () => { sentGo.current = null; setGo(null); live.current = null; setPhase('lobby'); };
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 1700);
    return () => window.clearTimeout(id);
  }, [toast]);

  // ── Lobby ──────────────────────────────────────────────────────────────
  if (phase === 'lobby') {
    const helpOptions: { v: Help; label: string }[] = [
      { v: null, label: 'Nobody' },
      { v: role, label: 'Me' },
      ...(partner ? [{ v: mateRole, label: partnerName }] : []),
    ];
    return (
      <div className="mx-auto max-w-2xl space-y-4 rounded-3xl bg-[#E3F2F9] p-4" style={{ color: INK }}>
        <div className="flex items-center gap-3 pr-24 md:pr-0">
          <button type="button" onClick={leave} aria-label="Leave Puck Pond" className={`${ICON_BTN} bg-white`}>
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>Puck Pond</h2>
            <p className="text-sm">Air hockey on a frozen pond. Slide the stone with your paddle.</p>
          </div>
        </div>
        {mateLeft && <p role="status" className="rounded-2xl bg-white p-3 text-center font-bold">{partnerName} left the pond.</p>}

        <section aria-label="Game" className="space-y-2">
          <p className="font-bold">What to play</p>
          <div role="radiogroup" aria-label="Game" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {([
              { v: 'match' as Mode, title: 'Friendly match', blurb: `First to ${WIN_GOALS} goals, with power-ups and snowmen popping up. Nothing is saved.`, Icon: Trophy },
              { v: 'keep' as Mode, title: 'Keep It In', blurb: 'No goals. Feed the fish together and keep the stone out of the holes.', Icon: Fish },
            ]).map(({ v, title, blurb, Icon }) => (
              <button key={v} type="button" role="radio" aria-checked={setup.mode === v} onClick={() => chooseSetup({ mode: v })}
                      disabled={!partner && v === 'match'}
                      className={`flex items-start gap-3 rounded-2xl border-4 bg-white p-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12355B] disabled:opacity-50 ${setup.mode === v ? 'border-[#FF8C42]' : 'border-transparent'}`}>
                <Icon className="mt-0.5 h-7 w-7 shrink-0" aria-hidden="true" />
                <span><span className="block text-lg font-bold">{title}</span><span className="block text-sm">{blurb}</span></span>
              </button>
            ))}
          </div>
        </section>

        {partner && (
          <section aria-label="Help" className="space-y-2">
            <p className="font-bold">Make it easier for</p>
            <p className="text-sm">A wider paddle, and the stone slides slower on their side.</p>
            <div role="radiogroup" aria-label="Make it easier for" className="flex flex-wrap gap-2">
              {helpOptions.map((o) => (
                <button key={String(o.v)} type="button" role="radio" aria-checked={setup.help === o.v} onClick={() => chooseSetup({ help: o.v })}
                        className={`${BTN} ${setup.help === o.v ? 'bg-[#12355B] text-white' : 'bg-white'}`}>{o.label}</button>
              ))}
            </div>
          </section>
        )}

        {partner && (
          <section aria-label="Colours" className="flex flex-wrap items-center justify-center gap-2">
            {([[role, 'You'], [mateRole, partnerName]] as const).map(([r, who]) => (
              <span key={r} className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-white px-3 font-bold">
                <span className="h-5 w-5 rounded-full border-2 border-white shadow" style={{ background: colourOf(r) }} aria-hidden="true" />
                {who === 'You' ? `You're ${PLAYER_COLOUR_NAMES[r]}` : `${who} is ${PLAYER_COLOUR_NAMES[r]}`}
              </span>
            ))}
          </section>
        )}

        <section aria-label="Ready" className="space-y-2 text-center" aria-live="polite">
          {partner ? (
            <p className="text-base">
              {mateFresh ? (mate?.ready ? `${partnerName} is ready!` : `${partnerName} is here.`) : `Waiting for ${partnerName} to open Puck Pond…`}
            </p>
          ) : <p>Nobody else is on the call. You can feed the fish on your own.</p>}
          {partner ? (
            <button type="button" onClick={() => setReady((r) => !r)} className={`${BTN} min-h-14 px-8 text-lg ${ready ? 'bg-white' : 'bg-[#FF8C42]'}`}>
              {ready ? (mate?.ready ? 'Starting…' : 'Ready! (tap to wait)') : "I'm ready"}
            </button>
          ) : (
            <button type="button" onClick={() => startGame({ game: makeEpoch(), mode: 'keep', help: null, seed: Math.floor(Math.random() * 2 ** 31), serve: role, solo: true })}
                    className={`${BTN} min-h-14 bg-[#FF8C42] px-8 text-lg`}>
              Feed the fish on my own
            </button>
          )}
        </section>
      </div>
    );
  }

  // ── Pond (countdown, playing, results) ─────────────────────────────────
  const view: Phase = phase;
  const mode = go?.mode ?? 'match';
  // Words for screen readers when the score changes.
  const said = view !== 'playing' ? '' : mode === 'match' ? `You ${hud.mine}, ${partnerName} ${hud.theirs}.` : `Fish fed: ${hud.fed} of ${KEEP_FEEDS}.`;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <div className="relative mx-auto h-full min-h-[26rem] w-full max-w-3xl overflow-hidden rounded-2xl bg-[#F3F8FB]" style={{ color: INK }}>
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none select-none"
        role="img"
        aria-label={mode === 'match'
          ? `Puck Pond match. Your goal is at the bottom. Move your paddle with a finger, the mouse or the arrow keys.`
          : `Puck Pond, Keep It In. Bump the stone past the fish to feed them. Move your paddle with a finger, the mouse or the arrow keys.`}
        onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic */ } aim(e); }}
        onPointerMove={aim}
      />
      <p className="sr-only" aria-live="polite">{said}</p>

      {/* Score (left: the call bubble sits top-right) */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5 text-base font-bold" aria-hidden="true">
        {mode === 'match' && go && !go.solo ? (
          <Scoreboard mine={hud.mine} theirs={hud.theirs} myColour={colourOf(role)} theirColour={colourOf(mateRole)} partnerName={partnerName} />
        ) : null}
        {mode === 'match' && go && !go.solo ? (
          hud.chips.map((c) => (
            <span key={c.key} className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#12355B]/85 px-3 py-0.5 text-sm text-white shadow-sm">
              <span className="h-3 w-3 rounded-full" style={{ background: c.colour }} aria-hidden="true" />{c.text}
            </span>
          ))
        ) : (
          <>
            <div className="inline-flex w-fit flex-col gap-1 rounded-2xl border-2 border-white/40 bg-[#12355B]/95 px-3 py-2 text-white shadow-lg">
              <span className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/85"><Fish className="h-4 w-4" aria-hidden="true" /> Fish fed</span>
              <span className="flex items-baseline gap-1"><span key={hud.fed} className="text-4xl font-black leading-none motion-safe:animate-[bounce_0.5s_ease-out_1]" style={{ fontFamily: 'var(--font-kid-heading)' }}>{hud.fed}</span><span className="text-lg font-bold text-white/70">/ {KEEP_FEEDS}</span></span>
              <span className="flex gap-1">{Array.from({ length: KEEP_FEEDS }, (_, i) => <span key={i} className={`h-2.5 w-2.5 rounded-full border border-white/50 ${i < hud.fed ? 'border-[#F4C152] bg-[#F4C152]' : ''}`} />)}</span>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold"><Timer className="h-4 w-4" aria-hidden="true" /> {mmss(hud.left)}</span>
            </div>
          </>
        )}
      </div>

      {toast && phase === 'playing' && toast.big && (
        <div className="pointer-events-none absolute inset-x-0 top-[28%] flex justify-center px-4">
          <div className="rounded-3xl px-6 py-4 text-center text-white shadow-lg motion-safe:animate-[bounce_0.6s_ease-out_1]" style={{ background: toast.colour }}>
            <p className="text-5xl font-black tracking-wide drop-shadow" style={{ fontFamily: 'var(--font-kid-heading)' }}>{toast.text}</p>
            {toast.sub?.map((line, i) => (
              <p key={i} className={i === toast.sub!.length - 1 ? 'mt-1 text-lg font-bold opacity-95' : 'text-xl font-black'}>{line}</p>
            ))}
          </div>
        </div>
      )}
      {toast && phase === 'playing' && !toast.big && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 flex justify-center">
          <div className="rounded-2xl border-4 bg-white/90 px-4 py-2 text-center shadow" style={{ borderColor: toast.colour ?? 'transparent' }}>
            <p className="text-xl font-black" style={{ fontFamily: 'var(--font-kid-heading)' }}>{toast.text}</p>
            {toast.sub?.map((line, i) => <p key={i} className="text-sm font-bold">{line}</p>)}
          </div>
        </div>
      )}

      {view === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p role="status" aria-live="assertive" className="text-8xl font-black text-white drop-shadow-[0_3px_10px_rgba(18,53,91,0.6)]" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {count > 0 ? count : 'Go!'}
          </p>
          <p className="absolute bottom-16 rounded-xl bg-white/90 px-4 py-2 text-base font-bold">{go?.solo ? '' : `You're ${PLAYER_COLOUR_NAMES[role]}. `}Your end is at the bottom. Drag to move your paddle.</p>
        </div>
      )}

      {view === 'playing' && hud.paused && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/40">
          <div role="status" className="rounded-2xl bg-white px-5 py-3 text-center text-xl font-bold shadow">
            <p>{mateLeft ? `${partnerName} left the pond.` : `Waiting for ${partnerName}…`}</p>
            {mateLeft && <button type="button" onClick={backToLobby} className={`${BTN} mt-3 bg-[#FF8C42]`}>Back to the start</button>}
          </div>
        </div>
      )}

      {view === 'results' && outcome && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#12355B]/45 p-3">
          <div role="dialog" aria-modal="true" aria-labelledby="pond-results" className="max-h-full w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 text-center">
            <h3 id="pond-results" className="text-3xl font-black" style={{ fontFamily: 'var(--font-kid-heading)' }}>
              {outcome.mode === 'match'
                ? (outcome.mine > outcome.theirs ? `You win ${outcome.mine}–${outcome.theirs}!` : `${partnerName} wins ${outcome.theirs}–${outcome.mine}!`)
                : (outcome.timeUp ? 'Time for the fish to nap!' : 'All the fish are fed!')}
            </h3>
            {outcome.mode === 'match' && (
              <div className="mt-3 flex justify-center">
                <Scoreboard mine={outcome.mine} theirs={outcome.theirs} myColour={colourOf(role)} theirColour={colourOf(mateRole)} partnerName={partnerName} />
              </div>
            )}
            <p className="mt-2">
              {outcome.mode === 'match'
                ? `Great match, both of you.${highlights(outcome.stats)}`
                : `You fed the fish ${outcome.fed} ${outcome.fed === 1 ? 'time' : 'times'}${go?.solo ? '' : ' together'}.`}
            </p>
            {!go?.solo && (
              <div className="mt-4 rounded-2xl bg-[#E3F2F9] p-3 text-left">
                <p className="font-bold">Talk about it</p>
                <ul className="mt-1 list-disc pl-5">
                  <li>{outcome.mode === 'match' ? 'Best of three?' : 'What would you name the fish?'}</li>
                  <li>What sport would you like to try?</li>
                </ul>
              </div>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={backToLobby} className={`${BTN} min-h-14 bg-[#FF8C42] px-8 text-lg`}>Play again</button>
              <button type="button" onClick={leave} className={`${BTN} min-h-14 bg-[#E3F2F9]`}>Back to games</button>
            </div>
          </div>
        </div>
      )}

      {(view === 'playing' || view === 'countdown') && (
        <button type="button" onClick={leave} aria-label="Leave Puck Pond" className={`${ICON_BTN} absolute bottom-3 right-3 bg-white/90 shadow`}>
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
