'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { DailyCall } from '@daily-co/daily-js';
import { X, Gamepad2, ChevronLeft, Cpu } from 'lucide-react';
import { CallBubbles, type BubbleParticipant } from './call-bubbles';
import { PracticeTicTacToe } from './arcade/inline-tic-tac-toe';
import { SharedGame, SHARED_GAMES } from './games/shared-game';
import { resolveGameId, type SharedGameId } from './games/game-sync';
import { sendGameInvite, type GameInvite } from './games/use-game-invites';

interface ArcadeModeProps {
  isActive: boolean;
  /** The joined Daily call (state, not a ref), or null before joining. */
  call: DailyCall | null;
  /** The call's participants (keyed by Daily session id). */
  participants: Map<string, BubbleParticipant>;
  onExit: () => void;
  /** Open straight into this game (Goodnight calls). Read on mount. */
  initialGame?: string | null;
  /** Latest invite from the other person (useGameInvites). */
  invite?: GameInvite | null;
}

/*
 * Shared with parent call pages (outside .child-portal), so this uses only
 * --portal-* tokens, with app-level fallbacks for pages that set none.
 *
 * Only games that keep everyone on the call are offered here: the
 * play-together games, plus Tic Tac Toe against the computer while waiting
 * for someone to join. Nothing routes away from the call page.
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
const SMALL_BTN = 'min-h-12 rounded-2xl px-4 text-base font-bold';

const GROUPS = [
  { group: 'talk', title: 'Talk together', hint: 'Questions and stories to share' },
  { group: 'race', title: 'Play live', hint: 'Fast games you play at the same time' },
  { group: 'puzzle', title: 'Puzzles', hint: 'Solve them together' },
  { group: 'board', title: 'Board games', hint: 'Take turns to win' },
] as const;

// Solar Sprint brings three.js, so it loads only when someone opens it.
const DroneRace = dynamic(() => import('./drone-race/drone-race').then((m) => m.DroneRace), {
  ssr: false,
  loading: () => <p className="p-6 text-center text-lg">Warming up the drones…</p>,
});
const PuckPond = dynamic(() => import('./puck-pond/puck-pond').then((m) => m.PuckPond), {
  ssr: false,
  loading: () => <p className="p-6 text-center text-lg">Freezing the pond…</p>,
});
const RiverRun = dynamic(() => import('./river-run/river-run').then((m) => m.RiverRun), {
  ssr: false,
  loading: () => <p className="p-6 text-center text-lg">Filling the post bag…</p>,
});

/** Invite ids are Date.now() * 100 + n (see useGameInvites). */
const FRESH_INVITE_MS = 15_000;
function isFreshInvite(invite: GameInvite): boolean {
  return Date.now() - Math.floor(invite.id / 100) < FRESH_INVITE_MS;
}

