'use client';

import { useEffect, useState } from 'react';
import { RotateCcw, X as XIcon, Circle } from 'lucide-react';
import { ticTacToe, TTT_LINES, type TTTState } from '@/lib/games/tic-tac-toe';

/*
 * Tic Tac Toe against the computer, for practice while waiting for someone
 * to join the call. Playing together uses the shared game
 * (components/kidcoms/games/shared-game.tsx, id 'tic-tac-toe').
 */

const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
const SURFACE = 'bg-[var(--portal-surface,var(--card))]';
const BORDER = 'border-[var(--portal-border,var(--border))]';

/** Win, else block, else centre, else a corner, else anything. You are X (0); the computer is O (1). */
function pickComputerMove(s: TTTState): number {
  const free = s.board.map((c, i) => (c === null ? i : -1)).filter((i) => i >= 0);
  for (const who of [1, 0] as const) {
    for (const [a, b, c] of TTT_LINES) {
      const line = [a, b, c];
      const mine = line.filter((i) => s.board[i] === who).length;
      const empty = line.filter((i) => s.board[i] === null);
      if (mine === 2 && empty.length === 1) return empty[0];
    }
  }
  if (s.board[4] === null) return 4;
  const corners = [0, 2, 6, 8].filter((i) => s.board[i] === null);
  const pool = corners.length ? corners : free;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function PracticeTicTacToe() {
  const [s, setS] = useState<TTTState>(() => ticTacToe.init(0));

  useEffect(() => {
    if (s.outcome !== null || s.turn !== 1) return;
    const t = window.setTimeout(() => {
      setS((cur) => ticTacToe.applyMove(cur, { index: pickComputerMove(cur) }, 1) ?? cur);
    }, 500);
    return () => window.clearTimeout(t);
  }, [s]);

  const status =
    s.outcome === 'draw' ? "It's a tie." : s.outcome === 0 ? 'You won!' : s.outcome === 1 ? 'The computer won this one.' : s.turn === 0 ? 'Your turn (X)' : 'Computer is thinking…';

  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p role="status" aria-live="polite" className={`text-xl font-bold ${INK}`}>{status}</p>
        <button type="button" onClick={() => setS(ticTacToe.init(0))}
                className={`flex min-h-12 items-center gap-1.5 rounded-2xl border px-4 text-base font-bold ${INK} ${SURFACE} ${BORDER}`}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Start over
        </button>
      </div>
      <div className="mx-auto grid max-w-[360px] grid-cols-3 gap-2">
        {s.board.map((cell, i) => (
          <button key={i} type="button"
                  disabled={s.outcome !== null || s.turn !== 0 || cell !== null}
                  onClick={() => setS((cur) => ticTacToe.applyMove(cur, { index: i }, 0) ?? cur)}
                  aria-label={`Square ${i + 1}${cell === 0 ? ', X' : cell === 1 ? ', O' : ''}`}
                  className={`flex aspect-square items-center justify-center rounded-3xl border-2 p-0 ${SURFACE} ${s.line.includes(i) ? 'border-[var(--portal-primary)]' : BORDER} disabled:cursor-default`}>
            {cell === 0 && <XIcon className="h-12 w-12 text-[var(--portal-primary)]" strokeWidth={3} aria-hidden="true" />}
            {cell === 1 && <Circle className="h-12 w-12 text-[var(--portal-accent)]" strokeWidth={3} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
