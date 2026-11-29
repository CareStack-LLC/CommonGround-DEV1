'use client';

import { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Trophy, X, Circle } from 'lucide-react';
import { cn } from '@/lib/utils';

type Player = 'X' | 'O' | null;
type Board = Player[];

const WINNING_COMBINATIONS = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function getScores() {
  try {
    const raw = localStorage.getItem('kid_game_scores');
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveScore(result: 'win' | 'loss' | 'draw') {
  const scores = getScores();
  const ttt = scores.tictactoe || { wins: 0, losses: 0, draws: 0, gamesPlayed: 0 };
  ttt.gamesPlayed++;
  if (result === 'win') ttt.wins++;
  else if (result === 'loss') ttt.losses++;
  else ttt.draws++;
  scores.tictactoe = ttt;
  localStorage.setItem('kid_game_scores', JSON.stringify(scores));
}

export function TicTacToe() {
  const [board, setBoard] = useState<Board>(Array(9).fill(null));
  const [isPlayerTurn, setIsPlayerTurn] = useState(true);
  const [winner, setWinner] = useState<Player | 'draw'>(null);
  const [winningLine, setWinningLine] = useState<number[]>([]);
  const [playerScore, setPlayerScore] = useState(0);
  const [aiScore, setAiScore] = useState(0);

  function checkWinner(currentBoard: Board): Player | 'draw' | null {
    for (const combination of WINNING_COMBINATIONS) {
      const [a, b, c] = combination;
      if (
        currentBoard[a] &&
        currentBoard[a] === currentBoard[b] &&
        currentBoard[a] === currentBoard[c]
      ) {
        setWinningLine(combination);
        return currentBoard[a];
      }
    }
    if (currentBoard.every((cell) => cell !== null)) return 'draw';
    return null;
  }

  const getAiMove = useCallback((currentBoard: Board): number => {
    // Try to win
    for (let i = 0; i < 9; i++) {
      if (currentBoard[i] === null) {
        const test = [...currentBoard];
        test[i] = 'O';
        for (const [a, b, c] of WINNING_COMBINATIONS) {
          if (test[a] && test[a] === test[b] && test[a] === test[c]) return i;
        }
      }
    }
    // Block player
    for (let i = 0; i < 9; i++) {
      if (currentBoard[i] === null) {
        const test = [...currentBoard];
        test[i] = 'X';
        for (const [a, b, c] of WINNING_COMBINATIONS) {
          if (test[a] && test[a] === test[b] && test[a] === test[c]) return i;
        }
      }
    }
    // Center
    if (currentBoard[4] === null) return 4;
    // Random
    const available = currentBoard.map((c, i) => c === null ? i : -1).filter(i => i >= 0);
    return available[Math.floor(Math.random() * available.length)];
  }, []);

  useEffect(() => {
    if (!isPlayerTurn && !winner) {
      const timer = setTimeout(() => {
        const aiMoveIndex = getAiMove(board);
        const newBoard = [...board];
        newBoard[aiMoveIndex] = 'O';
        setBoard(newBoard);

        const gameWinner = checkWinner(newBoard);
        if (gameWinner) {
          setWinner(gameWinner);
          if (gameWinner === 'O') {
            setAiScore(prev => prev + 1);
            saveScore('loss');
          } else if (gameWinner === 'draw') {
            saveScore('draw');
          }
        } else {
          setIsPlayerTurn(true);
        }
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isPlayerTurn, winner, board, getAiMove]);

  function handleCellClick(index: number) {
    if (!isPlayerTurn || board[index] !== null || winner) return;

    const newBoard = [...board];
    newBoard[index] = 'X';
    setBoard(newBoard);

    const gameWinner = checkWinner(newBoard);
    if (gameWinner) {
      setWinner(gameWinner);
      if (gameWinner === 'X') {
        setPlayerScore(prev => prev + 1);
        saveScore('win');
      } else if (gameWinner === 'draw') {
        saveScore('draw');
      }
    } else {
      setIsPlayerTurn(false);
    }
  }

  function resetGame() {
    setBoard(Array(9).fill(null));
    setIsPlayerTurn(true);
    setWinner(null);
    setWinningLine([]);
  }

  // Token colours with fallbacks (light), so the board reads well anywhere.
  const PANEL = {
    background: 'var(--portal-surface, var(--card))',
    border: '1px solid var(--portal-border, var(--border))',
  };
  const INK = 'var(--portal-text-heading, var(--foreground))';
  const MUTED = 'var(--portal-muted, var(--muted-foreground))';
  const X_COLOR = 'text-[var(--portal-primary)]';
  const O_COLOR = 'text-[var(--portal-accent)]';

  return (
    <div className="p-4 pb-8">
      {/* Score + Status */}
      <div className="max-w-lg mx-auto mb-5">
        <div className="rounded-3xl p-5" style={PANEL}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <p
              role="status"
              aria-live="polite"
              className="text-lg font-bold"
              style={{ fontFamily: 'var(--font-kid-body)', color: INK }}
            >
              {winner
                ? winner === 'draw' ? "It's a tie." : winner === 'X' ? 'You won!' : 'The computer won this one.'
                : isPlayerTurn ? 'Your turn (X)' : 'The computer is thinking…'}
            </p>
            <button
              onClick={resetGame}
              className="w-12 h-12 rounded-2xl flex items-center justify-center p-0"
              style={{ ...PANEL, color: INK }}
              aria-label="Start a new game"
            >
              <RotateCcw className="w-5 h-5" aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl p-3 text-center bg-[var(--portal-surface-hover,var(--muted))]">
              <div className={`text-2xl font-bold ${X_COLOR}`} style={{ fontFamily: 'var(--font-kid-heading)' }}>{playerScore}</div>
              <div className="text-base font-bold" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>You (X)</div>
            </div>
            <div className="rounded-2xl p-3 text-center bg-[var(--portal-surface-hover,var(--muted))]">
              <div className={`text-2xl font-bold ${O_COLOR}`} style={{ fontFamily: 'var(--font-kid-heading)' }}>{aiScore}</div>
              <div className="text-base font-bold" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>Computer (O)</div>
            </div>
          </div>
        </div>
      </div>

      {/* Board */}
      <div className="max-w-lg mx-auto">
        <div className="rounded-3xl p-5" style={PANEL}>
          <div className="grid grid-cols-3 gap-3">
            {board.map((cell, index) => (
              <button
                key={index}
                onClick={() => handleCellClick(index)}
                disabled={!isPlayerTurn || cell !== null || !!winner}
                className={cn(
                  'aspect-square rounded-2xl p-0 transition-colors border-2',
                  'bg-[var(--portal-background,var(--background))] border-[var(--portal-border,var(--border))]',
                  'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]',
                  cell === null && !winner && 'cursor-pointer',
                  winningLine.includes(index) && 'bg-[var(--portal-surface-hover,var(--muted))] border-[var(--portal-primary)]'
                )}
                aria-label={`Square ${index + 1}${cell ? `, ${cell}` : ', empty'}`}
              >
                <div className="w-full h-full flex items-center justify-center">
                  {cell === 'X' && <X className={`w-12 h-12 sm:w-16 sm:h-16 stroke-[3] ${X_COLOR}`} aria-hidden />}
                  {cell === 'O' && <Circle className={`w-12 h-12 sm:w-16 sm:h-16 stroke-[3] ${O_COLOR}`} aria-hidden />}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Result dialog */}
      {winner && (
        <div
          className="fixed inset-0 flex items-center justify-center z-50 p-6"
          style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ttt-result"
            className="rounded-3xl shadow-md p-8 max-w-md w-full text-center"
            style={PANEL}
          >
            <div className="mb-4">
              {winner === 'X' && <Trophy className="w-16 h-16 mx-auto text-[var(--portal-accent)]" aria-hidden />}
              {winner === 'O' && <Circle className={`w-16 h-16 mx-auto ${O_COLOR}`} aria-hidden />}
              {winner === 'draw' && (
                <div className="flex justify-center gap-3">
                  <X className={`w-14 h-14 ${X_COLOR}`} aria-hidden />
                  <Circle className={`w-14 h-14 ${O_COLOR}`} aria-hidden />
                </div>
              )}
            </div>
            <h2 id="ttt-result" className="text-2xl font-bold mb-2" style={{ fontFamily: 'var(--font-kid-heading)', color: INK }}>
              {winner === 'X' && 'You won!'}
              {winner === 'O' && 'The computer won'}
              {winner === 'draw' && "It's a tie"}
            </h2>
            <p className="text-lg mb-6" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>
              {winner === 'X' && 'Nice one. You beat the computer.'}
              {winner === 'O' && 'Good try. Want another go?'}
              {winner === 'draw' && 'Nobody won. Play again?'}
            </p>
            <button
              onClick={resetGame}
              className="min-h-16 px-10 rounded-3xl bg-[var(--portal-primary)] hover:bg-[var(--portal-primary-hover)] text-white text-lg font-bold"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              Play again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