export function ArcadeMode({ isActive, call, participants, onExit, initialGame = null, invite = null }: ArcadeModeProps) {
  const [game, setGame] = useState<SharedGameId | null>(() => resolveGameId(initialGame));
  const [practice, setPractice] = useState(false);
  // An invite already present at mount is new if it just arrived (the arcade
  // loads lazily, so the first invite can land before it mounts); an older
  // one was handled by an earlier mount.
  const [handledInvite, setHandledInvite] = useState<number | null>(() =>
    invite && !isFreshInvite(invite) ? invite.id : null,
  );
  const [pendingInvite, setPendingInvite] = useState<GameInvite | null>(null);

  // The other person opened a game: join it, or ask if we're mid-game.
  if (invite && invite.id !== handledInvite) {
    setHandledInvite(invite.id);
    if (!isActive || game === null || game === invite.gameId) {
      setGame(invite.gameId);
      setPractice(false);
      setPendingInvite(null);
    } else {
      setPendingInvite(invite);
    }
  }

  const remote = useMemo(() => Array.from(participants.values()).find((p) => !p.isLocal) ?? null, [participants]);
  const canPlayTogether = !!call && !!remote;

  if (!isActive) return null;

  const close = () => {
    setGame(null);
    setPractice(false);
    setPendingInvite(null);
    onExit();
  };
  const openGame = (id: SharedGameId) => {
    setGame(id);
    setPractice(false);
    setPendingInvite(null);
    sendGameInvite(call, id);
  };
  const toList = () => {
    setGame(null);
    setPractice(false);
  };

  const pendingTitle = pendingInvite ? SHARED_GAMES.find((g) => g.id === pendingInvite.gameId)?.title : null;
  const pendingName = pendingInvite ? participants.get(pendingInvite.from)?.odName || 'Your partner' : null;

  let header: React.ReactNode = null;
  let body: React.ReactNode;
  const racing = game === 'drone-race' || game === 'puck-pond' || game === 'river-run';
  if (game === 'drone-race') {
    body = <DroneRace call={call} participants={participants} onExit={toList} />;
  } else if (game === 'puck-pond') {
    body = <PuckPond call={call} participants={participants} onExit={toList} />;
  } else if (game === 'river-run') {
    body = <RiverRun call={call} participants={participants} onExit={toList} />;
  } else if (game) {
    body = <SharedGame key={game} gameId={game} call={call} participants={participants} onExit={toList} />;
  } else if (practice) {
    header = (
      <>
        <button type="button" onClick={toList} className={BACK_BTN}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Games
        </button>
        <div className={`${INK} font-bold text-lg`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
          Tic Tac Toe · vs Computer
        </div>
      </>
    );
    body = <PracticeTicTacToe />;
  } else {
    header = (
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[var(--portal-primary)] flex items-center justify-center">
          <Gamepad2 className="h-6 w-6 text-white" aria-hidden />
        </div>
        <div>
          <h2 className={`${INK} font-bold text-xl`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
            Games
          </h2>
          <p className={`${MUTED} text-base`} style={{ fontFamily: 'var(--font-kid-body)' }}>
            Play a game on your call
          </p>
        </div>
      </div>
    );
    body = (
      <div className="max-w-lg mx-auto space-y-4">
        <div className="min-h-[8.5rem] pr-28 md:min-h-0 md:pr-0">
          <h3 id="play-together-title" className={`${INK} text-lg font-bold`}>
            {canPlayTogether ? `Play together with ${remote?.odName || 'your partner'}` : 'Play together'}
          </h3>
          <p className={`${MUTED} text-base`}>
            {canPlayTogether
              ? 'Pick a game. It opens for both of you.'
              : 'Waiting for someone to join the call…'}
          </p>
        </div>
        {canPlayTogether && GROUPS.map(({ group, title, hint }) => (
          <section key={group} aria-labelledby={`games-${group}`} className="space-y-2">
            <div>
              <h4 id={`games-${group}`} className={`${INK} text-base font-bold`}>{title}</h4>
              <p className={`${MUTED} text-sm`}>{hint}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {SHARED_GAMES.filter((g) => g.group === group).map((g) => {
                const Icon = g.icon;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => openGame(g.id)}
                    className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-3xl border ${BORDER} ${SURFACE} ${SURFACE_HOVER} p-4 ${INK} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]`}
                  >
                    <Icon className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden />
                    <span className="text-base font-bold">{g.title}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {!canPlayTogether && (
          <button type="button" onClick={() => setPractice(true)} className={CARD}>
            <div className="w-14 h-14 rounded-2xl bg-[var(--portal-primary)] flex items-center justify-center flex-shrink-0">
              <Cpu className="h-7 w-7 text-white" aria-hidden />
            </div>
            <div className="flex-1">
              <h3 className={`${INK} font-bold text-lg`}>Tic Tac Toe with the computer</h3>
              <p className={`${MUTED} text-base`}>Practice while you wait.</p>
            </div>
          </button>
        )}
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Games" className={`fixed inset-0 z-[100] ${PAGE} flex flex-col`}>
      {header && (
        <div className={`flex items-center justify-between gap-3 px-4 py-3 border-b ${BORDER}`}>
          {header}
          <button type="button" aria-label="Close games" onClick={close} className={CLOSE_BTN}>
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>
      )}

      {pendingInvite && pendingTitle && (
        <div role="status" className={`flex flex-wrap items-center justify-between gap-3 border-b ${BORDER} ${SURFACE} px-4 py-3`}>
          <p className={`${INK} text-base font-bold`}>{pendingName} wants to play {pendingTitle}.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setGame(pendingInvite.gameId); setPendingInvite(null); }}
                    className={`${SMALL_BTN} bg-[var(--portal-primary)] text-white hover:bg-[var(--portal-primary-hover)]`}>
              Play
            </button>
            <button type="button" onClick={() => setPendingInvite(null)} className={`${SMALL_BTN} border ${BORDER} ${INK}`}>
              Not now
            </button>
          </div>
        </div>
      )}

      <div className="relative flex-1 overflow-hidden">
        <CallBubbles participants={participants} />
        <div className={racing ? 'h-full overflow-y-auto p-2 md:p-4 md:pr-48' : 'h-full overflow-y-auto p-4 pb-8 md:pr-48'}>{body}</div>
      </div>
    </div>
  );
}
