'use client';

/**
 * Jigsaw Together board. The picture is a colouring page coloured in
 * (colouring-raster.ts); pieces are SVG clips of it with classic tabs.
 *
 * Tap a loose piece to pick it up (it glows in your colour on both
 * screens), then tap its place on the board. Or drag it there. A piece in
 * the wrong place just goes back to the tray.
 */

import { useEffect, useMemo, useState } from 'react';
import type { Player } from '@/lib/games';
import {
  JIGSAW_LEVELS, JIGSAW_PICTURES, JIGSAW_SPEC, pieceEdges, tabsFor, trayOrder,
  type JigsawLevel, type JigsawState,
} from '@/lib/games/jigsaw';
import { COLOURING_PAGES, PAGE_H, PAGE_W, pageById } from '../colouring-pages';
import { colouredPicture } from '../colouring-raster';
import { BORDER, ChipGroup, INK, MUTED, PLAYER_RGB, PRIMARY, RING, SURFACE, randomSeed } from './puzzle-ui';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];

/** SVG path of piece i, in picture units, with tabs. */
export function piecePath(level: JigsawLevel, seed: number, i: number): string {
  const { cols, rows } = JIGSAW_SPEC[level];
  const w = PAGE_W / cols, h = PAGE_H / rows;
  const x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h;
  const [top, right, bottom, left] = pieceEdges(level, tabsFor(level, seed), i);
  const tab = 0.22 * Math.min(w, h);
  const r = (v: number) => Math.round(v * 10) / 10;
  // One edge from P to Q with outward normal N; t: 0 flat, +1 tab out, -1 tab in.
  const edge = (px: number, py: number, qx: number, qy: number, nx: number, ny: number, t: number) => {
    if (t === 0) return `L${r(qx)} ${r(qy)}`;
    const ux = qx - px, uy = qy - py, s = t * tab;
    const at = (a: number, b: number) => `${r(px + ux * a + nx * b * s)} ${r(py + uy * a + ny * b * s)}`;
    return `L${at(0.34, 0)}C${at(0.4, 0)} ${at(0.28, 1)} ${at(0.5, 1)}C${at(0.72, 1)} ${at(0.6, 0)} ${at(0.66, 0)}L${r(qx)} ${r(qy)}`;
  };
  return `M${r(x0)} ${r(y0)}` +
    edge(x0, y0, x0 + w, y0, 0, -1, top) +
    edge(x0 + w, y0, x0 + w, y0 + h, 1, 0, right) +
    edge(x0 + w, y0 + h, x0, y0 + h, 0, 1, bottom) +
    edge(x0, y0 + h, x0, y0, -1, 0, left) + 'Z';
}

function PieceSvg({ level, seed, i, picture, className }: { level: JigsawLevel; seed: number; i: number; picture: string | null; className?: string }) {
  const { cols, rows } = JIGSAW_SPEC[level];
  const w = PAGE_W / cols, h = PAGE_H / rows;
  const m = 0.25 * Math.min(w, h);
  const x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h;
  const d = useMemo(() => piecePath(level, seed, i), [level, seed, i]);
  const clip = `jig-${level}-${seed}-${i}`;
  return (
    <svg viewBox={`${x0 - m} ${y0 - m} ${w + 2 * m} ${h + 2 * m}`} className={className} aria-hidden="true">
      <defs><clipPath id={clip}><path d={d} /></clipPath></defs>
      {picture && <image href={picture} x={0} y={0} width={PAGE_W} height={PAGE_H} clipPath={`url(#${clip})`} />}
      <path d={d} fill={picture ? 'none' : '#ddd'} stroke="#1F2328" strokeWidth={Math.max(2, w / 60)} strokeLinejoin="round" />
    </svg>
  );
}

