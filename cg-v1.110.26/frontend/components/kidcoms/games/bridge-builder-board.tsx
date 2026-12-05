'use client';

/**
 * Bridge Builder board: the river, both banks, the tiles on the river and
 * each player's hand. Tap one of your tiles to pick it (tap again to turn
 * it), then tap a spot on the river. Tap a tile on the river to turn it or
 * take it back. When the path joins up, Milo walks over to Pico.
 */

import { useEffect, useMemo, useState } from 'react';
import { RotateCw, Undo2 } from 'lucide-react';
import type { Player } from '@/lib/games';
import {
  BB_LEVELS, BB_SPEC, E, N, S, W, buildLayout, pathAcross, sidesOf, type BBLevel, type BBState, type TileKind,
} from '@/lib/games/bridge-builder';
import { MP, Milo, Pico } from './milo-pico-art';
import { BORDER, ChipGroup, INK, MUTED, PLAYER_RGB, PRIMARY, RING, SURFACE, randomSeed } from './puzzle-ui';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];

const CELL = 100;
const BANK = 130;
const TOP = 30;
const WATER = '#3FA79A';
const WATER_DARK = '#2E8C80';
const WOOD = '#C98B52';
const PATH = '#F4E3C3';

/** A tile drawn in a 100 × 100 box at (x, y): a raft with a path to each open side. */
function TileArt({ kind, rot, x = 0, y = 0, ring }: { kind: TileKind; rot: number; x?: number; y?: number; ring?: string }) {
  const sides = sidesOf(kind, rot);
  const arm = (side: number) => {
    switch (side) {
      case N: return <rect x={38} y={0} width={24} height={62} />;
      case S: return <rect x={38} y={38} width={24} height={62} />;
      case E: return <rect x={38} y={38} width={62} height={24} />;
      default: return <rect x={0} y={38} width={62} height={24} />;
    }
  };
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={4} y={4} width={92} height={92} rx={12} fill={WOOD} stroke="#8C5A2E" strokeWidth={3} />
      <g stroke="#A8703F" strokeWidth={2} opacity={0.7}>
        <line x1={8} y1={30} x2={92} y2={30} /><line x1={8} y1={52} x2={92} y2={52} /><line x1={8} y1={74} x2={92} y2={74} />
      </g>
      <g fill={PATH} stroke="#B89567" strokeWidth={2}>
        {[N, E, S, W].filter((sd) => sides & sd).map((sd) => <g key={sd}>{arm(sd)}</g>)}
        <circle cx={50} cy={50} r={14} />
      </g>
      {ring && <rect x={2} y={2} width={96} height={96} rx={14} fill="none" stroke={ring} strokeWidth={6} />}
    </g>
  );
}

function TileButton({ kind, rot, label, pressed, disabled, ring, onClick }: {
  kind: TileKind; rot: number; label: string; pressed?: boolean; disabled?: boolean; ring?: string; onClick?: () => void;
}) {
  return (
    <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
            className={`rounded-xl p-0.5 disabled:cursor-default ${RING}`}>
      <svg viewBox="0 0 100 100" className="h-16 w-16 sm:h-20 sm:w-20" aria-hidden="true">
        <TileArt kind={kind} rot={rot} ring={ring} />
      </svg>
    </button>
  );
}

const KIND_NAMES: Record<TileKind, string> = { straight: 'Straight path', corner: 'Corner path', tee: 'Three-way path' };
const SIDE_WORDS = (sides: number) => [N, E, S, W].filter((s) => sides & s).map((s) => ({ [N]: 'up', [E]: 'right', [S]: 'down', [W]: 'left' } as Record<number, string>)[s]).join(', ');

