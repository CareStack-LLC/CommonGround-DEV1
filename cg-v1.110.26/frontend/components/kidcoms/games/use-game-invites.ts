'use client';

import { useEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';
import { fromRemote, parseGameMsg, type SharedGameId } from './game-sync';

export interface GameInvite {
  gameId: SharedGameId;
  /** Daily session id of the person who opened the game. */
  from: string;
  /** Increases with every invite, so the same game can be asked for twice. */
  id: number;
}

/**
 * Listen for "come play <game>" from the other person on the call. Call
 * pages use this to open the arcade on that game; pass the result to
 * <ArcadeMode invite={…}>. Kept outside arcade-mode.tsx so pages that load
 * the arcade lazily don't pull it into their first bundle.
 */
export function useGameInvites(call: DailyCall | null, onInvite?: (invite: GameInvite) => void): GameInvite | null {
  const [invite, setInvite] = useState<GameInvite | null>(null);
  const onInviteRef = useRef(onInvite);
  useEffect(() => {
    onInviteRef.current = onInvite;
  });

  useEffect(() => {
    if (!call) return;
    let n = 0;
    const onMsg = (ev: { data?: unknown; fromId?: string }) => {
      const m = parseGameMsg(ev?.data);
      if (!m || m.kind !== 'invite') return;
      let ps: ReturnType<DailyCall['participants']>;
      try { ps = call.participants(); } catch { return; }
      const localId = ps.local?.session_id;
      const remotes = Object.values(ps).filter((p) => !p.local).map((p) => p.session_id);
      if (!fromRemote(ev.fromId, localId, remotes)) return;
      const next: GameInvite = { gameId: m.game, from: ev.fromId!, id: Date.now() * 100 + (n++ % 100) };
      setInvite(next);
      onInviteRef.current?.(next);
    };
    call.on('app-message', onMsg);
    return () => { call.off('app-message', onMsg); };
  }, [call]);

  return invite;
}

/** Ask the other device to open this game. Best effort. */
export function sendGameInvite(call: DailyCall | null, gameId: SharedGameId) {
  try { call?.sendAppMessage({ type: 'cg-game', game: gameId, kind: 'invite' }, '*'); } catch { /* not joined */ }
}
