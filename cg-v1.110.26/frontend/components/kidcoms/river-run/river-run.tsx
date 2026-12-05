'use client';

/**
 * River Run: Milo and Pico deliver the post down Brightwater's river, on
 * a call. See river-core.ts for the rules and how the two devices agree.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, Mail, X } from 'lucide-react';
import { choosePlayers, makeEpoch } from '../games/game-sync';
import { Milo, Pico } from '../games/milo-pico-art';
import {
  LEVELS, act, decideDelivery, itemsBetween, levelOf, readRiverMsg, riverMsg, startRunner, steer, stepRunner,
  type DoorReport, type Level, type RiverMsg, type Role, type Runner, type Who,
} from './river-core';
import type { RiverView } from './river-view';

interface Participant { odId: string; odName: string; isLocal: boolean }
interface Props {
  call: DailyCall | null;
  participants: Map<string, Participant>;
  onExit: () => void;
}

type Phase = 'lobby' | 'countdown' | 'playing' | 'results';
interface Setup { level: Level; milo: Role; at: number; by: string }
interface GoInfo { game: string; level: Level; milo: Role; seed: number; solo: boolean }
interface Hud { delivered: number; held: number; mateHeld: number; paused: boolean }
interface Outcome { delivered: number; seconds: number; mine: number; theirs: number; bumps: number }

const LOBBY_EVERY_MS = 1500;
const ME_EVERY_MS = 80;
const COUNTDOWN_MS = 3000;
const PAUSE_AFTER_MS = 2500;
const DOOR_WAIT_MS = 5000;
const SWIPE_PX = 36;

const INK = '#24345C';
const BTN = 'min-h-12 rounded-2xl px-5 text-base font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#24345C]';
const ICON_BTN = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#24345C]';
const PAD_BTN = 'flex h-16 w-16 items-center justify-center rounded-full bg-white/90 shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#24345C] active:scale-95';
const clock = () => Date.now();

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

interface MateSeen { d: number; x: number; lane: number; act: boolean; held: number; grabbed: number; wobble: boolean; at: number }
interface Live {
  go: GoInfo;
  role: Role;
  me: Runner;
  played: number;
  taken: Set<number>;
  delivered: Set<number>;
  missed: Set<number>;
  total: number;
  mate: MateSeen[];
  lastHeard: number;
  /** Host only: door reports per house, and when the host's own came in. */
  doors: Map<number, { host?: DoorReport; guest?: DoorReport; since: number }>;
  events: { text: string; tone: 'good' | 'info' }[];
  over: boolean;
}

