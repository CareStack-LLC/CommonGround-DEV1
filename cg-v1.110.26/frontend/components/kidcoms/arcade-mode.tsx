'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DailyCall } from '@daily-co/daily-js';
import {
  X,
  Gamepad2,
  Trophy,
  ArrowRight,
  Cpu,
  Users,
  User as UserIcon,
  ChevronLeft,
  Grid3x3,
  Brain,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import { InlineTicTacToe } from './arcade/inline-tic-tac-toe';
import { SharedGame, SHARED_GAMES } from './games/shared-game';

interface VideoParticipant {
  odId: string;
  odName: string;
  isLocal: boolean;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  videoOn: boolean;
  audioOn: boolean;
}

interface ArcadeModeProps {
  isActive: boolean;
  userId: string;
  userName?: string;
  /** Optional — when present, 2-player arcade over Daily is available. */
  callRef?: React.RefObject<DailyCall | null>;
  /** Optional — participant map supplies the opponent for vs-participant mode. */
  participants?: Map<string, VideoParticipant>;
  onExit: () => void;
  /** Open straight into this shared game (Goodnight calls). Read on mount. */
  initialGame?: string | null;
}

type OpponentKind = 'computer' | 'participant';

/*
 * Shared with parent call pages (outside .child-portal), so this uses only
 * --portal-* tokens, with app-level fallbacks for pages that set none.
 */
const PAGE = 'bg-[var(--portal-background,var(--background))]';
const SURFACE = 'bg-[var(--portal-surface,var(--card))]';
const SURFACE_HOVER = 'hover:bg-[var(--portal-surface-hover,var(--muted))]';
const BORDER = 'border-[var(--portal-border,var(--border))]';
const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
const MUTED = 'text-[var(--portal-muted,var(--muted-foreground))]';
const CARD = `w-full flex items-center gap-4 p-4 rounded-3xl border ${BORDER} ${SURFACE} ${SURFACE_HOVER} transition-colors text-left`;
const CLOSE_BTN = `flex h-12 w-12 items-center justify-center rounded-2xl border ${BORDER} ${SURFACE} ${INK} p-0`;
const BACK_BTN = `flex min-h-12 items-center gap-1 rounded-2xl px-3 text-base font-bold ${INK}`;

// Games that can be played inline during a call (2-player capable).
const INLINE_GAMES: { id: 'tic-tac-toe'; title: string; icon: LucideIcon; description: string; tile: string }[] = [
  {
    id: 'tic-tac-toe',
    title: 'Tic Tac Toe',
    icon: Grid3x3,
    description: 'Get three in a row',
    tile: 'bg-[var(--portal-primary)]',
  },
];

// Full-page games that navigate away to the KidSpace arcade page. Kept for
// games that haven't been ported to inline/2-player yet.
const ROUTED_GAMES: { id: string; title: string; icon: LucideIcon; description: string; tile: string }[] = [
  {
    id: 'memory-game',
    title: 'Memory Match',
    icon: Brain,
    description: 'Flip two cards. Find the pairs.',
    tile: 'bg-[var(--portal-accent)]',
  },
  {
    id: 'drawing-pad',
    title: 'Drawing Pad',
    icon: Palette,
    description: 'Draw anything you like',
    tile: 'bg-[var(--portal-secondary)]',
  },
];

export function ArcadeMode({
  isActive,
  userId,
  userName,
  callRef,
  participants,
  onExit,
  initialGame = null,
}: ArcadeModeProps) {
  const router = useRouter();
  const [activeGame, setActiveGame] = useState<'tic-tac-toe' | null>(null);
  const [opponentKind, setOpponentKind] = useState<OpponentKind | null>(null);
  const [sharedGame, setSharedGame] = useState<string | null>(initialGame);

  // First remote participant — used as the opponent for "vs participant" mode.
  const remoteParticipant = useMemo(() => {
    if (!participants) return null;
    const list = Array.from(participants.values()).filter((p) => !p.isLocal);
    return list[0] ?? null;
  }, [participants]);

  const canPlayVsParticipant = Boolean(callRef && remoteParticipant);

  if (!isActive) return null;

  function handleRoutedGame(gameId: string) {
    router.push(`/my-circle/child/arcade/${gameId}`);
  }

  function handleGoToArcade() {
    router.push('/my-circle/child/arcade');
  }

  function resetToLobby() {
    setActiveGame(null);
    setOpponentKind(null);
  }

  // ── Play-together games (host-authoritative sync over Daily) ─────────
  if (sharedGame) {
    return (
      <SharedGame gameId={sharedGame} call={callRef?.current ?? null} onExit={() => setSharedGame(null)} />
    );
  }

  // ── Lobby: game picker ──────────────────────────────────────────────
  if (!activeGame) {
    return (
      <div className={`fixed inset-0 z-[100] ${PAGE} flex flex-col`}>
        <div className={`flex items-center justify-between px-4 py-3 border-b ${BORDER}`}>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--portal-primary)] flex items-center justify-center">
              <Gamepad2 className="h-6 w-6 text-white" aria-hidden />
            </div>
            <div>
              <h2 className={`${INK} font-bold text-xl`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
                Arcade
              </h2>
              <p className={`${MUTED} text-base`} style={{ fontFamily: 'var(--font-kid-body)' }}>
                Play a game on your call
              </p>
            </div>
          </div>
          <button aria-label="Close the arcade" onClick={onExit} className={CLOSE_BTN}>
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="max-w-lg mx-auto space-y-6">
            {canPlayVsParticipant && (
              <section aria-labelledby="play-together-title" className="space-y-3">
                <h3 id="play-together-title" className={`${INK} text-lg font-bold`}>
                  Play together
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {SHARED_GAMES.map((g) => {
                    const Icon = g.icon;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSharedGame(g.id)}
                        className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-3xl border ${BORDER} ${SURFACE} ${SURFACE_HOVER} p-4 ${INK} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]`}
                      >
                        <Icon className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden />
                        <span className="text-base font-bold">{g.title}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            <div className="space-y-3">
              {INLINE_GAMES.map((game) => {
                const Icon = game.icon;
                return (
                  <button key={game.id} onClick={() => setActiveGame(game.id)} className={CARD}>
                    <div className={`w-14 h-14 rounded-2xl ${game.tile} flex items-center justify-center flex-shrink-0`}>
                      <Icon className="h-7 w-7 text-white" aria-hidden />
                    </div>
                    <div className="flex-1">
                      <h3 className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
                        {game.title}
                      </h3>
                      <p className={`${MUTED} text-base`} style={{ fontFamily: 'var(--font-kid-body)' }}>
                        {game.description}
                        {callRef && <span className="text-[var(--portal-primary)] font-bold"> · 2 players</span>}
                      </p>
                    </div>
                    <ArrowRight className="h-6 w-6 text-[var(--portal-primary)]" aria-hidden />
                  </button>
                );
              })}

              {ROUTED_GAMES.map((game) => {
                const Icon = game.icon;
                return (
                  <button key={game.id} onClick={() => handleRoutedGame(game.id)} className={CARD}>
                    <div className={`w-14 h-14 rounded-2xl ${game.tile} flex items-center justify-center flex-shrink-0`}>
                      <Icon className="h-7 w-7 text-white" aria-hidden />
                    </div>
                    <div className="flex-1">
                      <h3 className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
                        {game.title}
                      </h3>
                      <p className={`${MUTED} text-base`} style={{ fontFamily: 'var(--font-kid-body)' }}>
                        {game.description}
                      </p>
                    </div>
                    <ArrowRight className="h-6 w-6 text-[var(--portal-primary)]" aria-hidden />
                  </button>
                );
              })}
            </div>

            <button onClick={handleGoToArcade} className={`${CARD} justify-center flex-col gap-1 text-center`}>
              <div className="flex items-center justify-center gap-3">
                <Trophy className="h-6 w-6 text-[var(--portal-accent)]" aria-hidden />
                <span className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
                  Open the full Arcade
                </span>
                <ArrowRight className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden />
              </div>
              <p className={`${MUTED} text-base`} style={{ fontFamily: 'var(--font-kid-body)' }}>
                See every game and your scores
              </p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Opponent picker for the selected game ────────────────────────────
  if (!opponentKind) {
    return (
      <div className={`fixed inset-0 z-[100] ${PAGE} flex flex-col`}>
        <div className={`flex items-center justify-between px-4 py-3 border-b ${BORDER}`}>
          <button onClick={resetToLobby} className={BACK_BTN}>
            <ChevronLeft className="h-5 w-5" aria-hidden />
            Games
          </button>
          <div className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
            Who do you want to play?
          </div>
          <button aria-label="Close the arcade" onClick={onExit} className={CLOSE_BTN}>
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="max-w-lg mx-auto space-y-3">
            <button onClick={() => setOpponentKind('computer')} className={CARD}>
              <div className="w-14 h-14 rounded-2xl bg-[var(--portal-primary)] flex items-center justify-center flex-shrink-0">
                <Cpu className="h-7 w-7 text-white" aria-hidden />
              </div>
              <div className="flex-1">
                <h3 className={`${INK} font-bold text-lg`}>Play the computer</h3>
                <p className={`${MUTED} text-base`}>Good practice when you&apos;re on your own.</p>
              </div>
            </button>

            <button
              onClick={() => setOpponentKind('participant')}
              disabled={!canPlayVsParticipant}
              className={`${CARD} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <div className="w-14 h-14 rounded-2xl bg-[var(--portal-accent)] flex items-center justify-center flex-shrink-0">
                <Users className="h-7 w-7 text-white" aria-hidden />
              </div>
              <div className="flex-1">
                <h3 className={`${INK} font-bold text-lg`}>Play {remoteParticipant?.odName || 'your partner'}</h3>
                <p className={`${MUTED} text-base`}>
                  {canPlayVsParticipant
                    ? 'Take turns. You both see every move.'
                    : 'Waiting for someone to join the call…'}
                </p>
              </div>
              {canPlayVsParticipant && <UserIcon className="h-6 w-6 text-[var(--portal-accent)]" aria-hidden />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Active game ──────────────────────────────────────────────────────
  return (
    <div className={`fixed inset-0 z-[100] ${PAGE} flex flex-col`}>
      <div className={`flex items-center justify-between px-4 py-3 border-b ${BORDER}`}>
        <button onClick={() => setOpponentKind(null)} className={BACK_BTN}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Back
        </button>
        <div className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
          Tic Tac Toe · {opponentKind === 'computer' ? 'vs Computer' : `vs ${remoteParticipant?.odName || 'Partner'}`}
        </div>
        <button aria-label="Close the arcade" onClick={onExit} className={CLOSE_BTN}>
          <X className="h-6 w-6" aria-hidden />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {activeGame === 'tic-tac-toe' && callRef && (
          <InlineTicTacToe
            userId={userId}
            userName={userName || 'You'}
            callRef={callRef}
            opponent={opponentKind}
            opponentId={remoteParticipant?.odId}
            opponentName={remoteParticipant?.odName}
            onExit={resetToLobby}
          />
        )}
        {activeGame === 'tic-tac-toe' && !callRef && (
          <div className={`p-6 ${MUTED} text-base text-center`}>
            This game works during a call. Join the call, then try again.
          </div>
        )}
      </div>
    </div>
  );
}
