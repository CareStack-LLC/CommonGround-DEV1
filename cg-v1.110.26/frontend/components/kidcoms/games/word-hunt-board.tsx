'use client';

/**
 * Word Hunt board. The grid is rebuilt on each device from (level, theme,
 * seed); only finds are synced. Drag from the first letter to the last, or
 * tap both ends (works with a keyboard too).
 */

import { useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { Player } from '@/lib/games';
import {
  WH_LEVELS, WH_LEVEL_SPEC, WH_THEMES, WH_THEME_LABELS, buildPuzzle, lineCells,
  type WHLevel, type WHState, type WHTheme,
} from '@/lib/games/word-hunt';
import { BORDER, ChipGroup, INK, MUTED, PLAYER_RGB, PRIMARY, RING, SURFACE, randomSeed } from './puzzle-ui';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];

export function WordHuntBoard({ s, me, play, names }: { s: WHState; me: Player | null; play: Play; names: Names }) {
  const puzzle = useMemo(() => buildPuzzle(s.level, s.theme, s.seed), [s.level, s.theme, s.seed]);
  const { size, letters, words } = puzzle;
  const can = me !== null && s.outcome === null;

  // Who found the word covering each cell (the later find wins on crossings).
  const owner = useMemo(() => {
    const out: (Player | null)[] = Array(size * size).fill(null);
    s.found.forEach((w, k) => words[w]?.cells.forEach((c) => { out[c] = s.finders[k]; }));
    return out;
  }, [s.found, s.finders, words, size]);

  const [start, setStartState] = useState<number | null>(null);
  const [end, setEndState] = useState<number | null>(null);
  // Mirrors of start/end for pointer handlers, which can run before a re-render.
  const startRef = useRef<number | null>(null);
  const endRef = useRef<number | null>(null);
  const setStart = (v: number | null) => { startRef.current = v; setStartState(v); };
  const setEnd = (v: number | null) => { endRef.current = v; setEndState(v); };
  const [miss, setMiss] = useState(false);
  const dragging = useRef(false);
  const moved = useRef(false);

  const selection = useMemo(() => {
    if (start === null) return new Set<number>();
    return new Set(lineCells(size, start, end ?? start) ?? [start]);
  }, [start, end, size]);

  const submit = (a: number, b: number) => {
    setStart(null);
    setEnd(null);
    const i = words.findIndex((w) => (w.start === a && w.end === b) || (w.start === b && w.end === a));
    if (i >= 0 && !s.found.includes(i)) {
      setMiss(false);
      play({ kind: 'find', a, b });
    } else {
      setMiss(true);
    }
  };

  const cellAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-cell]');
    const v = el?.getAttribute('data-cell');
    return v === null || v === undefined ? null : Number(v);
  };

  const onDown = (e: React.PointerEvent, c: number) => {
    if (!can) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging.current = true;
    moved.current = false;
    if (startRef.current === null) { setStart(c); setEnd(c); }
    try {
      // Touch captures the pointer on the first letter; release it so the
      // letter under the finger gets the pointerup.
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Nothing to release.
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const s0 = startRef.current;
    if (!dragging.current || s0 === null) return;
    const c = cellAt(e.clientX, e.clientY);
    if (c !== null && c !== endRef.current) { setEnd(c); if (c !== s0) moved.current = true; }
  };
  const onUp = (c: number) => {
    if (!dragging.current) return;
    dragging.current = false;
    const s0 = startRef.current, e0 = endRef.current;
    if (s0 === null) return;
    if (moved.current && e0 !== null && e0 !== s0) submit(s0, e0);
    else if (c !== s0) submit(s0, c); // second tap
    // else: first tap; keep the start and wait for the second
  };
  // Keyboard / screen reader: press one end, then the other.
  const onKey = (c: number) => {
    if (!can) return;
    const s0 = startRef.current;
    if (s0 === null) { setStart(c); setEnd(c); } else if (c === s0) { setStart(null); setEnd(null); } else submit(s0, c);
  };

  const [nextLevel, setNextLevel] = useState<WHLevel>(s.level);
  const [nextTheme, setNextTheme] = useState<WHTheme>(s.theme);
  const [changing, setChanging] = useState(false);
  const done = s.outcome !== null;
  const cellText = size <= 6 ? 'text-3xl' : size <= 9 ? 'text-2xl' : 'text-lg sm:text-xl';

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>
        {done ? 'You found them all. Great teamwork!' : `${s.found.length} of ${words.length} words found`}
      </p>
      {miss && !done && <p className={`text-center text-base ${MUTED}`} aria-live="polite">Not one of the words. Try again!</p>}
      {start !== null && !done && <p className={`text-center text-base ${MUTED}`}>Now the last letter of the word.</p>}

      <div
        className={`mx-auto grid w-full max-w-md touch-none select-none gap-1 rounded-2xl border-2 ${BORDER} ${SURFACE} p-2`}
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        onPointerMove={onMove}
        onPointerLeave={() => { if (dragging.current) { dragging.current = false; } }}
        role="grid"
        aria-label={`${WH_THEME_LABELS[s.theme]} word search, ${size} by ${size}`}
      >
        {Array.from({ length: size }, (_, r) => (
          <div key={r} role="row" className="contents">
            {Array.from({ length: size }, (_, col) => {
              const c = r * size + col;
              const by = owner[c];
              const sel = selection.has(c);
              const bg = sel && me !== null ? `rgba(${PLAYER_RGB[me]}, 0.35)` : by !== null ? `rgba(${PLAYER_RGB[by]}, 0.75)` : undefined;
              return (
                <button
                  key={c}
                  type="button"
                  role="gridcell"
                  data-cell={c}
                  disabled={!can}
                  aria-selected={start === c}
                  aria-label={`${letters[c]}, row ${r + 1}, column ${col + 1}${by !== null ? ', part of a found word' : ''}`}
                  onPointerDown={(e) => onDown(e, c)}
                  onPointerUp={() => onUp(c)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onKey(c); } }}
                  onClick={(e) => { if (e.detail === 0) onKey(c); }}
                  className={`flex aspect-square items-center justify-center rounded-lg p-0 font-bold ${cellText} ${INK} disabled:cursor-default ${start === c ? 'ring-4 ring-[var(--portal-primary)]' : ''} ${RING}`}
                  style={{ background: bg, fontFamily: 'var(--font-kid-heading)' }}
                >
                  {letters[c]}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <ul aria-label="Words to find" className="flex flex-wrap justify-center gap-2">
        {words.map((w, i) => {
          const k = s.found.indexOf(i);
          const by = k >= 0 ? s.finders[k] : null;
          return (
            <li key={w.word}
                className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1 text-base font-bold ${BORDER} ${INK}`}
                style={{ background: by !== null ? `rgba(${PLAYER_RGB[by]}, 0.6)` : undefined }}>
              {by !== null && <Check className="h-4 w-4" aria-hidden="true" />}
              <span className={by !== null ? 'line-through' : ''}>{w.word}</span>
              {by !== null && <span className="sr-only">, found by {by === me ? 'you' : names[by]}</span>}
            </li>
          );
        })}
      </ul>
      <p className={`text-center text-sm ${MUTED}`}>
        Your finds are {me === 1 ? 'gold' : 'green'}; {names[me === 1 ? 0 : 1]}&apos;s are {me === 1 ? 'green' : 'gold'}.
      </p>

      {me !== null && (done || changing ? (
        <section aria-label="New puzzle" className={`space-y-3 rounded-3xl border ${BORDER} ${SURFACE} p-4`}>
          <ChipGroup label="Level" value={nextLevel} onChange={setNextLevel}
                     options={WH_LEVELS.map((l) => ({ id: l, label: WH_LEVEL_SPEC[l].label, hint: WH_LEVEL_SPEC[l].hint }))} />
          <ChipGroup label="Theme" value={nextTheme} onChange={setNextTheme}
                     options={WH_THEMES.map((t) => ({ id: t, label: WH_THEME_LABELS[t] }))} />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={PRIMARY}
                    onClick={() => { setChanging(false); setMiss(false); play({ kind: 'new', level: nextLevel, theme: nextTheme, seed: randomSeed() }); }}>
              New puzzle for both of you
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
          <button type="button" onClick={() => { setNextLevel(s.level); setNextTheme(s.theme); setChanging(true); }}
                  className={`min-h-12 rounded-2xl border-2 px-5 font-bold ${BORDER} ${INK} ${RING}`}>
            Change puzzle
          </button>
        </div>
      ))}
    </div>
  );
}