export function RiverRun({ call, participants, onExit }: Props) {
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
  const [setup, setSetup] = useState<Setup>({ level: 'k2', milo: 0, at: 0, by: '' });
  const [mate, setMate] = useState<{ ready: boolean; seen: number } | null>(null);
  const [mateLeft, setMateLeft] = useState(false);
  const [go, setGo] = useState<GoInfo | null>(null);
  const [count, setCount] = useState(3);
  const [hud, setHud] = useState<Hud>({ delivered: 0, held: 0, mateHeld: 0, paused: false });
  const [toast, setToast] = useState<{ text: string; tone: 'good' | 'info'; id: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const send = useCallback((m: RiverMsg) => {
    try { call?.sendAppMessage(riverMsg(m), '*'); } catch { /* not joined */ }
  }, [call]);

  const st = useRef({ phase: phase as Phase, ready, setup, go });
  useEffect(() => { st.current = { phase, ready, setup, go }; });
  const live = useRef<Live | null>(null);

  const startGame = useCallback((g: GoInfo) => {
    const who: Who = g.milo === role ? 'milo' : 'pico';
    live.current = {
      go: g, role, me: startRunner(who), played: 0, taken: new Set(), delivered: new Set(), missed: new Set(), total: 0,
      mate: [], lastHeard: performance.now(), doors: new Map(), events: [], over: false,
    };
    if (process.env.NODE_ENV === 'development') {
      // For the two-player dev harness: lets a test script steer like a player.
      const L = live.current;
      (window as unknown as Record<string, unknown>)[`__riverRun${role}`] = {
        live: L, ahead: (m: number) => itemsBetween(g.seed, g.level, L.me.d, L.me.d + m),
        steer: (dir: -1 | 1) => steer(L.me, dir), act: () => act(L.me, g.level),
      };
    }
    setGo(g);
    setOutcome(null);
    setReady(false);
    setHud({ delivered: 0, held: 0, mateHeld: 0, paused: false });
    setPhase('countdown');
  }, [role]);

  /** Host: settle a house once both reports are in (or the guest is too late). */
  const settle = useCallback((L: Live, house: number, force: boolean) => {
    const rec = L.doors.get(house);
    if (!rec || !rec.host || L.delivered.has(house) || L.missed.has(house)) return;
    if (!L.go.solo && !rec.guest && !force) return;
    const d = decideDelivery(rec.host, rec.guest ?? null, L.go.solo);
    const n = d.took[0] + d.took[1];
    L.doors.delete(house);
    if (d.ok) {
      L.delivered.add(house);
      L.total += n;
      L.me.held = Math.max(0, L.me.held - d.took[0]);
      L.events.push({ text: n === 1 ? 'Delivered a letter!' : `Delivered ${n} letters!`, tone: 'good' });
    } else {
      L.missed.add(house);
      const held = rec.host.held + (rec.guest?.held ?? 0);
      if (held > 0) L.events.push({ text: L.go.solo ? 'Go through the glowing window!' : 'Go through the window together!', tone: 'info' });
    }
    if (!L.go.solo) send({ kind: 'deliver', game: L.go.game, house, ok: d.ok, took: d.took, total: L.total });
  }, [send]);

  // ── Messages ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!call) return;
    const onMsg = (ev: { data?: unknown; fromId?: string }) => {
      const m = readRiverMsg(ev?.data);
      if (!m || !ev.fromId || ev.fromId === localId) return;
      const cur = st.current;
      const L = live.current;
      const now = performance.now();
      if (L && 'game' in m && m.game === L.go.game) L.lastHeard = now;
      switch (m.kind) {
        case 'lobby':
          setMateLeft(false);
          setMate({ ready: m.ready, seen: clock() });
          if (cur.phase === 'playing') setMateLeft(true);
          break;
        case 'setup':
          if (m.at > cur.setup.at || (m.at === cur.setup.at && ev.fromId > cur.setup.by)) setSetup({ level: m.level, milo: m.milo, at: m.at, by: ev.fromId });
          break;
        case 'go':
          if (ev.fromId === players.host && (cur.phase === 'lobby' || cur.phase === 'results' || (cur.phase === 'countdown' && cur.go?.game !== m.game))) {
            setMateLeft(false);
            startGame({ game: m.game, level: m.level, milo: m.milo, seed: m.seed, solo: false });
          }
          break;
        case 'me':
          if (!L || m.game !== L.go.game) break;
          L.mate.push({ d: m.d, x: m.x, lane: m.lane, act: m.act, held: m.held, grabbed: m.grabbed, wobble: m.wobble, at: now });
          if (L.mate.length > 8) L.mate.shift();
          break;
        case 'grab':
          if (L && m.game === L.go.game) L.taken.add(m.item);
          break;
        case 'door':
          if (!L || m.game !== L.go.game || L.role !== 0) break;
          {
            const rec = L.doors.get(m.house) ?? { since: now };
            rec.guest = { inLane: m.inLane, held: m.held };
            L.doors.set(m.house, rec);
            settle(L, m.house, false);
          }
          break;
        case 'deliver':
          if (!L || m.game !== L.go.game || L.role === 0 || L.delivered.has(m.house) || L.missed.has(m.house)) break;
          if (m.ok) {
            L.delivered.add(m.house);
            L.me.held = Math.max(0, L.me.held - m.took[1]);
            const n = m.took[0] + m.took[1];
            L.events.push({ text: n === 1 ? 'Delivered a letter!' : `Delivered ${n} letters!`, tone: 'good' });
          } else {
            L.missed.add(m.house);
            if (L.me.held > 0) L.events.push({ text: 'Go through the window together!', tone: 'info' });
          }
          L.total = Math.max(L.total, m.total);
          break;
        case 'leave':
          setMateLeft(true);
          setMate(null);
          break;
      }
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [call, localId, players.host, startGame, settle]);

  useEffect(() => () => send({ kind: 'leave' }), [send]);

  useEffect(() => {
    if (phase !== 'lobby') return;
    const share = () => {
      send({ kind: 'lobby', ready: st.current.ready });
      const s = st.current.setup;
      if (s.at > 0) send({ kind: 'setup', level: s.level, milo: s.milo, at: s.at });
    };
    share();
    const id = window.setInterval(share, LOBBY_EVERY_MS);
    return () => window.clearInterval(id);
  }, [phase, ready, setup, send]);

  const setupRef = useRef(setup);
  useEffect(() => { setupRef.current = setup; }, [setup]);
  const chooseSetup = (change: { level?: Level; milo?: Role }) => {
    const cur = setupRef.current;
    const next: Setup = { level: change.level ?? cur.level, milo: change.milo ?? cur.milo, at: Math.max(clock(), cur.at + 1), by: localId ?? '' };
    setupRef.current = next;
    setSetup(next);
    send({ kind: 'setup', level: next.level, milo: next.milo, at: next.at });
  };

  const [now, setNow] = useState(clock);
  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  const mateFresh = !!mate && now - mate.seen < LOBBY_EVERY_MS * 3;

  const sentGo = useRef<string | null>(null);
  const goTimer = useRef<number | null>(null);
  useEffect(() => {
    if (phase === 'lobby' && !ready) sentGo.current = null;
    if (!isHost || phase !== 'lobby' || !ready || !mate?.ready || !mateFresh || sentGo.current) return;
    const g: GoInfo = { game: makeEpoch(), level: setup.level, milo: setup.milo, seed: Math.floor(Math.random() * 2 ** 31), solo: false };
    sentGo.current = g.game;
    send({ kind: 'go', game: g.game, level: g.level, milo: g.milo, seed: g.seed });
    goTimer.current = window.setTimeout(() => startGame(g), 120);
  }, [isHost, phase, ready, mate, mateFresh, setup, send, startGame]);
  useEffect(() => () => { if (goTimer.current !== null) window.clearTimeout(goTimer.current); }, []);

  // ── Play ───────────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<RiverView | null>(null);
  const input = useRef<{ steer: (-1 | 1)[]; act: boolean }>({ steer: [], act: false });

  useEffect(() => {
    if (!go || !canvasRef.current) return;
    const L = live.current;
    if (!L) return;
    let alive = true, raf = 0;
    let ro: ResizeObserver | null = null;
    const spec = levelOf(go.level);
    const solo = go.solo;
    const begin = performance.now();
    let last = begin, lastMe = 0, lastHud = 0, started = false;
    const mateWho: Who = L.me.who === 'milo' ? 'pico' : 'milo';

    import('./river-view').then(({ RiverView: V }) => {
      if (!alive || !canvasRef.current) return;
      const view = new V(canvasRef.current, { seed: go.seed, level: go.level, reducedMotion: prefersReducedMotion() });
      viewRef.current = view;
      const fit = () => { const c = canvasRef.current; if (c) view.resize(c.clientWidth, c.clientHeight); };
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(canvasRef.current);

      const loop = (frameT: number) => {
        const t = Math.max(frameT, last);
        const dt = Math.min(0.05, (t - last) / 1000);
        last = t;
        if (!started) {
          const left = COUNTDOWN_MS - (t - begin);
          setCount(Math.max(0, Math.ceil(left / 1000)));
          if (left <= 0) { started = true; setPhase('playing'); }
        }
        const paused = !solo && t - L.lastHeard > PAUSE_AFTER_MS;

        // The other runner, drawn ~100 ms behind its last report, moving with the river.
        const ms = L.mate;
        let mateNow: MateSeen | null = null;
        if (ms.length && !solo) {
          const lastM = ms[ms.length - 1];
          const ahead = paused ? 0 : Math.min(0.5, (t - lastM.at) / 1000) * spec.speed;
          mateNow = { ...lastM, d: lastM.d + ahead };
        }

        if (started && !paused && !L.over) {
          L.played += dt;
          for (const dir of input.current.steer.splice(0)) steer(L.me, dir);
          if (input.current.act) { input.current.act = false; act(L.me, go.level); }
          const pace = L.played * spec.speed;
          const events = stepRunner(L.me, go.seed, go.level, pace, dt, L.taken, mateNow ? { lane: mateNow.lane, d: mateNow.d } : null);
          for (const e of events) {
            if (e.kind === 'grab') {
              view.sparkle(L.me.x, L.me.who === 'milo' ? 0.4 : 2.7, L.me.d + 0.5);
              if (!solo) send({ kind: 'grab', game: go.game, item: e.item });
            } else if (e.kind === 'bump') {
              view.splash(L.me.x, L.me.d);
              L.events.push({ text: 'Bump! Follow your partner to catch up.', tone: 'info' });
            } else if (e.kind === 'door') {
              const report: DoorReport = { inLane: e.inLane, held: L.me.held };
              if (L.role === 0 || solo) {
                const rec = L.doors.get(e.item) ?? { since: t };
                rec.host = report; rec.since = t;
                L.doors.set(e.item, rec);
                settle(L, e.item, solo);
              } else {
                send({ kind: 'door', game: go.game, house: e.item, inLane: e.inLane, held: L.me.held });
              }
            }
          }
          // Host: don't wait for ever for a report that isn't coming.
          if (L.role === 0) for (const [house, rec] of L.doors) if (rec.host && t - rec.since > DOOR_WAIT_MS) settle(L, house, true);
          if (L.total >= spec.bag && !L.over) {
            L.over = true;
            const theirs = mateNow?.grabbed ?? 0;
            const o: Outcome = { delivered: L.total, seconds: Math.round(L.played), mine: L.me.grabbed, theirs, bumps: L.me.bumps };
            window.setTimeout(() => { if (alive) { setOutcome(o); setPhase('results'); } }, 1500);
          }
        }

        if (!solo && t - lastMe > ME_EVERY_MS) {
          lastMe = t;
          const r = L.me;
          send({ kind: 'me', game: go.game, d: Math.round(r.d * 100) / 100, x: Math.round(r.x * 100) / 100, lane: r.lane, act: r.act > 0, held: r.held, grabbed: r.grabbed, wobble: r.wobble > 0 });
        }

        for (const e of L.events.splice(0)) setToast({ text: e.text, tone: e.tone, id: t });
        const pulled = !!mateNow && L.me.lag > 0.3 && mateNow.lane === Math.round(L.me.x / 2.4 + 1) && mateNow.d > L.me.d - 1;
        view.frame(dt, {
          t: t / 1000,
          me: { who: L.me.who, x: L.me.x, d: L.me.d, act: L.me.act, wobble: L.me.wobble, pulled },
          mate: mateNow ? { who: mateWho, x: mateNow.x, d: mateNow.d, act: mateNow.act ? 0.375 : 0, wobble: mateNow.wobble ? 1 : 0, name: partnerName } : null,
          taken: L.taken, delivered: L.delivered, missed: L.missed,
        });
        if (t - lastHud > 120) {
          lastHud = t;
          setHud((h) => {
            const n: Hud = { delivered: Math.min(spec.bag, L.total), held: L.me.held, mateHeld: mateNow?.held ?? 0, paused: paused && started };
            return h.delivered === n.delivered && h.held === n.held && h.mateHeld === n.mateHeld && h.paused === n.paused ? h : n;
          });
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => { alive = false; cancelAnimationFrame(raf); ro?.disconnect(); viewRef.current?.dispose(); viewRef.current = null; };
    // The loop lives for one run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Keys: ← → change lane, ↑ or space to jump / swoop.
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'countdown') return;
    const kd = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'ArrowLeft' || k === 'a') { e.preventDefault(); input.current.steer.push(-1); }
      else if (k === 'ArrowRight' || k === 'd') { e.preventDefault(); input.current.steer.push(1); }
      else if (k === 'ArrowUp' || k === 'w' || k === ' ') { e.preventDefault(); input.current.act = true; }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [phase]);

  // Touch: swipe left/right/up, or tap the left or right half.
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => { touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = touch.current;
    touch.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) input.current.steer.push(dx > 0 ? 1 : -1);
    else if (dy < -SWIPE_PX) input.current.act = true;
    else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const r = e.currentTarget.getBoundingClientRect();
      input.current.steer.push(e.clientX - r.left < r.width / 2 ? -1 : 1);
    }
  };

  const leave = () => { send({ kind: 'leave' }); onExit(); };
  const backToLobby = () => { sentGo.current = null; setGo(null); live.current = null; setPhase('lobby'); };

  // ── Lobby ──────────────────────────────────────────────────────────────
  if (phase === 'lobby') {
    const iAmMilo = setup.milo === role;
    return (
      <div className="mx-auto max-w-2xl space-y-4 rounded-3xl bg-[#E4F4FA] p-4" style={{ color: INK }}>
        <div className="flex items-center gap-3 pr-24 md:pr-0">
          <button type="button" onClick={leave} aria-label="Leave River Run" className={`${ICON_BTN} bg-white`}>
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>River Run</h2>
            <p className="text-sm">Deliver the post down Brightwater&apos;s river together.</p>
          </div>
        </div>
        {mateLeft && <p role="status" className="rounded-2xl bg-white p-3 text-center font-bold">{partnerName} left the river.</p>}

        <section aria-label="Who's who" className="space-y-2">
          <p className="font-bold">{partner ? 'Who are you?' : 'Pick who to play'}</p>
          <div role="radiogroup" aria-label="Your character" className="grid grid-cols-2 gap-2">
            {([
              { me: true, name: 'Milo', what: 'Swims and jumps. Grabs letters in the water.', art: <Milo x={60} y={118} s={0.95} /> },
              { me: false, name: 'Pico', what: 'Flies and swoops. Grabs letters in the sky.', art: <Pico x={60} y={112} s={1.05} /> },
            ]).map((o) => {
              const picked = o.me ? iAmMilo : !iAmMilo;
              return (
                <button key={o.name} type="button" role="radio" aria-checked={picked}
                        onClick={() => chooseSetup({ milo: o.me ? role : mateRole })}
                        className={`flex flex-col items-center rounded-2xl border-4 bg-white p-2 text-center focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#24345C] ${picked ? 'border-[#F7B731]' : 'border-transparent'}`}>
                  <svg viewBox="0 0 120 124" className="h-24 w-24" aria-hidden="true">{o.art}</svg>
                  <span className="text-lg font-bold">{o.name}{picked ? ' (you)' : partner ? ` (${partnerName})` : ''}</span>
                  <span className="text-sm">{o.what}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-label="River" className="space-y-2">
          <p className="font-bold">Which river</p>
          <div role="radiogroup" aria-label="River" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {LEVELS.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={setup.level === l.id} onClick={() => chooseSetup({ level: l.id })}
                      className={`rounded-2xl border-4 bg-white p-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#24345C] ${setup.level === l.id ? 'border-[#F7B731]' : 'border-transparent'}`}>
                <span className="block text-lg font-bold">{l.name}</span>
                <span className="block text-sm">{l.blurb}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-sm font-bold"><Mail className="h-4 w-4" aria-hidden="true" /> {l.bag} letters</span>
              </button>
            ))}
          </div>
        </section>

        <section aria-label="Ready" className="space-y-2 text-center" aria-live="polite">
          {partner ? (
            <p>{mateFresh ? (mate?.ready ? `${partnerName} is ready!` : `${partnerName} is here.`) : `Waiting for ${partnerName} to open River Run…`}</p>
          ) : <p>Nobody else is on the call, so you can run the post on your own.</p>}
          {partner ? (
            <button type="button" onClick={() => setReady((r) => !r)} className={`${BTN} min-h-14 px-8 text-lg ${ready ? 'bg-white' : 'bg-[#F7B731]'}`}>
              {ready ? (mate?.ready ? 'Starting…' : 'Ready! (tap to wait)') : "I'm ready"}
            </button>
          ) : (
            <button type="button" onClick={() => startGame({ game: makeEpoch(), level: setup.level, milo: setup.milo, seed: Math.floor(Math.random() * 2 ** 31), solo: true })}
                    className={`${BTN} min-h-14 bg-[#F7B731] px-8 text-lg`}>
              Run the post on my own
            </button>
          )}
        </section>
      </div>
    );
  }

  // ── River (countdown, playing, results) ────────────────────────────────
  const spec = levelOf(go?.level ?? 'k2');
  const myWho: Who = !go || go.milo === role ? 'milo' : 'pico';
  const said = phase === 'playing' ? `Delivered ${hud.delivered} of ${spec.bag}. You are holding ${hud.held}.` : '';
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <div className="relative mx-auto h-full min-h-[26rem] w-full max-w-3xl overflow-hidden rounded-2xl bg-[#8FD3EE]" style={{ color: INK }}>
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none select-none"
        role="img"
        aria-label={`River Run. You are ${myWho === 'milo' ? 'Milo, swimming' : 'Pico, flying'}. Change lane with the left and right arrow keys${spec.actions ? `, and ${myWho === 'milo' ? 'jump' : 'swoop'} with the up arrow` : ''}.`}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={() => { touch.current = null; }}
      />
      <p className="sr-only" aria-live="polite">{said}</p>

      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5 text-base font-bold" aria-hidden="true">
        <span className="inline-flex items-center gap-2 rounded-xl bg-white/90 px-3 py-1 shadow-sm"><Mail className="h-4 w-4" aria-hidden="true" /> Delivered {hud.delivered} of {spec.bag}</span>
        <span className="inline-flex items-center gap-2 rounded-xl bg-white/90 px-3 py-1 shadow-sm">
          Holding {hud.held + (go?.solo ? 0 : hud.mateHeld)}{go?.solo ? '' : ` (you ${hud.held})`}
        </span>
      </div>

      {toast && phase === 'playing' && (
        <div className="pointer-events-none absolute inset-x-0 top-[24%] flex justify-center px-4">
          <p className={`rounded-2xl px-4 py-2 text-center text-lg font-black shadow ${toast.tone === 'good' ? 'bg-[#3FB56A] text-white' : 'bg-white/95'}`} style={{ fontFamily: 'var(--font-kid-heading)' }}>{toast.text}</p>
        </div>
      )}

      {phase === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p role="status" aria-live="assertive" className="text-8xl font-black text-white drop-shadow-[0_3px_10px_rgba(36,52,92,0.6)]" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {count > 0 ? count : 'Go!'}
          </p>
          <p className="absolute bottom-28 mx-4 rounded-xl bg-white/90 px-4 py-2 text-center text-base font-bold">
            Grab the glowing letters, then go through the house windows {go?.solo ? '' : 'together'}.
          </p>
        </div>
      )}

      {(phase === 'playing' || phase === 'countdown') && (
        <div className="absolute inset-x-0 bottom-3 flex items-end justify-center gap-4">
          <button type="button" aria-label="Move left" className={PAD_BTN} onClick={() => input.current.steer.push(-1)}><ArrowLeft className="h-8 w-8" aria-hidden="true" /></button>
          {spec.actions && (
            <button type="button" aria-label={myWho === 'milo' ? 'Jump' : 'Swoop'} className={PAD_BTN} onClick={() => { input.current.act = true; }}><ArrowUp className="h-8 w-8" aria-hidden="true" /></button>
          )}
          <button type="button" aria-label="Move right" className={PAD_BTN} onClick={() => input.current.steer.push(1)}><ArrowRight className="h-8 w-8" aria-hidden="true" /></button>
        </div>
      )}

      {phase === 'playing' && hud.paused && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/40">
          <div role="status" className="rounded-2xl bg-white px-5 py-3 text-center text-xl font-bold shadow">
            <p>{mateLeft ? `${partnerName} left the river.` : `Waiting for ${partnerName}…`}</p>
            {mateLeft && <button type="button" onClick={backToLobby} className={`${BTN} mt-3 bg-[#F7B731]`}>Back to the start</button>}
          </div>
        </div>
      )}

      {phase === 'results' && outcome && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#24345C]/45 p-3">
          <div role="dialog" aria-modal="true" aria-labelledby="river-results" className="max-h-full w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 text-center">
            <svg viewBox="0 0 240 124" className="mx-auto h-24" aria-hidden="true"><Milo x={80} y={118} s={0.95} /><Pico x={160} y={112} s={1.05} /></svg>
            <h3 id="river-results" className="text-3xl font-black" style={{ fontFamily: 'var(--font-kid-heading)' }}>The post is delivered!</h3>
            <p className="mt-2">All {spec.bag} letters in the post bag, delivered in {mmss(outcome.seconds)}.</p>
            {!go?.solo && (
              <p className="mt-1">You grabbed {outcome.mine} and {partnerName} grabbed {outcome.theirs}. Brightwater says thank you!</p>
            )}
            {!go?.solo && (
              <div className="mt-4 rounded-2xl bg-[#E4F4FA] p-3 text-left">
                <p className="font-bold">Talk about it</p>
                <ul className="mt-1 list-disc pl-5">
                  <li>Who should we deliver to next?</li>
                  <li>If you could send a letter to anyone, who would it be?</li>
                </ul>
              </div>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={backToLobby} className={`${BTN} min-h-14 bg-[#F7B731] px-8 text-lg`}>Play again</button>
              <button type="button" onClick={leave} className={`${BTN} min-h-14 bg-[#E4F4FA]`}>Back to games</button>
            </div>
          </div>
        </div>
      )}

      {(phase === 'playing' || phase === 'countdown') && (
        <button type="button" onClick={leave} aria-label="Leave River Run" className={`${ICON_BTN} absolute bottom-5 right-3 bg-white/90 shadow`}>
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
