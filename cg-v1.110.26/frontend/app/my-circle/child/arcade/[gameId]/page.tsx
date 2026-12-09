'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ArrowLeft, Gamepad2 } from 'lucide-react';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { TicTacToe } from '@/components/kidcoms/arcade/tic-tac-toe';
import { MemoryGame } from '@/components/kidcoms/arcade/memory-game';
import { DrawingPad } from '@/components/kidcoms/arcade/drawing-pad';
import { hasSession, subscribeSession } from '@/lib/participant-session';

const GAME_META: Record<string, { title: string; component: React.ComponentType }> = {
  tictactoe: { title: 'Tic-Tac-Toe', component: TicTacToe },
  memory: { title: 'Memory Match', component: MemoryGame },
  drawing: { title: 'Drawing Pad', component: DrawingPad },
};

function readChildSignedIn() {
  return hasSession('child');
}

export default function GamePlayPage() {
  const router = useRouter();
  const params = useParams();
  const gameId = params.gameId as string;
  // Read from storage (not set in an effect); the server render has no session.
  const isAuthed = useSyncExternalStore(subscribeSession, readChildSignedIn, () => false);

  useEffect(() => {
    if (!hasSession('child')) {
      router.push('/my-circle/child');
    }
  }, [router, isAuthed]);

  const gameMeta = GAME_META[gameId];

  if (!isAuthed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center">
          <Gamepad2 className="w-8 h-8 text-white" strokeWidth={1.5} aria-hidden />
        </div>
      </div>
    );
  }

  if (!gameMeta) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center bg-kid-cream">
        <Gamepad2 className="w-10 h-10 text-kid-muted" aria-hidden />
        <p className="text-lg text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
          We couldn&apos;t find that game.
        </p>
        <button
          onClick={() => router.push('/my-circle/child/arcade')}
          className="kid-target rounded-kid px-8 bg-kid-go hover:bg-kid-go-hover text-white font-bold text-lg"
          style={{ fontFamily: 'var(--font-kid-heading)' }}
        >
          Back to the Arcade
        </button>
      </div>
    );
  }

  const GameComponent = gameMeta.component;

  return (
    <div className="min-h-screen pb-24 bg-kid-cream">
      {/* Back header */}
      <header className="sticky top-0 z-50 bg-kid-cream border-b border-kid-line">
        <div className="px-4 py-3 flex items-center gap-3">
          <button
            aria-label="Back to the Arcade"
            onClick={() => router.push('/my-circle/child/arcade')}
            className="kid-target rounded-kid flex items-center justify-center bg-kid-card border border-kid-line text-kid-ink"
            style={{ padding: 0 }}
          >
            <ArrowLeft className="w-6 h-6" aria-hidden />
          </button>
          <div className="flex-1">
            <h1 className="font-bold text-xl text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
              {gameMeta.title}
            </h1>
            <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
              Arcade
            </p>
          </div>
        </div>
      </header>

      {/* Game area */}
      <div className="relative">
        <GameComponent />
      </div>

      <KidBottomNav />
    </div>
  );
}
