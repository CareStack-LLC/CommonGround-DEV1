import type { GameDef, Outcome, Player } from './types';

/**
 * Question Jar: tap the jar for a question card you both answer. A talk
 * game, so nobody wins; `turn` only says who answers first this card.
 *
 * Card rules (checked by the tests): every card is kind and easy to answer,
 * and none asks about where someone lives, who they live with, a parent or
 * family, or where they went. Those topics are off limits on calls (the
 * same list the supervised-call monitor uses).
 */

export const BANDS = ['little', 'middle', 'big'] as const;
export type Band = (typeof BANDS)[number];
export const BAND_LABELS: Record<Band, string> = { little: 'Ages 3–5', middle: 'Ages 5–8', big: 'Ages 8–12' };

export const TOPICS = ['all', 'silly', 'favourites', 'today', 'imagine'] as const;
export type Topic = (typeof TOPICS)[number];
export type CardTopic = Exclude<Topic, 'all'>;
export const TOPIC_LABELS: Record<Topic, string> = {
  all: 'Mix', silly: 'Silly', favourites: 'Favourites', today: 'Today', imagine: 'Imagine',
};

export interface Card { topic: CardTopic; bands: Band[]; text: string }

// [topic, bands (l = 3–5, m = 5–8, b = 8–12), question]
type Raw = [CardTopic, string, string];
const RAW: Raw[] = [
  // Silly
  ['silly', 'lm', 'Would you rather be a cat or a dog?'],
  ['silly', 'lm', 'What noise does a happy dinosaur make?'],
  ['silly', 'lm', 'Can you make your silliest face?'],
  ['silly', 'lm', 'What would a duck say if it could talk?'],
  ['silly', 'lmb', 'Would you rather have a pet dragon or a pet dinosaur?'],
  ['silly', 'mb', 'If your shoes could talk, what would they say?'],
  ['silly', 'lm', 'Would you rather hop like a frog or fly like a bird?'],
  ['silly', 'lm', 'What is the funniest animal?'],
  ['silly', 'lm', 'Can you sing a song in a robot voice?'],
  ['silly', 'lmb', 'What would happen if it rained jelly beans?'],
  ['silly', 'mb', 'Would you rather have spaghetti hair or marshmallow toes?'],
  ['silly', 'mb', 'What would you name a pet rock?'],
  ['silly', 'mb', 'If a banana could dance, what dance would it do?'],
  ['silly', 'lmb', 'Would you rather be as tiny as an ant or as tall as a giraffe?'],
  ['silly', 'mb', 'What is the silliest word you know?'],
  ['silly', 'l', 'Can you roar like a lion? Now squeak like a mouse!'],
  ['silly', 'lmb', 'Would you rather eat ice cream for breakfast or pancakes for dinner?'],
  ['silly', 'lm', 'What would a cow wear to a party?'],
  ['silly', 'lmb', 'If you had a tail, what would you use it for?'],
  ['silly', 'mb', 'Would you rather talk like a pirate or sing everything you say for a day?'],
  ['silly', 'mb', 'What would you do if a penguin asked to borrow your bike?'],
  ['silly', 'mb', 'Mix two animals into a new one. What is it called?'],
  ['silly', 'l', 'Would you rather bounce like a ball or float like a bubble?'],
  ['silly', 'mb', "What's the funniest joke you know?"],
  ['silly', 'mb', 'If vegetables could talk, which one would be the bossiest?'],
  ['silly', 'lm', 'Would you rather have a trunk like an elephant or ears like a bunny?'],
  ['silly', 'l', 'What sound does a sleepy monkey make?'],
  ['silly', 'b', 'If you could only walk backwards for a day, what would be the hardest part?'],
  ['silly', 'mb', 'What would be the worst flavour of ice cream?'],
  ['silly', 'mb', 'If your toothbrush had a name, what would it be?'],
  ['silly', 'lmb', 'Would you rather have a talking cat or a flying dog?'],
  ['silly', 'mb', 'What would you do if you woke up as a giant?'],
  ['silly', 'lmb', 'Make up a dance move and give it a name!'],
  ['silly', 'mb', 'If you were a sandwich, what would be inside you?'],
  ['silly', 'lm', 'Would you rather swim with dolphins or slide down a rainbow?'],
  ['silly', 'mb', 'What would aliens think of pizza?'],
  ['silly', 'mb', 'If you had to wear one hat forever, what would it look like?'],
  ['silly', 'l', 'Which is sillier: a cat in a hat or a frog on a log?'],
  ['silly', 'b', 'Would you rather have fingers as long as your legs or legs as short as your fingers?'],
  ['silly', 'l', 'Can you waddle like a penguin?'],

  // Favourites
  ['favourites', 'lm', 'What is your favourite colour?'],
  ['favourites', 'lm', 'What is your favourite animal?'],
  ['favourites', 'lmb', 'What is your favourite food?'],
  ['favourites', 'lmb', "What's your favourite song right now? Can you sing a bit?"],
  ['favourites', 'lm', 'What is your favourite toy?'],
  ['favourites', 'lmb', 'What is your favourite book or story?'],
  ['favourites', 'lmb', 'What is your favourite thing to do outside?'],
  ['favourites', 'lm', "What's your favourite snack?"],
  ['favourites', 'lmb', "What's your favourite game to play?"],
  ['favourites', 'lm', 'What is your favourite fruit?'],
  ['favourites', 'l', 'What is your favourite shape?'],
  ['favourites', 'mb', 'Spring, summer, autumn or winter: which is your favourite, and why?'],
  ['favourites', 'mb', "What's your favourite movie or show?"],
  ['favourites', 'lm', 'What is your favourite dinosaur?'],
  ['favourites', 'lmb', "What's your favourite thing to draw?"],
  ['favourites', 'mb', 'What is your favourite sound?'],
  ['favourites', 'lmb', "What's your favourite kind of weather?"],
  ['favourites', 'lm', 'What is your favourite ice cream flavour?'],
  ['favourites', 'mb', "What's your favourite word?"],
  ['favourites', 'mb', 'Who is your favourite character from a book or show?'],
  ['favourites', 'mb', "What's your favourite thing to build?"],
  ['favourites', 'mb', "What's your favourite sport or way to move?"],
  ['favourites', 'mb', "What's your favourite smell?"],
  ['favourites', 'lm', "What's your favourite vegetable? Is there one?"],
  ['favourites', 'b', "What's your favourite thing to learn about?"],
  ['favourites', 'mb', "What's your favourite superpower?"],
  ['favourites', 'lm', "What's your favourite bug or creepy-crawly?"],
  ['favourites', 'mb', "What's one thing you really like about yourself?"],
  ['favourites', 'lm', "What's your favourite way to be silly?"],
  ['favourites', 'lmb', "What's your favourite thing to do on a rainy day?"],
  ['favourites', 'lm', "What's your favourite breakfast?"],
  ['favourites', 'l', "What's your favourite number?"],
  ['favourites', 'l', "What's your favourite sea animal?"],
  ['favourites', 'b', "What's your favourite game or app, and what's good about it?"],
  ['favourites', 'mb', 'If you could only eat one food forever, what would it be?'],
  ['favourites', 'b', "What's the best present you ever gave someone?"],
  ['favourites', 'b', "What's a song that always puts you in a good mood?"],
  ['favourites', 'l', 'What is your favourite thing to splash in?'],

  // Today
  ['today', 'lmb', 'What made you smile today?'],
  ['today', 'lmb', 'What made you laugh today?'],
  ['today', 'lmb', 'What was the best part of today?'],
  ['today', 'lm', 'What did you have for lunch today?'],
  ['today', 'lm', 'Did you play a game today? Which one?'],
  ['today', 'mb', 'What is something new you learned today?'],
  ['today', 'mb', "What's one thing you did today that you're proud of?"],
  ['today', 'lmb', 'If today was a colour, what colour would it be?'],
  ['today', 'mb', 'If today was an animal, what animal would it be?'],
  ['today', 'b', 'What was the trickiest part of today?'],
  ['today', 'lm', 'Did you see anything funny today?'],
  ['today', 'l', 'What did you see outside today?'],
  ['today', 'mb', 'What song was stuck in your head today?'],
  ['today', 'mb', 'Did you help someone today? How?'],
  ['today', 'mb', 'Did someone help you today?'],
  ['today', 'mb', 'What are you looking forward to tomorrow?'],
  ['today', 'lm', 'What was the yummiest thing you ate today?'],
  ['today', 'b', 'Give today a score from 1 to 10. Why that number?'],
  ['today', 'mb', "What's one kind thing you saw today?"],
  ['today', 'lm', 'Did you build, draw or make something today?'],
  ['today', 'l', 'What was the loudest thing you heard today?'],
  ['today', 'lm', 'How did you move your body today? Running? Jumping?'],
  ['today', 'b', 'What did you wonder about today?'],
  ['today', 'b', 'If today was a chapter in a book, what would it be called?'],
  ['today', 'mb', 'What surprised you today?'],
  ['today', 'l', 'What was the weather like today?'],
  ['today', 'lmb', 'Did you read or hear a story today? What was it about?'],
  ['today', 'mb', "What's one thing you want to remember about today?"],
  ['today', 'lmb', 'How are you feeling right now: happy, sleepy, silly or something else?'],
  ['today', 'mb', 'What was something hard you kept trying at?'],
  ['today', 'b', 'What made you think today?'],
  ['today', 'l', 'Did you see an animal today? What was it?'],

  // Imagine
  ['imagine', 'lmb', 'If you could fly, where would you go first?'],
  ['imagine', 'lmb', 'If you could talk to animals, which one would you talk to?'],
  ['imagine', 'lm', 'If you had a magic wand, what would you make?'],
  ['imagine', 'lmb', 'If you could have dinner with any animal, which one would you pick?'],
  ['imagine', 'lmb', 'If you built a treehouse, what would be inside?'],
  ['imagine', 'mb', 'If you had a robot, what job would it do?'],
  ['imagine', 'lmb', 'If you could be any animal for a day, which one?'],
  ['imagine', 'mb', 'If you could shrink down tiny, where would you explore?'],
  ['imagine', 'mb', 'Imagine a new planet. What creatures are on it?'],
  ['imagine', 'lmb', 'If you could invent a new ice cream flavour, what would it be?'],
  ['imagine', 'lm', 'If you had a dragon, what would you name it?'],
  ['imagine', 'mb', 'If you were in charge of the world for a day, what rule would you make?'],
  ['imagine', 'lmb', 'If you could visit the moon, what would you bring?'],
  ['imagine', 'mb', 'If you lived under the sea, what would your den look like?'],
  ['imagine', 'lm', 'If toys came alive at night, what would they do?'],
  ['imagine', 'mb', 'If you could be a character in any story, who would you be?'],
  ['imagine', 'lmb', 'If you had a superpower, what would it be?'],
  ['imagine', 'lmb', 'If it could snow anything, what would fall from the sky?'],
  ['imagine', 'lm', 'Imagine a castle in the clouds. What is inside?'],
  ['imagine', 'b', 'If you could time travel, would you go to the past or the future?'],
  ['imagine', 'mb', 'If you could invent a machine, what would it do?'],
  ['imagine', 'mb', 'If you could talk to a tree, what would you ask it?'],
  ['imagine', 'mb', 'If you opened a shop, what would you sell?'],
  ['imagine', 'b', 'If you could make a new holiday, what would people do on it?'],
  ['imagine', 'lm', 'If you could ride any animal, which one would it be?'],
  ['imagine', 'l', 'If you had a rocket, where would it take you?'],
  ['imagine', 'mb', 'Imagine your shadow came alive. What would it do?'],
  ['imagine', 'lmb', 'If you could design a playground, what would it have?'],
  ['imagine', 'mb', 'If you could swap places with a pet for a day, which pet?'],
  ['imagine', 'b', 'If you wrote a book, what would it be about?'],
  ['imagine', 'lmb', 'If you could grow anything in a garden, what would you grow?'],
  ['imagine', 'mb', 'If you found a magic door, what would be behind it?'],
  ['imagine', 'b', 'If you could be amazing at one thing, what would it be?'],
  ['imagine', 'lm', 'If clouds were made of something else, what would they be?'],
  ['imagine', 'mb', 'Imagine a brand-new colour. What would you call it?'],
  ['imagine', 'mb', 'What job would you like to try when you grow up?'],
  ['imagine', 'lm', 'If you met a friendly monster, what game would you play together?'],
  ['imagine', 'b', 'If you made up a sport, how would people play it?'],
  ['imagine', 'b', 'If animals could vote, which animal would win an election?'],
];