export function JigsawBoard({ s, me, play, names }: { s: JigsawState; me: Player | null; play: Play; names: Names }) {
  const page = pageById(s.picture) ?? COLOURING_PAGES[0];
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    // Built once per page in the browser (needs a canvas).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived from a canvas, client only
    setPicture(colouredPicture(page));
  }, [page]);

  const { cols, rows } = JIGSAW_SPEC[s.level];
  const n = cols * rows;
  const order = useMemo(() => trayOrder(s.level, s.seed), [s.level, s.seed]);
  const paths = useMemo(() => Array.from({ length: n }, (_, i) => piecePath(s.level, s.seed, i)), [s.level, s.seed, n]);
  const other = me === null ? null : ((1 - me) as Player);
  const mine = me === null ? null : s.held[me];
  const theirs = other === null ? null : s.held[other];
  const done = s.outcome !== null;
  const placedCount = s.placed.filter((p) => p !== null).length;

  const [note, setNote] = useState<string | null>(null);
  /** A piece being dragged: where it started, where the finger is, and whether it has moved yet. */
  const [drag, setDrag] = useState<{ piece: number; sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);

  const tryPlace = (piece: number, slot: number) => {
    if (piece === slot) {
      setNote(null);
      play({ kind: 'place', piece, slot });
    } else {
      setNote("That piece goes somewhere else. Try another spot!");
    }
  };

  const slotAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-slot]');
    const v = el?.getAttribute('data-slot');
    return v === null || v === undefined ? null : Number(v);
  };

  const onPieceDown = (e: React.PointerEvent, piece: number) => {
    if (me === null || done || theirs === piece) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Not capturable (synthetic event); tapping still works.
    }
    if (mine !== piece) play({ kind: 'hold', piece });
    setDrag({ piece, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false });
  };
  const onPieceMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
  };
  const onPieceUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const { moved, piece } = drag;
    setDrag(null);
    if (!moved) return; // a tap: the piece stays picked up
    const slot = slotAt(e.clientX, e.clientY);
    if (slot !== null) tryPlace(piece, slot);
  };

  const [nextLevel, setNextLevel] = useState<JigsawLevel>(s.level);
  const [nextPicture, setNextPicture] = useState<string>(s.picture);
  const [changing, setChanging] = useState(false);
  const ghostOpacity = s.level === 'p6' || s.level === 'p12' ? 0.3 : 0.15;
  const { w: pw } = { w: PAGE_W / cols };

  let status: string;
  if (done) status = 'You finished the picture together!';
  else if (mine !== null) status = 'Now tap where your piece goes.';
  else status = `${placedCount} of ${n} pieces in place. Pick up a piece.`;

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{status}</p>
      {note && !done && <p aria-live="polite" className={`text-center text-base ${MUTED}`}>{note}</p>}

      {/* The board */}
      <div className={`relative mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border-2 ${BORDER} bg-white`} style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
        <svg viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            {paths.map((d, i) => <clipPath key={i} id={`jb-${s.seed}-${i}`}><path d={d} /></clipPath>)}
          </defs>
          {picture && <image href={picture} x={0} y={0} width={PAGE_W} height={PAGE_H} opacity={done ? 1 : ghostOpacity} />}
          {!done && paths.map((d, i) => s.placed[i] === null && (
            <path key={`o${i}`} d={d} fill="none" stroke="#1F2328" strokeOpacity={0.25} strokeWidth={Math.max(1.5, pw / 90)} />
          ))}
          {!done && picture && paths.map((d, i) => s.placed[i] !== null && (
            <g key={`p${i}`}>
              <image href={picture} x={0} y={0} width={PAGE_W} height={PAGE_H} clipPath={`url(#jb-${s.seed}-${i})`} />
              <path d={d} fill="none" stroke="#1F2328" strokeOpacity={0.35} strokeWidth={Math.max(1.5, pw / 90)} />
            </g>
          ))}
        </svg>
        {/* Places to put pieces: plain buttons over each cell. */}
        {!done && (
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
            {Array.from({ length: n }, (_, slot) => (
              s.placed[slot] !== null ? <div key={slot} aria-hidden="true" /> : (
                <button key={slot} type="button" data-slot={slot}
                        disabled={me === null || mine === null}
                        onClick={() => { if (mine !== null) tryPlace(mine, slot); }}
                        aria-label={`Place, row ${Math.floor(slot / cols) + 1}, column ${(slot % cols) + 1}`}
                        className={`h-full w-full disabled:cursor-default ${mine !== null ? 'hover:bg-[rgba(0,0,0,0.06)]' : ''} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[var(--portal-primary)]`} />
              )
            ))}
          </div>
        )}
      </div>

      {/* The tray of loose pieces */}
      {!done && (
        <ul aria-label="Loose pieces" className={`flex flex-wrap justify-center gap-2 rounded-2xl border ${BORDER} ${SURFACE} p-2`}>
          {order.filter((i) => s.placed[i] === null).map((i, k) => {
            const isMine = mine === i;
            const isTheirs = theirs === i;
            const ring = isMine && me !== null ? `rgba(${PLAYER_RGB[me]}, 1)` : isTheirs && other !== null ? `rgba(${PLAYER_RGB[other]}, 1)` : undefined;
            return (
              <li key={i}>
                <button type="button" disabled={me === null || isTheirs} data-piece={i}
                        aria-pressed={isMine}
                        aria-label={`Piece ${k + 1}${isTheirs && other !== null ? `, ${names[other]} has it` : ''}${isMine ? ', picked up' : ''}`}
                        onPointerDown={(e) => onPieceDown(e, i)}
                        onPointerMove={onPieceMove}
                        onPointerUp={onPieceUp}
                        onPointerCancel={() => setDrag(null)}
                        onClick={(e) => { if (e.detail === 0 && me !== null) play({ kind: 'hold', piece: isMine ? null : i }); }}
                        className={`block touch-none rounded-xl p-1 ${isTheirs ? 'opacity-60' : ''} ${drag?.piece === i && drag.moved ? 'opacity-30' : ''} ${RING}`}
                        style={{ boxShadow: ring ? `0 0 0 4px ${ring}` : undefined }}>
                  <PieceSvg level={s.level} seed={s.seed} i={i} picture={picture} className={s.level === 'p48' ? 'h-14 w-14' : 'h-20 w-20 sm:h-24 sm:w-24'} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {mine !== null && !done && (
        <div className="text-center">
          <button type="button" onClick={() => play({ kind: 'hold', piece: null })} className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
            Put it back
          </button>
        </div>
      )}

      {/* A piece following the finger while dragging */}
      {drag?.moved && (
        <div className="pointer-events-none fixed z-[200]" style={{ left: drag.x - 48, top: drag.y - 48 }} aria-hidden="true">
          <PieceSvg level={s.level} seed={s.seed} i={drag.piece} picture={picture} className="h-24 w-24 drop-shadow-lg" />
        </div>
      )}

      {me !== null && (done || changing ? (
        <section aria-label="New jigsaw" className={`space-y-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <ChipGroup label="Pieces" value={nextLevel} onChange={setNextLevel}
                     options={JIGSAW_LEVELS.map((l) => ({ id: l, label: JIGSAW_SPEC[l].label, hint: JIGSAW_SPEC[l].hint }))} />
          <ul aria-label="Pictures" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {JIGSAW_PICTURES.map((id) => {
              const pg = pageById(id);
              if (!pg) return null;
              return (
                <li key={id}>
                  <button type="button" aria-pressed={nextPicture === id} onClick={() => setNextPicture(id)}
                          className={`w-full rounded-xl border-2 p-1 text-xs font-semibold ${nextPicture === id ? 'border-[var(--portal-primary)]' : BORDER} ${INK} ${RING}`}>
                    <svg viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} className="block w-full rounded bg-white" aria-hidden="true">
                      {pg.paths.map((d, k) => <path key={k} d={d} fill="none" stroke="#1F2328" strokeWidth={8} strokeLinejoin="round" />)}
                    </svg>
                    {pg.title}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={PRIMARY}
                    onClick={() => { setChanging(false); setNote(null); play({ kind: 'new', level: nextLevel, picture: nextPicture, seed: randomSeed() }); }}>
              New jigsaw for both of you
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
          <button type="button" onClick={() => { setNextLevel(s.level); setNextPicture(s.picture); setChanging(true); }}
                  className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
            Change jigsaw
          </button>
        </div>
      ))}
    </div>
  );
}
