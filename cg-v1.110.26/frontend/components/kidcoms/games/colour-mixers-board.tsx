'use client';

/**
 * Colour Mixers board. Pick a patch on the painting, then paint it the
 * colour it needs, together: in Match the right pot paints it; in Mix and
 * Shade you both drop paint into the shared pot until it matches.
 */

import { useMemo, useState } from 'react';
import { PaintBucket, Trash2 } from 'lucide-react';
import type { Player } from '@/lib/games';
import {
  CLOSE_ENOUGH, CM_LEVELS, CM_LEVEL_LABELS, MATCH_PAINTS, MAX_DROPS, MIX_PAINTS, PAINTINGS, buildRound, closeness, potColour,
  type CMLevel, type CMState, type Paint, type Shape,
} from '@/lib/games/colour-mixers';
import { BORDER, ChipGroup, INK, MUTED, PLAYER_RGB, PRIMARY, RING, SURFACE, randomSeed } from './puzzle-ui';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];
const rgb = (c: [number, number, number]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

/** The shape that goes with each paint, so colours never rely on colour alone. */
export function ShapeIcon({ shape, size = 22, fill = '#1F2328', x = 0, y = 0 }: { shape: Shape; size?: number; fill?: string; x?: number; y?: number }) {
  const s = size / 2;
  const d: Record<Shape, string> = {
    circle: `M${-s} 0A${s} ${s} 0 1 0 ${s} 0A${s} ${s} 0 1 0 ${-s} 0Z`,
    triangle: `M0 ${-s}L${s} ${s * 0.8}L${-s} ${s * 0.8}Z`,
    star: Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? s * 0.45 : s;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
    }).join('') + 'Z',
    leaf: `M${-s} ${s}C${-s} ${-s * 0.6} ${s * 0.2} ${-s} ${s} ${-s}C${s} ${s * 0.2} ${s * 0.6} ${s} ${-s} ${s}Z`,
    square: `M${-s * 0.85} ${-s * 0.85}H${s * 0.85}V${s * 0.85}H${-s * 0.85}Z`,
    heart: `M0 ${s * 0.9}C${-s * 1.4} 0 ${-s * 0.6} ${-s * 1.1} 0 ${-s * 0.35}C${s * 0.6} ${-s * 1.1} ${s * 1.4} 0 0 ${s * 0.9}Z`,
    diamond: `M0 ${-s}L${s * 0.8} 0L0 ${s}L${-s * 0.8} 0Z`,
  };
  return <path transform={`translate(${x} ${y})`} d={d[shape]} fill={fill} stroke="#fff" strokeWidth={size / 14} />;
}

/** A paint pot button. */
function Pot({ paint, onClick, disabled, wiggle, label }: { paint: Paint; onClick?: () => void; disabled?: boolean; wiggle?: boolean; label: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label}
            className={`flex min-h-12 flex-col items-center rounded-2xl border-2 p-2 ${BORDER} ${SURFACE} ${INK} disabled:cursor-default ${wiggle ? 'motion-safe:animate-bounce ring-4 ring-[var(--portal-primary)]' : ''} ${RING}`}>
      <svg viewBox="-40 -40 80 80" className="h-14 w-14" aria-hidden="true">
        <path d="M-26 -14H26L22 30Q0 38 -22 30Z" fill={rgb(paint.rgb)} stroke="#1F2328" strokeWidth={3} />
        <ellipse cx={0} cy={-14} rx={28} ry={8} fill={rgb(paint.rgb)} stroke="#1F2328" strokeWidth={3} />
        <ShapeIcon shape={paint.shape} size={22} y={10} fill="#1F2328" />
      </svg>
      <span className="text-sm font-bold">{paint.name}</span>
    </button>
  );
}

/** Middle of a path's bounding box (reads M, L, H, V, C, Q, A and Z), for the hint mark in each patch. */
export function centreOf(d: string): [number, number] {
  const tokens = d.match(/[MLHVCQAZ]|-?\d+(\.\d+)?/gi) ?? [];
  const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7, Z: 0 };
  let x = 0, y = 0, cmd = 'M';
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (px: number, py: number) => { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); };
  for (let i = 0; i < tokens.length;) {
    if (/^[a-z]$/i.test(tokens[i])) { cmd = tokens[i].toUpperCase(); i += 1; if (cmd === 'Z') continue; }
    const n = ARGS[cmd] ?? 2;
    const v = tokens.slice(i, i + n).map(Number);
    i += n;
    if (v.length < n) break;
    if (cmd === 'H') x = v[0];
    else if (cmd === 'V') y = v[0];
    else if (cmd === 'C') { add(v[0], v[1]); add(v[2], v[3]); x = v[4]; y = v[5]; }
    else if (cmd === 'Q') { add(v[0], v[1]); x = v[2]; y = v[3]; }
    else if (cmd === 'A') { x = v[5]; y = v[6]; add(x, y - v[1]); add(x, y + v[1]); }
    else { x = v[0]; y = v[1]; }
    add(x, y);
  }
  return Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : [400, 300];
}