const BAND_CODE: Record<string, Band> = { l: 'little', m: 'middle', b: 'big' };
export const CARDS: readonly Card[] = Object.freeze(
  RAW.map(([topic, bands, text]) => Object.freeze({ topic, bands: bands.split('').map((c) => BAND_CODE[c]), text })),
);

/** Card ids for a band and topic, in a shuffled order that only depends on `seed`. */
export function deckFor(band: Band, topic: Topic, seed: number): number[] {
  const ids: number[] = [];
  CARDS.forEach((c, i) => { if (c.bands.includes(band) && (topic === 'all' || c.topic === topic)) ids.push(i); });
  let x = (seed >>> 0) || 1;
  for (let i = ids.length - 1; i > 0; i--) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export interface QJState {
  band: Band;
  topic: Topic;
  seed: number;
  /** Cards drawn since the band or topic last changed. */
  n: number;
  /** The card on the table (an index into CARDS), or null before the first draw. */
  card: number | null;
  /** Who answers this card first. */
  turn: Player;
  outcome: Outcome;
}
export type QJMove = { kind: 'draw' } | { kind: 'band'; band: Band } | { kind: 'topic'; topic: Topic };

export const questionJar: GameDef<QJState, QJMove> = {
  id: 'question-jar',
  title: 'Question Jar',
  howTo: 'Tap the jar for a question. You both answer it, then pick another.',
  init: (seed) => ({ band: 'middle', topic: 'all', seed: seed >>> 0, n: 0, card: null, turn: 0, outcome: null }),
  turn: (s) => s.turn,
  outcome: () => null,
  // Either person can draw or change the level: it is a talk game, not a race.
  applyMove(s, move) {
    switch (move?.kind) {
      case 'draw': {
        const deck = deckFor(s.band, s.topic, s.seed);
        if (deck.length === 0) return null;
        // A fresh shuffle each time round the deck.
        const round = Math.floor(s.n / deck.length);
        const order = round === 0 ? deck : deckFor(s.band, s.topic, s.seed + round);
        let card = order[s.n % deck.length];
        // Never the same card twice in a row (end of one round, start of the next).
        let n = s.n + 1;
        if (card === s.card && deck.length > 1) { card = order[n % deck.length]; n += 1; }
        // The first card goes to player 0; after that, who answers first alternates.
        const turn = (s.card === null ? 0 : 1 - s.turn) as Player;
        return { ...s, n, card, turn };
      }
      case 'band':
        if (!(BANDS as readonly string[]).includes(move.band) || move.band === s.band) return null;
        return { ...s, band: move.band, n: 0 };
      case 'topic':
        if (!(TOPICS as readonly string[]).includes(move.topic) || move.topic === s.topic) return null;
        return { ...s, topic: move.topic, n: 0 };
      default:
        return null;
    }
  },
};
