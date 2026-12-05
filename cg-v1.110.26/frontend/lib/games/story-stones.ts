import type { GameDef, Outcome, Player } from './types';

/**
 * Story Stones: nine picture stones lie face down. Take turns turning one
 * over and saying the next line of a story with that picture in it. The
 * story is told out loud on the call; the stones keep the order, so at the
 * end both screens show the story as a strip of pictures.
 *
 * Nothing typed is shared: the state holds only stone ids from this list,
 * so a peer can't put words on the other screen.
 */

export const STONES = [
  'rabbit', 'cat', 'dog', 'bird', 'fish', 'turtle', 'snail', 'squirrel', 'key', 'rain', 'sun', 'moon',
  'star', 'castle', 'boat', 'rocket', 'tree', 'mountain', 'crown', 'present', 'map', 'cake', 'umbrella',
  'snow', 'flower', 'wand', 'bike', 'train', 'tent', 'shell', 'egg', 'apple', 'music', 'telescope',
  'compass', 'lamp', 'anchor', 'rainbow', 'feather', 'clock', 'gem', 'drum', 'bug', 'bell', 'footprints',
] as const;
export type StoneId = (typeof STONES)[number];

export const STONE_COUNT = 9;
/** A story can end early once it has this many lines. */
export const MIN_STONES_TO_END = 3;

export interface SSState {
  /** The nine stones on the table, as indices into STONES. */
  stones: number[];
  /** Table positions in the order they were turned over. */
  order: number[];
  turn: Player;
  /** 'draw' once the story has ended (everyone finishes together). */
  outcome: Outcome;
}
export type SSMove = { kind: 'flip'; index: number } | { kind: 'end' };

function pickStones(seed: number): number[] {
  const ids = STONES.map((_, i) => i);
  let x = (seed >>> 0) || 1;
  for (let i = ids.length - 1; i > 0; i--) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, STONE_COUNT);
}

export const storyStones: GameDef<SSState, SSMove> = {
  id: 'story-stones',
  title: 'Story Stones',
  howTo: 'Take turns turning over a stone. Say the next part of the story with that picture in it.',
  init: (seed) => ({ stones: pickStones(seed), order: [], turn: 0, outcome: null }),
  turn: (s) => s.turn,
  outcome: (s) => s.outcome,
  applyMove(s, move, player) {
    if (s.outcome !== null) return null;
    if (move?.kind === 'end') {
      // Either storyteller can say "the end" once the story has a few lines.
      return s.order.length >= MIN_STONES_TO_END ? { ...s, outcome: 'draw' } : null;
    }
    if (move?.kind !== 'flip' || player !== s.turn) return null;
    const i = move.index;
    if (!Number.isInteger(i) || i < 0 || i >= s.stones.length || s.order.includes(i)) return null;
    const order = [...s.order, i];
    return { ...s, order, turn: (1 - player) as Player, outcome: order.length === s.stones.length ? 'draw' : null };
  },
};
