'use client';

/**
 * Spot It Together board: your version of the picture. Tap something you
 * think is different; if it is, it gets circled on both screens. The
 * "Try asking" card suggests a question about something in the picture
 * (not always a difference, so it doesn't give the game away).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, MessageCircleQuestion, RefreshCw } from 'lucide-react';
import type { Player } from '@/lib/games';
import {
  SI_H, SI_LEVELS, SI_SCENES, SI_SCENE_NAMES, SI_SPEC, SI_SPOTS, SI_W, buildRound, spotAt,
  type SILevel, type SIScene, type SIState,
} from '@/lib/games/spot-it';
import { SpotItScene } from './spot-it-scenes';
import { BORDER, ChipGroup, INK, MUTED, PLAYER_RGB, PRIMARY, RING, SURFACE, randomSeed } from './puzzle-ui';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];

const HINT_AFTER_MS = 40_000;
const QUIET = `min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`;

export function SpotItBoard({ s, me, play, names }: { s: SIState; me: Player | null; play: Play; names: Names }) {
  const round = useMemo(() => buildRound(s.scene, s.level, s.seed), [s.scene, s.level, s.seed]);
  const spots = SI_SPOTS[s.scene];
  const mine = round.looks[me ?? 0];
  const partner = me === null ? null : names[1 - me];
  const done = s.outcome !== null;
  const total = round.diffs.length;

  // Local feedback for a tap on something that isn't different.
  const [miss, setMiss] = useState<{ x: number; y: number; id: number } | null>(null);
  useEffect(() => {
    if (!miss) return;
    const t = window.setTimeout(() => setMiss(null), 1100);
    return () => window.clearTimeout(t);
  }, [miss]);

  // A question to ask, about anything not yet found.
  const [ask, setAsk] = useState(0);
  const askable = spots.map((_, i) => i).filter((i) => !s.found.includes(i));
  const askSpot = askable.length ? askable[(ask * 7 + s.seed) % askable.length] : null;

  // A hint (a soft glow near one difference), offered after a quiet spell.
  const [quietSince, setQuietSince] = useState(() => Date.now());
  const [canHint, setCanHint] = useState(false);
  const [hint, setHint] = useState<number | null>(null);
  const foundKey = `${s.seed}:${s.found.length}`;
  const lastKey = useRef(foundKey);
  useEffect(() => {
    if (lastKey.current === foundKey) return;
    lastKey.current = foundKey;
    // A find (or a new picture) resets the hint clock.
    setQuietSince(Date.now()); setCanHint(false); setHint(null);
  }, [foundKey]);
  useEffect(() => {
    if (done || canHint) return;
    const t = window.setTimeout(() => setCanHint(true), Math.max(0, HINT_AFTER_MS - (Date.now() - quietSince)));
    return () => window.clearTimeout(t);
  }, [quietSince, canHint, done]);
  useEffect(() => {
    if (hint === null) return;
    const t = window.setTimeout(() => setHint(null), 4000);
    return () => window.clearTimeout(t);
  }, [hint]);
  const showHint = () => {
    const left = round.diffs.filter((d) => !s.found.includes(d));
    if (left.length) setHint(left[Math.floor(Math.random() * left.length)]);
  };

  const tryTap = (i: number | null, x: number, y: number) => {
    if (me === null || done) return;
    if (i !== null && s.found.includes(i)) return;
    if (i !== null && round.diffs.includes(i)) play({ kind: 'tap', spot: i });
    else setMiss({ x, y, id: Date.now() });
  };
  const onPicture = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = pt.matrixTransform(m.inverse());
    tryTap(spotAt(s.scene, p.x, p.y), p.x, p.y);
  };

  const [nextScene, setNextScene] = useState<SIScene>(s.scene);
  const [nextLevel, setNextLevel] = useState<SILevel>(s.level);
  const [changing, setChanging] = useState(false);

  const missText = partner ? `Not that one. Ask ${partner} what theirs looks like!` : 'Not that one.';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-lg font-bold ${INK}`} aria-live="polite">
          Found {s.found.length} of {total}
          <span className="ml-2 inline-flex gap-1 align-middle" aria-hidden="true">
            {round.diffs.map((d, k) => (
              <span key={d} className="inline-block h-4 w-4 rounded-full border-2 border-[var(--portal-border,#ccc)]"
                    style={k < s.found.length ? { background: `rgb(${PLAYER_RGB[s.finders[k]]})`, borderColor: `rgb(${PLAYER_RGB[s.finders[k]]})` } : undefined} />
            ))}
          </span>
        </p>
        <p className={`text-sm ${MUTED}`}>{SI_SCENE_NAMES[s.scene]} · {SI_SPEC[s.level].label}</p>
      </div>

      <div className={`relative overflow-hidden rounded-3xl border-4 ${BORDER}`}>
        <svg viewBox={`0 0 ${SI_W} ${SI_H}`} className={`block h-auto w-full ${me !== null && !done ? 'cursor-pointer' : ''}`} onClick={onPicture}
             role="img" aria-label={`Your ${SI_SCENE_NAMES[s.scene].toLowerCase()} picture. ${partner ? `${partner}'s picture is a little different.` : ''}`}>
          <SpotItScene scene={s.scene} looks={mine} />
          {hint !== null && (() => {
            const [x, y, w, h] = spots[hint].box;
            return <circle cx={x + w / 2 + 30} cy={y + h / 2 - 20} r={130} fill="#F7D046" opacity={0.28} className="motion-safe:animate-pulse" pointerEvents="none" />;
          })()}
          {s.found.map((i, k) => {
            const [x, y, w, h] = spots[i].box;
            const c = `rgb(${PLAYER_RGB[s.finders[k]]})`;
            return (
              <g key={i} pointerEvents="none">
                <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2 + 14} ry={h / 2 + 14} fill="none" stroke="#FFFFFF" strokeWidth={12} />
                <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2 + 14} ry={h / 2 + 14} fill="none" stroke={c} strokeWidth={7} />
              </g>
            );
          })}
          {miss && (
            <g key={miss.id} pointerEvents="none">
              <circle cx={miss.x} cy={miss.y} r={22} fill="#FFFFFF" opacity={0.85} />
              <path d={`M${miss.x - 10} ${miss.y - 10}l20 20M${miss.x + 10} ${miss.y - 10}l-20 20`} stroke="#9AA3AD" strokeWidth={6} strokeLinecap="round" />
            </g>
          )}
        </svg>
        {miss && <p role="status" className="absolute inset-x-2 top-2 rounded-xl bg-white/95 px-3 py-1.5 text-center text-sm font-bold text-[#3B3A4A] shadow">{missText}</p>}
      </div>

      {!done && me !== null && (
        <section aria-label="Talk" className={`space-y-2 rounded-3xl border ${BORDER} ${SURFACE} p-3`}>
          <div className="flex items-start gap-3">
            <MessageCircleQuestion className="mt-0.5 h-7 w-7 shrink-0 text-[var(--portal-primary)]" aria-hidden="true" />
            <p className={`text-base ${INK}`}>
              {askSpot !== null && <>Try asking{partner ? ` ${partner}` : ''}: <span className="font-bold">“{spots[askSpot].ask}”</span></>}
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={QUIET} onClick={() => setAsk((a) => a + 1)}>
            <RefreshCw className="mr-1 inline h-4 w-4" aria-hidden="true" />Another question
          </button>
          {canHint && (
            <button type="button" className={QUIET} onClick={showHint}>
              <Lightbulb className="mr-1 inline h-4 w-4" aria-hidden="true" />Hint
            </button>
          )}
          </div>
        </section>
      )}

      {!done && me !== null && (
        <details className={`rounded-2xl border ${BORDER} ${SURFACE} p-3`}>
          <summary className={`min-h-10 cursor-pointer text-base font-bold ${INK} ${RING}`}>Pick from a list instead</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {spots.map((sp, i) => {
              const got = s.found.includes(i);
              return (
                <button key={i} type="button" disabled={got} onClick={() => tryTap(i, sp.box[0] + sp.box[2] / 2, sp.box[1] + sp.box[3] / 2)}
                        className={`min-h-12 rounded-2xl border-2 px-4 font-bold ${BORDER} ${INK} ${RING} disabled:opacity-60`}>
                  {sp.name.replace(/^the /, '')}{got ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
        </details>
      )}

      {done && (
        <section aria-label="All found" className={`rounded-3xl border ${BORDER} ${SURFACE} p-4 text-center`}>
          <p className={`text-2xl font-bold ${INK}`}>You found all {total} together!</p>
          <p className={`mt-1 ${MUTED}`}>
            {me === null
              ? <>{names[0]} found {s.finders.filter((f) => f === 0).length} and {names[1]} found {s.finders.filter((f) => f === 1).length}.</>
              : <>You found {s.finders.filter((f) => f === me).length} and {partner} found {s.finders.filter((f) => f !== me).length}.</>}
          </p>
          <p className={`mt-2 ${INK}`}>Now talk about it: what was the funniest difference?</p>
        </section>
      )}

      {me !== null && (done || changing ? (
        <section aria-label="New picture" className={`space-y-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <ChipGroup label="Picture" value={nextScene} onChange={setNextScene}
                     options={SI_SCENES.map((id) => ({ id, label: SI_SCENE_NAMES[id] }))} />
          <ChipGroup label="Differences" value={nextLevel} onChange={setNextLevel}
                     options={SI_LEVELS.map((id) => ({ id, label: SI_SPEC[id].label, hint: SI_SPEC[id].hint }))} />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={PRIMARY} onClick={() => { setChanging(false); play({ kind: 'new', scene: nextScene, level: nextLevel, seed: randomSeed() }); }}>
              New pictures for both of you
            </button>
            {!done && <button type="button" onClick={() => setChanging(false)} className={QUIET}>Keep this one</button>}
          </div>
        </section>
      ) : (
        <div className="text-center">
          <button type="button" onClick={() => { setNextScene(s.scene); setNextLevel(s.level); setChanging(true); }} className={QUIET}>
            Change picture
          </button>
        </div>
      ))}
    </div>
  );
}
