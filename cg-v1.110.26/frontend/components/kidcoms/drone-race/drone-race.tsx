'use client';

/**
 * Solar Sprint: a friendly drone race on a call. Pick a drone in the
 * hangar, both press Ready, and race through a solarpunk world. Bumps only
 * slow you down; everyone finishes and everyone gets an award.
 *
 * Sync (race-core.ts, Daily app-messages of type 'cg-race'): lobby choices
 * are shared every couple of seconds; the host (smallest session id) starts
 * the race with a seed, so both devices build the same track; during the
 * race each device sends its own position a dozen times a second.
 *
 * Controls: each player picks "Help me steer" (assisted) or "I fly it
 * myself" (manual), in the hangar or mid-race with the button bottom-left
 * (or the H key). Each device flies its own drone, so the choice stays on
 * that device; it is shared in the lobby only so the other player can see it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { ChevronLeft, ChevronRight, Flag, Gamepad2, Gauge, HandHelping, Rocket, Sparkles, Timer, Trophy, Turtle, X } from 'lucide-react';
import { choosePlayers, makeEpoch } from '../games/game-sync';
import {
  BIOMES, DRONES, HEAD_START, MAX_LAPS, awards, buildTrack, raceMsg, readRaceMsg, startFlight, stepFlight,
  type Award, type ControlMode, type Flight, type RaceMsg, type RaceResult,
} from './race-core';
import type { DronePreview, RaceWorld, RacerView } from './race-world';

interface Participant { odId: string; odName: string; isLocal: boolean }
interface Props {
  call: DailyCall | null;
  participants: Map<string, Participant>;
  onExit: () => void;
}

type Phase = 'lobby' | 'countdown' | 'racing' | 'results';
interface Setup { biome: string; laps: number; at: number; by: string }
interface Partner { drone: string; ready: boolean; gift: boolean; mode?: ControlMode; seen: number }
interface GoInfo { race: string; biome: string; seed: number; laps: number; gifts: [boolean, boolean] }
interface Pose { d: number; x: number; y: number; s: number; at: number }

const LOBBY_EVERY_MS = 1500;
const POSE_EVERY_MS = 80;
const COUNTDOWN_MS = 3000;
const PARTNER_WAIT_MS = 40000;
const DRONE_KEY = 'cg-solar-sprint-drone';
/** Older setting (steering help on/off); read once so a saved choice carries over. */
const EASY_KEY = 'cg-solar-sprint-easy';
const CONTROL_KEY = 'cg-solar-sprint-control';

function readControlMode(): ControlMode {
  const v = readPref(CONTROL_KEY, '');
  if (v === 'assist' || v === 'manual') return v;
  return readPref(EASY_KEY, '1') === '0' ? 'manual' : 'assist';
}

const MODE_COPY: Record<ControlMode, { title: string; detail: string; short: string }> = {
  assist: { title: 'Help me steer', detail: 'The drone helps you fly through the rings.', short: 'Helper on' },
  manual: { title: 'I fly it myself', detail: 'You steer and pick your speed. No help!', short: 'You fly!' },
};

