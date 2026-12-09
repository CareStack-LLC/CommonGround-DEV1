'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidSpaceHeader } from '@/components/kidcoms/kidspace-header';
import { Gamepad2, Trophy, Play, Users, Star, Grid3x3, Brain, Palette, type LucideIcon } from 'lucide-react';
import { hasSession } from '@/lib/participant-session';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

interface GameScores {
  tictactoe?: { wins: number; losses: number; draws: number; gamesPlayed: number };
  memory?: { bestMoves: number; gamesCompleted: number };
  drawing?: { drawingsCreated: number };
}

/** Flat role colours per game (no gradients, no glow). */
const GAME_STYLE: Record<string, { icon: LucideIcon; tile: string; ink: string }> = {
  tictactoe: { icon: Grid3x3, tile: 'bg-kid-info-wash', ink: 'text-kid-info' },
  memory: { icon: Brain, tile: 'bg-kid-go-wash', ink: 'text-kid-go' },
  drawing: { icon: Palette, tile: 'bg-kid-wash', ink: 'text-kid-warm' },
};

const DIFFICULTY_CONFIG: Record<string, { label: string; color: string; dots: number }> = {
  Easy: { label: 'Easy', color: 'var(--kid-go)', dots: 1 },
  Medium: { label: 'Medium', color: 'var(--kid-info)', dots: 2 },
  Hard: { label: 'Hard', color: 'var(--kid-warm)', dots: 3 },
};

const games = [
  {
    id: 'tictactoe',
    title: 'Tic-Tac-Toe',
    description: 'Get three in a row.',
    difficulty: 'Medium',
    players: '1 player',
    poster: '/kidsComms/posters/videogame-posters/IMG_2307.jpg',
    badge: 'Featured',
  },
  {
    id: 'memory',
    title: 'Memory Match',
    description: 'Flip two cards. Find the pairs.',
    difficulty: 'Easy',
    players: '1 player',
    poster: '/kidsComms/posters/videogame-posters/IMG_2308.jpg',
    badge: null,
  },
  {
    id: 'drawing',
    title: 'Drawing Pad',
    description: 'Draw anything you like.',
    difficulty: 'Easy',
    players: '1 player',
    poster: '/kidsComms/posters/videogame-posters/IMG_2309.jpg',
    badge: null,
  },
];

const AVATAR_COLORS = ['bg-kid-go', 'bg-kid-info', 'bg-kid-warm', 'bg-kid-go'];