export function ColourMixersBoard({ s, me, play, names }: { s: CMState; me: Player | null; play: Play; names: Names }) {
  const painting = PAINTINGS[s.painting] ?? PAINTINGS[0];
  const round = useMemo(() => buildRound(s.level, s.painting, s.seed), [s.level, s.painting, s.seed]);
  const match = s.level === 'match';
  const palette = match ? MATCH_PAINTS : MIX_PAINTS;
  const paintOf = (id: string) => palette.find((p) => p.id === id)!;
  const other = me === null ? null : ((1 - me) as Player);
  const done = s.outcome !== null;
  const target = s.sel !== null ? round.targets[s.sel] : null;
  const mixRgb = potColour(s.pot);
  const drops = s.pot.reduce((a, b) => a + b, 0);
  const close = target && !match && drops > 0 ? closeness(mixRgb, target.rgb) : 0;
  const enough = !match && target ? close >= CLOSE_ENOUGH[s.level as 'mix' | 'shade'] : false;
  const [note, setNote] = useState<string | null>(null);
  const centres = useMemo(() => painting.patches.map(centreOf), [painting]);

  // In Match, the pot of whoever holds the needed colour wiggles on their screen.
  const neededPaint = match && target ? target.paint : null;
  const iHaveIt = neededPaint && me !== null ? round.hands[me].includes(neededPaint) : false;
  const filledCount = s.filled.filter((v) => v !== null).length;

  let status: string;
  if (done) status = 'Your painting is finished. Beautiful teamwork!';
  else if (s.sel === null) status = `Pick a patch to paint (${filledCount} of ${s.filled.length} done).`;
  else if (match) status = iHaveIt ? 'You have that colour! Tap your wiggling pot.' : `${other !== null ? names[other] : 'Your partner'} has that colour. Ask them!`;
  else status = enough ? 'That matches! Tap "Paint it".' : 'Mix the colour in the pot together.';

  const dropPaint = (id: string) => {
    setNote(null);
    if (match && target && target.paint !== id) { setNote(`Not ${paintOf(id).name.toLowerCase()}. Look at the shape in the patch!`); return; }
    if (!match && drops >= MAX_DROPS) { setNote('The pot is full. Empty it and try again.'); return; }
    play({ kind: 'drop', paint: id });
  };

  const [nextLevel, setNextLevel] = useState<CMLevel>(s.level);
  const [nextPainting, setNextPainting] = useState(s.painting);
  const [changing, setChanging] = useState(false);

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{status}</p>
      {note && <p aria-live="polite" className={`text-center text-base ${MUTED}`}>{note}</p>}

      <div className="relative mx-auto w-full max-w-xl" style={{ aspectRatio: '4 / 3' }}>
        <svg viewBox="0 0 800 600" className={`absolute inset-0 h-full w-full rounded-2xl border-2 ${BORDER} bg-white`} aria-hidden="true">
          {painting.patches.map((d, i) => {
            const by = s.filled[i];
            const t = round.targets[i];
            const selected = s.sel === i;
            return (
              <g key={i}>
                <path d={d} fill={by !== null ? rgb(t.rgb) : selected ? '#FFF8E6' : '#FFFFFF'}
                      stroke={selected ? `rgb(${me !== null ? PLAYER_RGB[me] : PLAYER_RGB[0]})` : '#1F2328'} strokeWidth={selected ? 10 : 5} strokeLinejoin="round" />
                {by === null && (match
                  ? <ShapeIcon shape={paintOf(t.paint!).shape} size={34} x={centres[i][0]} y={centres[i][1]} fill="#C9CED3" />
                  : <circle cx={centres[i][0]} cy={centres[i][1]} r={18} fill={rgb(t.rgb)} stroke="#1F2328" strokeWidth={3} />)}
              </g>
            );
          })}
          {painting.lines.map((d, i) => <path key={`l${i}`} d={d} fill="none" stroke="#1F2328" strokeWidth={4} strokeLinecap="round" />)}
        </svg>
        <div className="absolute inset-0">
          {painting.patches.map((d, i) => (
            <button key={i} type="button" disabled={me === null || done || s.filled[i] !== null}
                    onClick={() => { setNote(null); play({ kind: 'select', patch: i }); }}
                    aria-pressed={s.sel === i}
                    aria-label={`Patch ${i + 1}${s.filled[i] !== null ? ', painted' : match ? `, needs ${paintOf(round.targets[i].paint!).name}` : ', needs a mixed colour'}`}
                    className={`absolute h-[18%] w-[14%] -translate-x-1/2 -translate-y-1/2 rounded-full disabled:cursor-default ${RING}`}
                    style={{ left: `${(centres[i][0] / 800) * 100}%`, top: `${(centres[i][1] / 600) * 100}%` }} />
          ))}
        </div>
      </div>

      {!done && me !== null && (
        <>
          {!match && (
            <div className={`mx-auto flex max-w-xl flex-wrap items-center justify-center gap-4 rounded-2xl border ${BORDER} ${SURFACE} p-3`}>
              <div className="text-center">
                <svg viewBox="-50 -50 100 100" className="h-24 w-24" role="img" aria-label={`Mixing pot, ${drops} drops`}>
                  <path d="M-38 -10H38L32 36Q0 48 -32 36Z" fill={drops ? rgb(mixRgb) : '#F1F3F5'} stroke="#1F2328" strokeWidth={3} />
                  <ellipse cx={0} cy={-10} rx={40} ry={10} fill={drops ? rgb(mixRgb) : '#F1F3F5'} stroke="#1F2328" strokeWidth={3} />
                </svg>
                <p className={`text-sm font-bold ${INK}`}>Our pot</p>
              </div>
              {target && (
                <div className="text-center">
                  <svg viewBox="-50 -50 100 100" className="h-24 w-24" role="img" aria-label="The colour we need">
                    <rect x={-36} y={-36} width={72} height={72} rx={14} fill={rgb(target.rgb)} stroke="#1F2328" strokeWidth={3} />
                  </svg>
                  <p className={`text-sm font-bold ${INK}`}>We need</p>
                </div>
              )}
              <div className="flex min-w-40 flex-col gap-2">
                {target && (
                  <div>
                    <div className="h-4 w-full overflow-hidden rounded-full bg-[var(--portal-surface-hover,var(--muted))]" role="meter" aria-label="How close"
                         aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(close * 100)}>
                      <div className="h-full rounded-full bg-[var(--portal-primary)]" style={{ width: `${Math.round(close * 100)}%` }} />
                    </div>
                    <p className={`mt-1 text-sm ${MUTED}`}>{drops === 0 ? 'Add some paint' : enough ? 'Close enough!' : 'Keep mixing'}</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <button type="button" disabled={!enough} onClick={() => { setNote(null); play({ kind: 'paint' }); }}
                          className={`inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[var(--portal-primary)] px-4 font-bold text-white disabled:opacity-40 ${RING}`}>
                    <PaintBucket className="h-5 w-5" aria-hidden="true" /> Paint it
                  </button>
                  <button type="button" disabled={drops === 0} onClick={() => play({ kind: 'empty' })}
                          className={`inline-flex min-h-12 items-center gap-2 rounded-2xl border-2 px-4 font-bold ${BORDER} ${INK} disabled:opacity-40 ${RING}`}>
                    <Trash2 className="h-5 w-5" aria-hidden="true" /> Empty
                  </button>
                </div>
              </div>
            </div>
          )}

          <section aria-label="Your paints" className="text-center">
            <p className={`mb-2 text-base font-bold ${INK}`}>Your paints</p>
            <div className="flex flex-wrap justify-center gap-2">
              {round.hands[me].map((id) => (
                <Pot key={id} paint={paintOf(id)} disabled={s.sel === null} wiggle={match && neededPaint === id}
                     label={`${paintOf(id).name} paint${match && neededPaint === id ? ', this one is needed' : ''}`}
                     onClick={() => dropPaint(id)} />
              ))}
            </div>
          </section>
          {other !== null && (
            <p className={`text-center text-base ${MUTED}`}>
              {names[other]} has {round.hands[other].map((id) => paintOf(id).name.toLowerCase()).join(' and ')}.
            </p>
          )}
        </>
      )}

      {me !== null && (done || changing ? (
        <section aria-label="New painting" className={`space-y-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <ChipGroup label="Level" value={nextLevel} onChange={setNextLevel}
                     options={CM_LEVELS.map((l) => ({ id: l, label: CM_LEVEL_LABELS[l].label, hint: CM_LEVEL_LABELS[l].hint }))} />
          <ChipGroup label="Painting" value={String(nextPainting)} onChange={(v) => setNextPainting(Number(v))}
                     options={PAINTINGS.map((p, i) => ({ id: String(i), label: p.title }))} />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={PRIMARY} onClick={() => { setChanging(false); setNote(null); play({ kind: 'new', level: nextLevel, painting: nextPainting, seed: randomSeed() }); }}>
              New painting for both of you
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
          <button type="button" onClick={() => { setNextLevel(s.level); setNextPainting(s.painting); setChanging(true); }} className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
            Change painting
          </button>
        </div>
      ))}
    </div>
  );
}
