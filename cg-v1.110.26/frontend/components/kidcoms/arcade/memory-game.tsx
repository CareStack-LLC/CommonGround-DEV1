'use client';

import { useState } from 'react';
import { RotateCcw, Trophy, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface MemoryCard {
  id: number;
  emoji: string;
  isFlipped: boolean;
  isMatched: boolean;
}

const CARD_EMOJIS = ['🎮', '🎨', '🎭', '🎪', '🎸', '🎺', '🎹', '🎬'];

function getScores() {
  try {
    const raw = localStorage.getItem('kid_game_scores');
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveScore(moves: number) {
  const scores = getScores();
  const mem = scores.memory || { bestMoves: 0, gamesCompleted: 0 };
  mem.gamesCompleted++;
  if (mem.bestMoves === 0 || moves < mem.bestMoves) mem.bestMoves = moves;
  scores.memory = mem;
  localStorage.setItem('kid_game_scores', JSON.stringify(scores));
}

function shuffledDeck(): MemoryCard[] {
  const cardPairs = CARD_EMOJIS.flatMap((emoji, index) => [
    { id: index * 2, emoji, isFlipped: false, isMatched: false },
    { id: index * 2 + 1, emoji, isFlipped: false, isMatched: false },
  ]);
  return cardPairs.sort(() => Math.random() - 0.5);
}

export function MemoryGame() {
  // A fresh shuffled deck on mount. This game only renders on the client
  // (the arcade page waits for the child's session), so no hydration clash.
  const [cards, setCards] = useState<MemoryCard[]>(shuffledDeck);
  const [flippedCards, setFlippedCards] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [matchedPairs, setMatchedPairs] = useState(0);
  const [isGameWon, setIsGameWon] = useState(false);

  function initializeGame() {
    setCards(shuffledDeck());
    setFlippedCards([]);
    setMoves(0);
    setMatchedPairs(0);
    setIsGameWon(false);
  }

  function handleCardClick(cardId: number) {
    if (
      flippedCards.length === 2 ||
      flippedCards.includes(cardId) ||
      cards[cardId].isMatched ||
      isGameWon
    ) return;

    const newCards = [...cards];
    newCards[cardId] = { ...newCards[cardId], isFlipped: true };
    setCards(newCards);

    const newFlippedCards = [...flippedCards, cardId];
    setFlippedCards(newFlippedCards);

    if (newFlippedCards.length === 2) {
      const newMoves = moves + 1;
      setMoves(newMoves);

      const [firstId, secondId] = newFlippedCards;
      if (newCards[firstId].emoji === newCards[secondId].emoji) {
        setCards(newCards.map((card, index) =>
          index === firstId || index === secondId ? { ...card, isMatched: true } : card,
        ));
        setFlippedCards([]);

        const newMatchedPairs = matchedPairs + 1;
        setMatchedPairs(newMatchedPairs);

        if (newMatchedPairs === CARD_EMOJIS.length) {
          saveScore(newMoves);
          setTimeout(() => setIsGameWon(true), 500);
        }
      } else {
        setTimeout(() => {
          const resetCards = [...newCards];
          resetCards[firstId] = { ...resetCards[firstId], isFlipped: false };
          resetCards[secondId] = { ...resetCards[secondId], isFlipped: false };
          setCards(resetCards);
          setFlippedCards([]);
        }, 1000);
      }
    }
  }

  // Token colours with fallbacks (light), so the board reads well anywhere.
  const PANEL = {
    background: 'var(--portal-surface, var(--card))',
    border: '1px solid var(--portal-border, var(--border))',
  };
  const INK = 'var(--portal-text-heading, var(--foreground))';
  const MUTED = 'var(--portal-muted, var(--muted-foreground))';

  return (
    <div className="p-4 pb-8">
      {/* Stats Header */}
      <div className="max-w-2xl mx-auto mb-5">
        <div className="rounded-3xl p-5" style={PANEL}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <div className="flex items-center gap-2">
                <Star className="w-5 h-5 text-[var(--portal-accent)]" aria-hidden />
                <span className="font-bold text-lg" style={{ fontFamily: 'var(--font-kid-heading)', color: INK }}>{moves} moves</span>
              </div>
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-[var(--portal-primary)]" aria-hidden />
                <span className="font-bold text-lg" style={{ fontFamily: 'var(--font-kid-heading)', color: INK }}>
                  {matchedPairs} of {CARD_EMOJIS.length} pairs
                </span>
              </div>
            </div>
            <button
              onClick={initializeGame}
              className="w-12 h-12 rounded-2xl flex items-center justify-center p-0"
              style={{ ...PANEL, color: INK }}
              aria-label="Start a new game"
            >
              <RotateCcw className="w-5 h-5" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {/* Game Grid */}
      <div className="max-w-2xl mx-auto">
        <div className="grid grid-cols-4 gap-3">
          {cards.map((card, index) => {
            const faceUp = card.isFlipped || card.isMatched;
            return (
              <button
                key={card.id}
                onClick={() => handleCardClick(index)}
                disabled={card.isMatched || card.isFlipped}
                className={cn(
                  'aspect-square rounded-2xl p-0 border-2 transition-colors',
                  'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-secondary)]',
                  faceUp
                    ? 'bg-[var(--portal-surface,var(--card))] border-[var(--portal-border,var(--border))]'
                    : 'bg-[var(--portal-primary)] border-[var(--portal-primary)] hover:bg-[var(--portal-primary-hover)]',
                  card.isMatched && 'opacity-60'
                )}
                aria-label={faceUp ? `Card ${card.emoji}${card.isMatched ? ', matched' : ''}` : 'Face-down card'}
              >
                <div className="w-full h-full flex items-center justify-center">
                  {faceUp ? (
                    <span className="text-4xl sm:text-5xl" aria-hidden>{card.emoji}</span>
                  ) : (
                    <span className="text-white text-3xl font-bold" aria-hidden>?</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Result dialog */}
      {isGameWon && (
        <div
          className="fixed inset-0 flex items-center justify-center z-50 p-6"
          style={{ background: 'var(--portal-overlay, rgba(30, 58, 74, 0.55))' }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="memory-result"
            className="rounded-3xl shadow-md p-8 max-w-md w-full text-center"
            style={PANEL}
          >
            <Trophy className="w-16 h-16 mx-auto text-[var(--portal-accent)] mb-4" aria-hidden />
            <h2 id="memory-result" className="text-2xl font-bold mb-2" style={{ fontFamily: 'var(--font-kid-heading)', color: INK }}>
              You found them all!
            </h2>
            <p className="text-lg mb-6" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>
              Every pair matched in{' '}
              <span className="font-bold text-[var(--portal-primary)]">{moves} moves</span>.
            </p>
            <button
              onClick={initializeGame}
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