export function BridgeBuilderBoard({ s, me, play, names }: { s: BBState; me: Player | null; play: Play; names: Names }) {
  const layout = useMemo(() => buildLayout(s.level, s.seed), [s.level, s.seed]);
  const { n, start, end, rocks, tiles } = layout;
  const done = s.outcome !== null;
  const other = me === null ? null : ((1 - me) as Player);
  const [sel, setSel] = useState<number | null>(null);
  const selTile = sel !== null && sel < tiles.length ? sel : null;
  const W_ = BANK * 2 + n * CELL;
  const H_ = TOP * 2 + n * CELL;
  const tileAt = useMemo(() => {
    const m = new Map<number, number>();
    s.at.forEach((c, t) => { if (c >= 0) m.set(c, t); });
    return m;
  }, [s.at]);

  // Milo walks the path when it's done (straight there if motion is reduced).
  const route = useMemo(() => (done ? pathAcross(layout, s.rot, s.at) : null), [done, layout, s.rot, s.at]);
  // Steps since the path was finished (keyed by the route, so a new path restarts the walk).
  const routeKey = route ? route.join(',') : '';
  const [walk, setWalk] = useState<{ key: string; step: number }>({ key: '', step: 0 });
  const step = !route ? -1 : walk.key === routeKey ? walk.step : 0;
  useEffect(() => {
    if (!route) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const id = window.setInterval(() => {
      setWalk((w) => {
        const cur = w.key === routeKey ? w.step : 0;
        return { key: routeKey, step: reduce ? route.length + 1 : Math.min(cur + 1, route.length + 1) };
      });
    }, reduce ? 0 : 420);
    return () => window.clearInterval(id);
  }, [route, routeKey]);
  const cellCentre = (c: number) => [BANK + (c % n) * CELL + CELL / 2, TOP + Math.floor(c / n) * CELL + CELL / 2];
  const miloStart: [number, number] = [BANK / 2, TOP + start * CELL + CELL / 2 + 40];
  const picoAt: [number, number] = [W_ - BANK / 2 + 6, TOP + end * CELL + CELL / 2 + 40];
  let miloAt = miloStart;
  if (route && step >= 0) {
    if (step >= route.length) miloAt = [picoAt[0] - 64, picoAt[1]];
    else { const [cx, cy] = cellCentre(route[step]); miloAt = [cx, cy + 40]; }
  }
  const arrived = route !== null && step >= route.length;

  const tapHand = (t: number) => {
    if (me === null || done) return;
    if (selTile === t) play({ kind: 'turn', tile: t });
    else setSel(t);
  };
  const tapCell = (c: number) => {
    if (me === null || done) return;
    const here = tileAt.get(c);
    if (here !== undefined) {
      if (selTile === here) play({ kind: 'turn', tile: here });
      else setSel(here);
      return;
    }
    if (selTile !== null && s.at[selTile] < 0 && tiles[selTile].owner === me) {
      play({ kind: 'place', tile: selTile, cell: c });
      setSel(null);
    }
  };

  const mine = tiles.map((t, i) => i).filter((i) => tiles[i].owner === me && s.at[i] < 0);
  const theirs = tiles.map((t, i) => i).filter((i) => tiles[i].owner === other && s.at[i] < 0);
  const selPlaced = selTile !== null && s.at[selTile] >= 0;
  const selInHand = selTile !== null && s.at[selTile] < 0 && tiles[selTile].owner === me;

  let status: string;
  if (arrived) status = 'Milo reached Pico! Their stone glows again.';
  else if (done) status = 'The path joins up! Milo is on his way…';
  else if (selInHand) status = 'Tap a spot on the river to put your tile there.';
  else status = 'Help Milo cross the river to Pico.';

  const [nextLevel, setNextLevel] = useState<BBLevel>(s.level);
  const [changing, setChanging] = useState(false);

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{status}</p>

      <div className="relative mx-auto w-full max-w-2xl" style={{ aspectRatio: `${W_} / ${H_}` }}>
        <svg viewBox={`0 0 ${W_} ${H_}`} className="absolute inset-0 h-full w-full rounded-2xl" aria-hidden="true">
          <rect width={W_} height={H_} fill="#E7D9B8" />
          <rect x={BANK} y={0} width={n * CELL} height={H_} fill={WATER} />
          {Array.from({ length: n * 3 }, (_, k) => (
            <path key={k} d={`M${BANK + 14 + ((k * 37) % (n * CELL - 40))} ${TOP + 20 + ((k * 61) % (n * CELL - 20))}q8 -6 16 0t16 0`} fill="none" stroke={WATER_DARK} strokeWidth={3} strokeLinecap="round" opacity={0.6} />
          ))}
          <path d={`M${BANK} 0V${H_}`} stroke="#B9A57E" strokeWidth={6} />
          <path d={`M${BANK + n * CELL} 0V${H_}`} stroke="#B9A57E" strokeWidth={6} />
          <rect x={0} y={TOP + start * CELL + 34} width={BANK} height={32} fill={PATH} />
          <rect x={BANK + n * CELL} y={TOP + end * CELL + 34} width={BANK} height={32} fill={PATH} />
          {rocks.map((c) => {
            const [cx, cy] = cellCentre(c);
            return (
              <g key={`r${c}`}>
                <ellipse cx={cx} cy={cy + 8} rx={36} ry={26} fill="#7D8790" />
                <ellipse cx={cx - 8} cy={cy} rx={26} ry={18} fill="#97A1AA" />
              </g>
            );
          })}
          {Array.from({ length: n * n }, (_, c) => !rocks.includes(c) && !tileAt.has(c) && (
            <rect key={`e${c}`} x={BANK + (c % n) * CELL + 8} y={TOP + Math.floor(c / n) * CELL + 8} width={CELL - 16} height={CELL - 16} rx={12}
                  fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={3} strokeDasharray="10 8" />
          ))}
          {Array.from(tileAt.entries()).map(([c, t]) => (
            <TileArt key={`t${t}`} kind={tiles[t].kind} rot={s.rot[t]} x={BANK + (c % n) * CELL} y={TOP + Math.floor(c / n) * CELL}
                     ring={selTile === t && me !== null ? `rgb(${PLAYER_RGB[me]})` : undefined} />
          ))}
          <Pico x={picoAt[0]} y={picoAt[1]} glow={arrived} s={1.05} />
          <g className="motion-safe:transition-transform motion-safe:duration-[380ms] motion-safe:ease-in-out"
             style={{ transform: `translate(${miloAt[0] - miloStart[0]}px, ${miloAt[1] - miloStart[1]}px)` }}>
            <Milo x={miloStart[0]} y={miloStart[1]} glow={arrived} s={0.85} />
          </g>
          {arrived && <circle cx={picoAt[0] - 30} cy={picoAt[1] - 40} r={46} fill={MP.glow} opacity={0.25} />}
        </svg>
        {/* Tap targets over each river spot. */}
        <div className="absolute grid" style={{
          left: `${(BANK / W_) * 100}%`, top: `${(TOP / H_) * 100}%`, width: `${((n * CELL) / W_) * 100}%`, height: `${((n * CELL) / H_) * 100}%`,
          gridTemplateColumns: `repeat(${n}, 1fr)`, gridTemplateRows: `repeat(${n}, 1fr)`,
        }}>
          {Array.from({ length: n * n }, (_, c) => {
            const t = tileAt.get(c);
            const rock = rocks.includes(c);
            const label = rock
              ? `Rock, row ${Math.floor(c / n) + 1}, column ${(c % n) + 1}`
              : t !== undefined
                ? `${KIND_NAMES[tiles[t].kind]} going ${SIDE_WORDS(sidesOf(tiles[t].kind, s.rot[t]))}, row ${Math.floor(c / n) + 1}, column ${(c % n) + 1}. Tap to pick, tap again to turn.`
                : `Empty spot, row ${Math.floor(c / n) + 1}, column ${(c % n) + 1}`;
            return (
              <button key={c} type="button" aria-label={label} disabled={rock || done || me === null || (t === undefined && !selInHand)}
                      onClick={() => tapCell(c)}
                      className="h-full w-full rounded-lg disabled:cursor-default focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white" />
            );
          })}
        </div>
      </div>

      {!done && me !== null && (
        <>
          <section aria-label="Your tiles" className={`rounded-2xl border ${BORDER} ${SURFACE} p-3`}>
            <p className={`mb-2 text-center text-base font-bold ${INK}`}>Your tiles{mine.length === 0 ? ': all on the river' : ''}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {mine.map((t) => (
                <TileButton key={t} kind={tiles[t].kind} rot={s.rot[t]} pressed={selTile === t}
                            ring={selTile === t ? `rgb(${PLAYER_RGB[me]})` : undefined}
                            label={`${KIND_NAMES[tiles[t].kind]} going ${SIDE_WORDS(sidesOf(tiles[t].kind, s.rot[t]))}${selTile === t ? ', picked. Tap again to turn' : ''}`}
                            onClick={() => tapHand(t)} />
              ))}
            </div>
          </section>
          {selTile !== null && (
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => play({ kind: 'turn', tile: selTile })} className={`inline-flex min-h-12 items-center gap-2 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
                <RotateCw className="h-5 w-5" aria-hidden="true" /> Turn
              </button>
              {selPlaced && (
                <button type="button" onClick={() => { play({ kind: 'lift', tile: selTile }); setSel(null); }} className={`inline-flex min-h-12 items-center gap-2 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
                  <Undo2 className="h-5 w-5" aria-hidden="true" /> Take it back
                </button>
              )}
            </div>
          )}
          {other !== null && (
            <section aria-label={`${names[other]}'s tiles`} className="text-center">
              <p className={`mb-1 text-base ${MUTED}`}>{names[other]}&apos;s tiles{theirs.length ? ' (ask for them!)' : ': all on the river'}</p>
              <div className="flex flex-wrap justify-center gap-1 opacity-80">
                {theirs.map((t) => (
                  <svg key={t} viewBox="0 0 100 100" className="h-12 w-12" role="img" aria-label={`${KIND_NAMES[tiles[t].kind]} going ${SIDE_WORDS(sidesOf(tiles[t].kind, s.rot[t]))}`}>
                    <TileArt kind={tiles[t].kind} rot={s.rot[t]} />
                  </svg>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {me !== null && (done || changing ? (
        <section aria-label="New river" className={`space-y-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <ChipGroup label="River" value={nextLevel} onChange={setNextLevel}
                     options={BB_LEVELS.map((l) => ({ id: l, label: BB_SPEC[l].label, hint: BB_SPEC[l].hint }))} />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={PRIMARY} onClick={() => { setChanging(false); setSel(null); play({ kind: 'new', level: nextLevel, seed: randomSeed() }); }}>
              New river for both of you
            </button>
            {!done && (
              <button type="button" onClick={() => setChanging(false)} className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
                Keep this one
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="text-center">
          <button type="button" onClick={() => { setNextLevel(s.level); setChanging(true); }} className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
            Change river
          </button>
        </div>
      ))}
    </div>
  );
}
