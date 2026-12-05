import { bridgeBuilder } from './bridge-builder';
import { checkers } from './checkers';
import { colourMixers } from './colour-mixers';
import { connectFour } from './connect-four';
import { dotsAndBoxes } from './dots-and-boxes';
import { memoryMatch } from './memory-match';
import { jigsaw } from './jigsaw';
import { questionJar } from './question-jar';
import { spotIt } from './spot-it';
import { storyStones } from './story-stones';
import { wordHunt } from './word-hunt';
import { ticTacToe } from './tic-tac-toe';
import type { GameDef } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GAMES: Record<string, GameDef<any, any>> = {
  [connectFour.id]: connectFour,
  [checkers.id]: checkers,
  [dotsAndBoxes.id]: dotsAndBoxes,
  [memoryMatch.id]: memoryMatch,
  [ticTacToe.id]: ticTacToe,
  [questionJar.id]: questionJar,
  [storyStones.id]: storyStones,
  [wordHunt.id]: wordHunt,
  [jigsaw.id]: jigsaw,
  [bridgeBuilder.id]: bridgeBuilder,
  [colourMixers.id]: colourMixers,
  [spotIt.id]: spotIt,
};
export type { GameDef, Player, Outcome } from './types';
