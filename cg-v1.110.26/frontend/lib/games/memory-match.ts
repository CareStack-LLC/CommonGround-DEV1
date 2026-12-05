import type { GameDef, Outcome, Player } from './types';

export const PAIRS = ['🐶', '🐱', '🦊', '🐼', '🐸', '🦁', '🐵', '🐰'];
export interface MMState { cards: string[]; matched: (Player | null)[]; open: number[]; turn: Player; outcome: Outcome; score: [number, number]; }
/** flip: turn a card face up; hide: put two non-matching cards back. */
export type MMMove = { kind: 'flip'; index: number } | { kind: 'hide' };

function shuffled(seed: number): string[] {
  const deck = [...PAIRS, ...PAIRS];
  let x = seed >>> 0 || 1;
  for (let i = deck.length - 1; i > 0; i--) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export const memoryMatch: GameDef<MMState, MMMove> = {
  id: 'memory-match',
  title: 'Memory Match',
  howTo: 'Turn over two cards. Find a matching pair to keep them and go again. Most pairs wins.',
  init: (seed) => ({ cards: shuffled(seed), matched: Array(PAIRS.length * 2).fill(null), open: [], turn: 0, outcome: null, score: [0, 0] }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  autoMove: (s) => (s.outcome === null && s.open.length === 2 ? { move: { kind: 'hide' }, player: s.turn } : null),
  applyMove(s, move, player) {
    if (s.outcome !== null || player !== s.turn) return null;
    if (move.kind === 'hide') {
      if (s.open.length !== 2) return null;
      return { ...s, open: [], turn: (1 - player) as Player };
    }
    const i = move.index;
    if (s.open.length >= 2 || i < 0 || i >= s.cards.length || s.matched[i] !== null || s.open.includes(i)) return null;
    const open = [...s.open, i];
    if (open.length < 2) return { ...s, open };
    const [a, b] = open;
    if (s.cards[a] !== s.cards[b]) return { ...s, open }; // wait for 'hide'
    const matched = s.matched.slice();
    matched[a] = matched[b] = player;
    const score = [...s.score] as [number, number];
    score[player] += 1;
    const done = matched.every((m) => m !== null);
    return {
      ...s, open: [], matched, score, turn: player,
      outcome: done ? (score[0] === score[1] ? 'draw' : score[0] > score[1] ? 0 : 1) : null,
    };
  },
};