/** Two big cards: how this player wants to fly. */
function ControlPicker({ mode, setMode }: { mode: ControlMode; setMode: (m: ControlMode) => void }) {
  return (
    <div role="radiogroup" aria-label="How do you want to fly?" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {(['assist', 'manual'] as const).map((m) => {
        const Icon = m === 'assist' ? HandHelping : Gamepad2;
        const on = mode === m;
        return (
          <button key={m} type="button" role="radio" aria-checked={on} onClick={() => setMode(m)}
                  className={`flex min-h-16 items-center gap-3 rounded-2xl border-4 p-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${on ? 'border-white bg-[#FFB547] text-[#14213D]' : 'border-transparent bg-white/10 text-white'}`}>
            <Icon className="h-8 w-8 shrink-0" aria-hidden="true" />
            <span>
              <span className="block text-lg font-bold">{MODE_COPY[m].title}</span>
              <span className={`block text-sm ${on ? 'text-[#14213D]/80' : 'text-white/80'}`}>{MODE_COPY[m].detail}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const BTN = 'min-h-12 rounded-2xl px-5 text-base font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white';
/** Square icon buttons (no side padding, so the icon keeps its size). */
const ICON_BTN = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white';

function readPref(key: string, fallback: string): string {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writePref(key: string, v: string) {
  try { window.localStorage.setItem(key, v); } catch { /* private mode */ }
}
/** Wall-clock time (kept out of render code). */
const clock = () => Date.now();

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function Hangar({ drone, setDrone }: { drone: string; setDrone: (id: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<DronePreview | null>(null);
  const spec = DRONES.find((d) => d.id === drone) ?? DRONES[0];
  useEffect(() => {
    let raf = 0, alive = true, last = performance.now();
    let ro: ResizeObserver | null = null;
    import('./race-world').then(({ DronePreview: P }) => {
      if (!alive || !canvasRef.current) return;
      const p = new P(canvasRef.current, prefersReducedMotion());
      previewRef.current = p;
      p.show(drone);
      const fit = () => { const c = canvasRef.current; if (c) p.resize(c.clientWidth, c.clientHeight); };
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(canvasRef.current);
      const loop = (now: number) => { p.frame((now - last) / 1000); last = now; raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    });
    return () => { alive = false; cancelAnimationFrame(raf); ro?.disconnect(); previewRef.current?.dispose(); previewRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; show() below swaps the drone
  }, []);
  useEffect(() => { previewRef.current?.show(drone); }, [drone]);
  const i = DRONES.findIndex((d) => d.id === drone);
  const step = (k: number) => setDrone(DRONES[(i + k + DRONES.length) % DRONES.length].id);
  return (
    <section aria-label="Pick your drone" className="rounded-3xl bg-white/10 p-3">
      <div className="relative">
        <canvas ref={canvasRef} className="block h-44 w-full sm:h-56" aria-hidden="true" />
        <button type="button" onClick={() => step(-1)} aria-label="Previous drone" className={`${BTN} absolute left-0 top-1/2 -translate-y-1/2 bg-white/15 px-3 text-white`}>
          <ChevronLeft className="h-6 w-6" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => step(1)} aria-label="Next drone" className={`${BTN} absolute right-0 top-1/2 -translate-y-1/2 bg-white/15 px-3 text-white`}>
          <ChevronRight className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>
      <p className="text-center text-2xl font-bold text-white" style={{ fontFamily: 'var(--font-kid-heading)' }} aria-live="polite">{spec.name}</p>
      <p className="text-center text-sm text-white/80">{spec.tagline}</p>
      <div role="radiogroup" aria-label="Drones" className="mt-2 flex flex-wrap justify-center gap-2">
        {DRONES.map((d) => (
          <button key={d.id} type="button" role="radio" aria-checked={d.id === drone} aria-label={d.name} onClick={() => setDrone(d.id)}
                  className={`h-11 w-11 rounded-full border-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${d.id === drone ? 'border-white' : 'border-white/20'}`}
                  style={{ background: `linear-gradient(135deg, ${d.body} 55%, ${d.glow} 55%)` }} />
        ))}
      </div>
    </section>
  );
}

export function DroneRace({ call, participants, onExit }: Props) {
  const { localId, players, partner } = useMemo(() => {
    const list = Array.from(participants.values());
    return {
      localId: list.find((p) => p.isLocal)?.odId ?? null,
      players: choosePlayers(list.map((p) => p.odId)),
      partner: list.find((p) => !p.isLocal) ?? null,
    };
  }, [participants]);
  const isHost = !!localId && localId === players.host;
  const role: 0 | 1 = isHost ? 0 : 1;
  const partnerName = partner?.odName || 'Your partner';

  const [phase, setPhase] = useState<Phase>('lobby');
  const [drone, setDroneState] = useState(() => readPref(DRONE_KEY, 'sunbird'));
  const [mode, setModeState] = useState<ControlMode>(readControlMode);
  const [ready, setReady] = useState(false);
  const [gift, setGift] = useState(false);
  const [setup, setSetup] = useState<Setup>({ biome: BIOMES[0].id, laps: 2, at: 0, by: '' });
  const [mate, setMate] = useState<Partner | null>(null);
  const [mateLeft, setMateLeft] = useState(false);
  const [go, setGo] = useState<GoInfo | null>(null);
  const [count, setCount] = useState(3);
  const [hud, setHud] = useState({ lap: 1, time: 0, rings: 0, place: 1, boost: 0, myP: 0, mateP: 0, bump: 0 });
  const [mine, setMine] = useState<RaceResult | null>(null);
  const [theirs, setTheirs] = useState<RaceResult | null>(null);
  const [waitedOut, setWaitedOut] = useState(false);

  const setDrone = (id: string) => { setDroneState(id); writePref(DRONE_KEY, id); };
  const setMode = useCallback((m: ControlMode) => { setModeState(m); writePref(CONTROL_KEY, m); }, []);

  const send = useCallback((m: RaceMsg) => {
    try { call?.sendAppMessage(raceMsg(m), '*'); } catch { /* not joined */ }
  }, [call]);

  // Refs for the game loop and message handler.
  const st = useRef({ phase: phase as Phase, drone, ready, gift, setup, go, mate, mode });
  const poses = useRef<Pose[]>([]);
  const worldRef = useRef<RaceWorld | null>(null);
  const flightRef = useRef<Flight | null>(null);

  // ── Messages ───────────────────────────────────────────────────────────
  const startRace = useCallback((g: GoInfo) => {
    setGo(g);
    poses.current = [];
    setMine(null);
    setTheirs(null);
    setWaitedOut(false);
    setReady(false);
    setPhase('countdown');
  }, []);

  useEffect(() => {
    if (!call) return;
    const onMsg = (ev: { data?: unknown; fromId?: string }) => {
      const m = readRaceMsg(ev?.data);
      if (!m || !ev.fromId || ev.fromId === localId) return;
      const cur = st.current;
      switch (m.kind) {
        case 'lobby':
          setMateLeft(false);
          setMate({ drone: m.drone, ready: m.ready, gift: m.gift, mode: m.mode, seen: clock() });
          break;
        case 'setup':
          if (m.at > cur.setup.at || (m.at === cur.setup.at && ev.fromId > cur.setup.by)) setSetup({ biome: m.biome, laps: m.laps, at: m.at, by: ev.fromId });
          break;
        case 'go':
          if (ev.fromId === players.host && (cur.phase === 'lobby' || cur.phase === 'results' || (cur.phase === 'countdown' && cur.go?.race !== m.race))) startRace(m);
          break;
        case 'pose':
          if (cur.go && m.race === cur.go.race) {
            poses.current.push({ d: m.d, x: m.x, y: m.y, s: m.s, at: performance.now() });
            if (poses.current.length > 8) poses.current.shift();
          }
          break;
        case 'done':
          if (cur.go && m.race === cur.go.race) setTheirs(m.result);
          break;
        case 'leave':
          setMateLeft(true);
          setMate(null);
          break;
      }
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [call, localId, players.host, startRace]);

  // Tell the other device we left.
  useEffect(() => () => send({ kind: 'leave' }), [send]);

  // Lobby: share choices now and every so often (so a late joiner catches up).
  useEffect(() => {
    if (phase !== 'lobby') return;
    const share = () => {
      send({ kind: 'lobby', drone: st.current.drone, ready: st.current.ready, gift: st.current.gift, mode: st.current.mode });
      if (st.current.setup.at > 0) send({ kind: 'setup', biome: st.current.setup.biome, laps: st.current.setup.laps, at: st.current.setup.at });
    };
    share();
    const id = window.setInterval(share, LOBBY_EVERY_MS);
    return () => window.clearInterval(id);
  }, [phase, drone, ready, gift, setup, mode, send]);

  /** Change the world or laps; reads the latest choice so quick taps don't undo each other. */
  const setupRef = useRef(setup);
  useEffect(() => { setupRef.current = setup; }, [setup]);
  const chooseSetup = (change: { biome?: string; laps?: number }) => {
    const cur = setupRef.current;
    const next = { biome: change.biome ?? cur.biome, laps: change.laps ?? cur.laps, at: Math.max(clock(), cur.at + 1), by: localId ?? '' };
    setupRef.current = next;
    setSetup(next);
    send({ kind: 'setup', biome: next.biome, laps: next.laps, at: next.at });
  };

  // A clock tick in the lobby, to notice when the other person stops answering.
  const [now, setNow] = useState(clock);
  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  const mateFresh = !!mate && now - mate.seen < LOBBY_EVERY_MS * 3;

  // Host: start once when both are ready. One race id per start, never
  // re-sent (lobby updates keep arriving while it starts).
  const sentGo = useRef<string | null>(null);
  const goTimer = useRef<number | null>(null);
  useEffect(() => {
    if (phase === 'lobby' && !ready) sentGo.current = null;
    if (!isHost || phase !== 'lobby' || !ready || !mate?.ready || sentGo.current) return;
    const g: GoInfo = {
      race: makeEpoch(), biome: setup.biome, seed: Math.floor(Math.random() * 2 ** 31), laps: setup.laps,
      gifts: [gift, mate.gift],
    };
    sentGo.current = g.race;
    send({ kind: 'go', ...g });
    // Start a moment after the message, so both countdowns line up.
    goTimer.current = window.setTimeout(() => startRace(g), 120);
  }, [isHost, phase, ready, mate, setup, gift, send, startRace]);
  useEffect(() => () => { if (goTimer.current !== null) window.clearTimeout(goTimer.current); }, []);

  // ── The race ───────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keys = useRef({ x: 0, y: 0, t: 0 });
  /** Faster / Slower buttons (manual): held = 1 or -1, else 0. */
  const throttleBtn = useRef(0);
  const [throttleUi, setThrottleUi] = useState(0);
  const holdThrottle = (v: number) => { throttleBtn.current = v; setThrottleUi(v); };
  // The buttons go away with the helper on (or between races): let go of them.
  useEffect(() => { if (mode === 'assist' || phase === 'lobby') { throttleBtn.current = 0; setThrottleUi(0); } }, [mode, phase]);
  const stick = useRef<{ id: number; ox: number; oy: number; x: number; y: number } | null>(null);
  const [stickUi, setStickUi] = useState<{ ox: number; oy: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (phase !== 'countdown' || !go || !canvasRef.current) return;
    let alive = true, raf = 0;
    let ro: ResizeObserver | null = null;
    const track = buildTrack(go.biome, go.seed);
    const headStart = go.gifts[1 - role] ? HEAD_START : 0;
    // Host on the left lane, guest on the right.
    const flight = startFlight(track, go.laps, headStart, role === 0 ? -2 : 2);
    flightRef.current = flight;
    const mateDrone = st.current.mate?.drone ?? null;
    const begin = performance.now();
    let last = begin, lastPose = 0, lastHud = 0, racing = false, bumpFlash = 0;

    import('./race-world').then(({ RaceWorld: W }) => {
      if (!alive || !canvasRef.current) return;
      const world = new W({ canvas: canvasRef.current, track, myDrone: st.current.drone, otherDrone: mateDrone, otherName: partnerName, reducedMotion: prefersReducedMotion() });
      worldRef.current = world;
      const fit = () => { const c = canvasRef.current; if (c) world.resize(c.clientWidth, c.clientHeight); };
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(canvasRef.current);

      const loop = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const left = COUNTDOWN_MS - (now - begin);
        if (!racing) {
          setCount(Math.max(0, Math.ceil(left / 1000)));
          if (left <= 0) { racing = true; setPhase('racing'); }
        }
        if (racing && !flight.finished) {
          const s = stick.current;
          const steerX = s ? Math.max(-1, Math.min(1, (s.x - s.ox) / 70)) : keys.current.x;
          const steerY = s ? Math.max(-1, Math.min(1, -(s.y - s.oy) / 70)) : keys.current.y;
          const ringBefore = flight.nextRing;
          const throttle = throttleBtn.current || keys.current.t;
          const events = stepFlight(track, flight, { steerX, steerY, mode: st.current.mode, throttle }, dt);
          if (events.includes('ring')) world.popRing((ringBefore + track.rings.length) % track.rings.length);
          if (events.includes('bump')) bumpFlash = now;
          if (events.includes('finish')) {
            const best = Math.min(...flight.laps);
            const result: RaceResult = { time: flight.time, best, rings: flight.rings, bumps: flight.bumps, top: flight.topSpeed };
            setMine(result);
            send({ kind: 'done', race: go.race, result });
          }
          if (now - lastPose > POSE_EVERY_MS) {
            lastPose = now;
            send({ kind: 'pose', race: go.race, d: Math.round(flight.d * 10) / 10, x: Math.round(flight.x * 100) / 100, y: Math.round(flight.y * 100) / 100, s: Math.round(flight.speed * 10) / 10 });
          }
        }
        // The other drone, drawn about 100 ms behind its latest position, smoothed.
        let other: RacerView | null = null;
        const ps = poses.current;
        if (ps.length) {
          const tRender = now - 110;
          let a = ps[0], b = ps[ps.length - 1];
          for (let i = 0; i < ps.length - 1; i += 1) if (ps[i].at <= tRender && ps[i + 1].at >= tRender) { a = ps[i]; b = ps[i + 1]; break; }
          const span = b.at - a.at;
          const k = span > 0 ? Math.max(0, Math.min(1.5, (tRender - a.at) / span)) : 1;
          const stale = now - ps[ps.length - 1].at > 5000;
          if (!stale) other = { d: a.d + (b.d - a.d) * k, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, speed: b.s, boost: b.s > 32, wobble: 0 };
        }
        world.frame(dt, { d: flight.d, x: flight.x, y: flight.y, speed: flight.speed, boost: flight.boost > 0, wobble: flight.wobble }, other);
        if (now - lastHud > 100) {
          lastHud = now;
          const L = track.length;
          setHud({
            lap: Math.min(go.laps, Math.floor(flight.d / L) + 1), time: flight.time, rings: flight.rings,
            place: other && other.d > flight.d ? 2 : 1, boost: flight.boost,
            myP: Math.min(1, flight.d / flight.goal), mateP: other ? Math.min(1, other.d / flight.goal) : 0,
            bump: now - bumpFlash < 700 ? 1 : 0,
          });
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      worldRef.current?.dispose();
      worldRef.current = null;
    };
    // The world lives for the whole race (countdown, racing and results).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);

  // Keys: arrows / WASD steer; Space faster and Shift slower (when you fly
  // it yourself); H turns the helper on or off.
  useEffect(() => {
    if (phase !== 'racing' && phase !== 'countdown') return;
    const down = new Set<string>();
    const apply = () => {
      keys.current.x = (down.has('ArrowRight') || down.has('d') ? 1 : 0) - (down.has('ArrowLeft') || down.has('a') ? 1 : 0);
      keys.current.y = (down.has('ArrowUp') || down.has('w') ? 1 : 0) - (down.has('ArrowDown') || down.has('s') ? 1 : 0);
      keys.current.t = (down.has(' ') ? 1 : 0) - (down.has('Shift') ? 1 : 0);
    };
    const key = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const kd = (e: KeyboardEvent) => {
      const k = key(e);
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', ' ', 'Shift'].includes(k)) { e.preventDefault(); down.add(k); apply(); }
      else if (k === 'h' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setMode(st.current.mode === 'assist' ? 'manual' : 'assist'); }
    };
    // Space would also press a focused button on key-up; it is the throttle here.
    const ku = (e: KeyboardEvent) => { const k = key(e); if (k === ' ') e.preventDefault(); down.delete(k); apply(); };
    const blur = () => { down.clear(); apply(); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur);
      keys.current = { x: 0, y: 0, t: 0 };
    };
  }, [phase, setMode]);

  // Results once both have finished (or the other person left, or took too long).
  const resultsReady = !!mine && (!!theirs || mateLeft || waitedOut || !partner);
  useEffect(() => {
    if (!mine || resultsReady) return;
    const t = window.setTimeout(() => setWaitedOut(true), PARTNER_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [mine, resultsReady]);
  const view: Phase = phase === 'racing' && resultsReady ? 'results' : phase;
  useEffect(() => { st.current = { phase: view, drone, ready, gift, setup, go, mate, mode }; });

  const myAwards: Award[] = useMemo(() => {
    if (!mine) return [];
    if (!theirs) return [{ title: 'Finished!', detail: `${mine.time.toFixed(1)} seconds, ${mine.rings} rings` }];
    const [a0, a1] = role === 0 ? awards(mine, theirs) : awards(theirs, mine);
    return role === 0 ? a0 : a1;
  }, [mine, theirs, role]);
  const mateAwards: Award[] = useMemo(() => {
    if (!mine || !theirs) return [];
    const [a0, a1] = role === 0 ? awards(mine, theirs) : awards(theirs, mine);
    return role === 0 ? a1 : a0;
  }, [mine, theirs, role]);

  const leave = () => { send({ kind: 'leave' }); onExit(); };
  const backToLobby = () => { sentGo.current = null; setGo(null); setPhase('lobby'); };

  // ── Lobby screen ───────────────────────────────────────────────────────
  if (phase === 'lobby') {
    const mateSpec = mate ? DRONES.find((d) => d.id === mate.drone) : null;
    return (
      <div className="mx-auto max-w-2xl space-y-4 rounded-3xl bg-[#14213D] p-4 text-white">
        {/* Leave on the left: the call bubble covers the top-right corner on phones. */}
        <div className="flex items-center gap-3 pr-24 md:pr-0">
          <button type="button" onClick={leave} aria-label="Leave the race" className={`${ICON_BTN} bg-white/15 text-white`}>
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>Solar Sprint</h2>
            <p className="text-sm text-white/80">A friendly drone race. Bumps only slow you down.</p>
          </div>
        </div>
        {mateLeft && <p role="status" className="rounded-2xl bg-white/10 p-3 text-center font-bold">{partnerName} left the race.</p>}

        <Hangar drone={drone} setDrone={setDrone} />

        <section aria-label="Where to race" className="space-y-2">
          <p className="font-bold">Where to race</p>
          <div role="radiogroup" aria-label="World" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {BIOMES.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={setup.biome === b.id} onClick={() => chooseSetup({ biome: b.id })}
                      className={`rounded-2xl border-4 p-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${setup.biome === b.id ? 'border-white' : 'border-transparent'}`}
                      style={{ background: `linear-gradient(180deg, ${b.sky[0]}, ${b.sky[1]} 55%, ${b.ground[0]} 56%, ${b.ground[1]})` }}>
                <span className="block text-lg font-bold text-[#14213D]">{b.name}</span>
                <span className="block text-sm font-semibold text-[#14213D]/80">{b.blurb}</span>
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Laps" className="flex flex-wrap items-center gap-2">
            <span className="font-bold">Laps:</span>
            {Array.from({ length: MAX_LAPS }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={setup.laps === n} onClick={() => chooseSetup({ laps: n })}
                      className={`${BTN} ${setup.laps === n ? 'bg-white text-[#14213D]' : 'bg-white/15 text-white'}`}>{n}</button>
            ))}
          </div>
        </section>

        <section aria-label="How to fly" className="space-y-2">
          <p className="font-bold">How do you want to fly?</p>
          <ControlPicker mode={mode} setMode={setMode} />
          <p className="text-sm text-white/80">You can change this during the race too.</p>
        </section>

        <section aria-label="Options" className="space-y-2">
          {partner && (
            <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-white/10 px-4">
              <input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} className="h-6 w-6" />
              <span><span className="font-bold">Give {partnerName} a head start</span></span>
            </label>
          )}
        </section>

        <section aria-label="Ready" className="space-y-2 text-center" aria-live="polite">
          {partner ? (
            <p className="text-base">
              {mateFresh && mateSpec ? <>{partnerName} picked <span className="font-bold">{mateSpec.name}</span>{mate?.ready ? ' and is ready!' : '.'}</> : `Waiting for ${partnerName} to open Solar Sprint…`}
              {mateFresh && mate?.mode ? ` ${mate.mode === 'manual' ? 'They are flying it themselves.' : 'They have the steering helper on.'}` : ''}
              {mate?.gift ? ` ${partnerName} is giving you a head start.` : ''}
            </p>
          ) : <p>Nobody else is on the call, so you can fly on your own.</p>}
          {partner ? (
            <button type="button" onClick={() => setReady((r) => !r)} className={`${BTN} min-h-14 px-8 text-lg ${ready ? 'bg-white/20 text-white' : 'bg-[#FFB547] text-[#14213D]'}`}>
              {ready ? (mate?.ready ? 'Starting…' : 'Ready! (tap to wait)') : "I'm ready"}
            </button>
          ) : (
            <button type="button" onClick={() => startRace({ race: makeEpoch(), biome: setup.biome, seed: Math.floor(Math.random() * 2 ** 31), laps: setup.laps, gifts: [false, false] })}
                    className={`${BTN} min-h-14 bg-[#FFB547] px-8 text-lg text-[#14213D]`}>
              Fly on my own
            </button>
          )}
        </section>
      </div>
    );
  }

  // ── Race screen (countdown, racing, results) ──────────────────────────
  const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  return (
    <div className="relative h-full min-h-[24rem] w-full overflow-hidden rounded-2xl bg-[#14213D] text-white">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none select-none"
        role="img"
        aria-label={`Solar Sprint race in ${BIOMES.find((b) => b.id === go?.biome)?.name ?? 'Garden City'}. Steer with the arrow keys, or drag on the screen.${mode === 'manual' ? ' Hold Space to go faster, Shift to slow down.' : ''} Press H to turn the steering helper ${mode === 'manual' ? 'on' : 'off'}.`}
        onPointerDown={(e) => {
          if (view !== 'racing' && phase !== 'countdown') return;
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
          stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
          const r = e.currentTarget.getBoundingClientRect();
          setStickUi({ ox: e.clientX - r.left, oy: e.clientY - r.top, x: e.clientX - r.left, y: e.clientY - r.top });
        }}
        onPointerMove={(e) => {
          const s = stick.current;
          if (!s || s.id !== e.pointerId) return;
          s.x = e.clientX; s.y = e.clientY;
          const r = e.currentTarget.getBoundingClientRect();
          setStickUi({ ox: s.ox - r.left, oy: s.oy - r.top, x: e.clientX - r.left, y: e.clientY - r.top });
        }}
        onPointerUp={() => { stick.current = null; setStickUi(null); }}
        onPointerCancel={() => { stick.current = null; setStickUi(null); }}
      />

      {/* Thumb stick where the finger went down */}
      {stickUi && (
        <div aria-hidden="true" className="pointer-events-none absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white/50 bg-white/10"
             style={{ left: stickUi.ox, top: stickUi.oy }}>
          <div className="absolute h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70"
               style={{ left: 56 + Math.max(-40, Math.min(40, stickUi.x - stickUi.ox)), top: 56 + Math.max(-40, Math.min(40, stickUi.y - stickUi.oy)) }} />
        </div>
      )}

      {/* Heads-up display (kept left: the call bubble sits top-right) */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5 text-base font-bold" aria-hidden={view !== 'racing'}>
        <span className="inline-flex items-center gap-2 rounded-xl bg-black/45 px-3 py-1"><Flag className="h-4 w-4" aria-hidden="true" /> Lap {hud.lap} of {go?.laps ?? 1}</span>
        <span className="inline-flex items-center gap-2 rounded-xl bg-black/45 px-3 py-1"><Timer className="h-4 w-4" aria-hidden="true" /> {fmt(hud.time)}</span>
        <span className="inline-flex items-center gap-2 rounded-xl bg-black/45 px-3 py-1"><Sparkles className="h-4 w-4" aria-hidden="true" /> {hud.rings} rings</span>
        {partner && !mateLeft && <span className="inline-flex items-center gap-2 rounded-xl bg-black/45 px-3 py-1"><Trophy className="h-4 w-4" aria-hidden="true" /> {hud.place === 1 ? 'In front' : 'Catch up!'}</span>}
        {hud.boost > 0 && <span className="inline-flex items-center gap-2 rounded-xl bg-[#FFB547] px-3 py-1 text-[#14213D]"><Gauge className="h-4 w-4" aria-hidden="true" /> Boost!</span>}
      </div>
      {hud.bump > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,transparent_55%,rgba(255,120,80,0.35))]" />}

      {/* Progress: both drones along the course */}
      <div className="pointer-events-none absolute inset-x-6 bottom-4 h-3 rounded-full bg-black/40" aria-hidden="true">
        <div className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white" style={{ left: `${hud.myP * 100}%`, background: DRONES.find((d) => d.id === drone)?.glow }} />
        {partner && !mateLeft && <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80" style={{ left: `${hud.mateP * 100}%`, background: DRONES.find((d) => d.id === mate?.drone)?.glow ?? '#ccc' }} />}
      </div>

      {view === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4 px-3">
          <p role="status" aria-live="assertive" className="text-8xl font-black drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {count > 0 ? count : 'Go!'}
          </p>
          <p className="max-w-md rounded-xl bg-black/45 px-4 py-2 text-center text-base font-bold">
            {mode === 'manual' ? 'You fly! Drag or use the arrow keys to steer. Hold Faster (or Space) to zoom.' : 'Drag on the screen (or use the arrow keys) to steer. The helper steers too.'}
          </p>
        </div>
      )}

      {view === 'racing' && mine && !theirs && !mateLeft && partner && (
        <div className="absolute inset-x-0 top-1/3 flex justify-center">
          <p role="status" className="rounded-2xl bg-black/55 px-5 py-3 text-xl font-bold">You finished! Waiting for {partnerName}…</p>
        </div>
      )}

      {view === 'results' && mine && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-3">
          <div role="dialog" aria-modal="true" aria-labelledby="race-results" className="max-h-full w-full max-w-lg overflow-y-auto rounded-3xl bg-[#14213D] p-5 text-center">
            <h3 id="race-results" className="text-3xl font-black" style={{ fontFamily: 'var(--font-kid-heading)' }}>Race finished!</h3>
            <p className="mt-1 text-white/80">{fmt(mine.time)} · {mine.rings} rings · {mine.bumps} bumps</p>
            <ul className="mt-4 space-y-2 text-left" aria-label="Your awards">
              {myAwards.map((a) => (
                <li key={a.title} className="flex items-center gap-3 rounded-2xl bg-[#FFB547] px-4 py-2 text-[#14213D]">
                  <Trophy className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <span><span className="block font-bold">{a.title}</span><span className="block text-sm">{a.detail}</span></span>
                </li>
              ))}
            </ul>
            {theirs && (
              <>
                <p className="mt-4 font-bold">{partnerName}&apos;s awards</p>
                <ul className="mt-2 space-y-2 text-left" aria-label={`${partnerName}'s awards`}>
                  {mateAwards.map((a) => (
                    <li key={a.title} className="flex items-center gap-3 rounded-2xl bg-white/15 px-4 py-2">
                      <Trophy className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span><span className="block font-bold">{a.title}</span><span className="block text-sm text-white/80">{a.detail}</span></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!theirs && partner && !mateLeft && <p className="mt-3 text-white/80">{partnerName} is still flying.</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={backToLobby} className={`${BTN} min-h-14 bg-[#FFB547] px-8 text-lg text-[#14213D]`}>Race again</button>
              <button type="button" onClick={leave} className={`${BTN} min-h-14 bg-white/15 text-white`}>Back to games</button>
            </div>
          </div>
        </div>
      )}

      {(view === 'racing' || view === 'countdown') && (
        <>
          {/* Helper on / off, any time during the race */}
          <button type="button" role="switch" aria-checked={mode === 'assist'} aria-label="Steering helper"
                  onClick={(e) => { setMode(mode === 'assist' ? 'manual' : 'assist'); e.currentTarget.blur(); }}
                  className={`${BTN} absolute bottom-10 left-3 flex min-h-14 items-center gap-2 px-4 ${mode === 'assist' ? 'bg-[#FFB547] text-[#14213D]' : 'bg-[#38E1FF] text-[#14213D]'}`}>
            {mode === 'assist' ? <HandHelping className="h-6 w-6" aria-hidden="true" /> : <Gamepad2 className="h-6 w-6" aria-hidden="true" />}
            <span className="flex flex-col items-start leading-tight">
              <span>{MODE_COPY[mode].short}</span>
              <span className="text-xs font-semibold opacity-80">Tap to {mode === 'assist' ? 'fly it yourself' : 'get help'}</span>
            </span>
          </button>

          {/* Speed, when you fly it yourself: hold to go faster or slower */}
          {mode === 'manual' && (
            <div className="absolute bottom-24 right-3 flex gap-2">
              {([[-1, 'Slower', Turtle], [1, 'Faster', Rocket]] as const).map(([v, label, Icon]) => (
                <button key={label} type="button" aria-label={`${label} (hold)`} aria-pressed={throttleUi === v}
                        onPointerDown={(e) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic */ } holdThrottle(v); }}
                        onPointerUp={() => holdThrottle(0)} onPointerCancel={() => holdThrottle(0)} onLostPointerCapture={() => holdThrottle(0)}
                        onKeyDown={(e) => { if (e.key === 'Enter') holdThrottle(v); }} onKeyUp={(e) => { if (e.key === 'Enter') holdThrottle(0); }}
                        onBlur={() => holdThrottle(0)} onContextMenu={(e) => e.preventDefault()}
                        className={`flex h-16 w-16 touch-none select-none flex-col items-center justify-center rounded-2xl text-xs font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${throttleUi === v ? 'bg-white text-[#14213D]' : 'bg-black/45 text-white'}`}>
                  <Icon className="h-7 w-7" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          )}

          <button type="button" onClick={leave} aria-label="Leave the race" className={`${ICON_BTN} absolute bottom-10 right-3 bg-black/45 text-white`}>
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