export default function ArcadePage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [scores, setScores] = useState<GameScores>({});

  useEffect(() => {
    validateAndLoadUser();
    loadScores();
  }, []);

  function validateAndLoadUser() {
    try {
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');

      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;
      if (!user.familyFileId) {
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);
      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  function loadScores() {
    try {
      const raw = localStorage.getItem('kid_game_scores');
      if (raw) setScores(JSON.parse(raw));
    } catch {}
  }

  function handleGameSelect(game: typeof games[0]) {
    router.push(`/my-circle/child/arcade/${game.id}`);
  }

  const userInitial = userData?.childName?.charAt(0).toUpperCase() || 'K';
  const avatarColor = AVATAR_COLORS[(userData?.childName?.length || 0) % AVATAR_COLORS.length];

  const featuredGame = games[0];
  const totalGamesPlayed = (scores.tictactoe?.gamesPlayed || 0) + (scores.memory?.gamesCompleted || 0);
  const hasScores = totalGamesPlayed > 0 || (scores.drawing?.drawingsCreated || 0) > 0;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center mx-auto">
            <Gamepad2 className="w-8 h-8 text-white" strokeWidth={1.5} aria-hidden />
          </div>
          <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
            Getting the games ready…
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 bg-kid-cream">
      {/* Header */}
      <KidSpaceHeader
        title="Arcade"
        subtitle={`${games.length} games to play`}
        userInitial={userInitial}
        avatarGradient={avatarColor}
      />

      <main className="space-y-8 pt-6 pb-4 px-4">
        {/* ── Your scores ── */}
        <section>
          <div className="rounded-kid p-5 bg-kid-card border border-kid-line">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-2xl bg-kid-wash flex items-center justify-center flex-shrink-0">
                <Trophy className="w-6 h-6 text-kid-warm" aria-hidden />
              </div>
              <div>
                <h3 className="font-bold text-lg text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                  Your scores
                </h3>
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {hasScores ? `You've played ${totalGamesPlayed} games` : 'Play a game and your scores show up here.'}
                </p>
              </div>
            </div>

            {hasScores ? (
              <div className="space-y-3">
                {scores.tictactoe && scores.tictactoe.gamesPlayed > 0 && (
                  <ScoreRow gameId="tictactoe" title="Tic-Tac-Toe" detail={`${scores.tictactoe.gamesPlayed} games`}>
                    <div className="flex items-center gap-3 text-base font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                      <span className="text-kid-go">{scores.tictactoe.wins} won</span>
                      <span className="text-kid-muted">{scores.tictactoe.losses} lost</span>
                      <span className="text-kid-muted">{scores.tictactoe.draws} tie</span>
                    </div>
                  </ScoreRow>
                )}

                {scores.memory && scores.memory.gamesCompleted > 0 && (
                  <ScoreRow gameId="memory" title="Memory Match" detail={`${scores.memory.gamesCompleted} finished`}>
                    <div className="text-right">
                      <div className="text-base font-bold text-kid-go" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                        {scores.memory.bestMoves} moves
                      </div>
                      <div className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                        your best
                      </div>
                    </div>
                  </ScoreRow>
                )}

                {scores.drawing && scores.drawing.drawingsCreated > 0 && (
                  <ScoreRow gameId="drawing" title="Drawing Pad" detail="Make anything">
                    <div className="text-right">
                      <div className="text-base font-bold text-kid-warm" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                        {scores.drawing.drawingsCreated}
                      </div>
                      <div className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                        drawings
                      </div>
                    </div>
                  </ScoreRow>
                )}
              </div>
            ) : (
              <div className="rounded-2xl p-6 text-center bg-kid-wash border border-dashed border-kid-line">
                <Gamepad2 className="w-8 h-8 mx-auto mb-2 text-kid-muted" aria-hidden />
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  No scores yet. Pick a game to start.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* ── Featured game ── */}
        <section>
          <h2
            className="text-2xl font-bold mb-4 flex items-center gap-2 text-kid-ink"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            <Star className="w-6 h-6 text-kid-deco" fill="currentColor" aria-hidden />
            Try this one
          </h2>

          <button
            onClick={() => handleGameSelect(featuredGame)}
            className="relative w-full rounded-kid overflow-hidden text-left bg-kid-card border border-kid-line"
            style={{ padding: 0 }}
          >
            <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={featuredGame.poster} alt="" className="absolute inset-0 w-full h-full object-cover" />
              {featuredGame.badge && (
                <div className="absolute top-3 left-3">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-kid-go text-white text-base font-bold">
                    <Star className="w-4 h-4" fill="currentColor" aria-hidden />
                    {featuredGame.badge}
                  </span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-4 p-4">
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-2xl text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                  {featuredGame.title}
                </h3>
                <p className="text-base text-kid-muted mt-1" style={{ fontFamily: 'var(--font-kid-body)' }}>
                  {featuredGame.description}
                </p>
                <div className="flex items-center gap-4 mt-2">
                  <DifficultyBadge difficulty={featuredGame.difficulty} />
                  <span
                    className="inline-flex items-center gap-1.5 text-base text-kid-muted"
                    style={{ fontFamily: 'var(--font-kid-body)' }}
                  >
                    <Users className="w-4 h-4" aria-hidden />
                    {featuredGame.players}
                  </span>
                </div>
              </div>
              <span
                className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center flex-shrink-0"
                aria-hidden
              >
                <Play className="w-8 h-8 text-white ml-1" fill="currentColor" />
              </span>
            </div>
          </button>
        </section>

        {/* ── All games ── */}
        <section>
          <h2
            className="text-2xl font-bold mb-4 flex items-center gap-2 text-kid-ink"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            <Gamepad2 className="w-6 h-6 text-kid-go" aria-hidden />
            All games
          </h2>

          <div className="grid grid-cols-2 gap-4">
            {games.map(game => (
              <button
                key={game.id}
                onClick={() => handleGameSelect(game)}
                className="kid-target relative rounded-kid overflow-hidden text-left bg-kid-card border border-kid-line"
                style={{ padding: 0 }}
              >
                <div className="relative w-full" style={{ paddingBottom: '75%' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={game.poster} alt="" className="absolute inset-0 w-full h-full object-cover" />
                </div>
                <div className="p-3">
                  <h3
                    className="font-bold text-lg leading-tight text-kid-ink"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    {game.title}
                  </h3>
                  <div className="mt-1">
                    <DifficultyBadge difficulty={game.difficulty} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </main>

      <KidBottomNav />
    </div>
  );
}

function ScoreRow({
  gameId,
  title,
  detail,
  children,
}: {
  gameId: string;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  const style = GAME_STYLE[gameId];
  const Icon = style.icon;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 bg-kid-cream border border-kid-line">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${style.tile}`}>
          <Icon className={`w-5 h-5 ${style.ink}`} aria-hidden />
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold text-kid-ink" style={{ fontFamily: 'var(--font-kid-heading)' }}>
            {title}
          </div>
          <div className="text-base text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
            {detail}
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}

/** Difficulty indicator with coloured dots */
function DifficultyBadge({ difficulty }: { difficulty: string }) {
  const config = DIFFICULTY_CONFIG[difficulty] || DIFFICULTY_CONFIG.Easy;

  return (
    <span
      className="inline-flex items-center gap-1.5 text-base font-bold"
      style={{ fontFamily: 'var(--font-kid-body)', color: config.color }}
    >
      <span className="flex items-center gap-1" aria-hidden>
        {Array.from({ length: 3 }).map((_, i) => (
          <span
            key={i}
            className="inline-block rounded-full"
            style={{
              width: '7px',
              height: '7px',
              background: i < config.dots ? config.color : 'var(--kid-line)',
            }}
          />
        ))}
      </span>
      {config.label}
    </span>
  );
}
