'use client';

/**
 * Boards for the two talk games (Question Jar, Story Stones). They render
 * inside <SharedGame>, which handles sync, roles and leaving. Everything
 * shown comes from our own lists (CARDS, STONES), looked up by the ids in
 * the synced state; a peer can't put text on this screen.
 */

import { useEffect, useState } from 'react';
import {
  Anchor, Apple, Bell, Bike, Bird, BookOpen, Bug, Cake, Castle, Cat, Clock, CloudRain, Compass, Crown, Dog, Drum,
  Egg, Feather, Fish, Flower2, Footprints, Gem, Gift, Heart, Lamp, Laugh, Map as MapIcon, Moon, Mountain, Music,
  Rabbit, Rainbow, Rocket, Sailboat, Shell, Shuffle, Snail, Snowflake, Sparkles, Squirrel, Star, Sun, Telescope,
  Tent, TrainFront, TreePine, Turtle, Umbrella, WandSparkles, Key, type LucideIcon,
} from 'lucide-react';
import type { Player } from '@/lib/games';
import {
  BANDS, BAND_LABELS, CARDS, TOPICS, TOPIC_LABELS, type QJState, type Topic,
} from '@/lib/games/question-jar';
import { MIN_STONES_TO_END, STONES, type SSState, type StoneId } from '@/lib/games/story-stones';

type Play = (m: Record<string, unknown>) => void;
type Names = [string, string];

const INK = 'text-[var(--portal-text-heading,var(--foreground))]';
const MUTED = 'text-[var(--portal-muted,var(--muted-foreground))]';
const SURFACE = 'bg-[var(--portal-surface,var(--card))]';
const BORDER = 'border-[var(--portal-border,var(--border))]';
const RING = 'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-primary)]';
const CHIP = `inline-flex min-h-12 items-center gap-2 rounded-2xl border-2 px-4 text-base font-bold ${RING}`;
const CHIP_ON = 'border-[var(--portal-primary)] bg-[var(--portal-primary)] text-white';
const CHIP_OFF = `${BORDER} ${SURFACE} ${INK} hover:bg-[var(--portal-surface-hover,var(--muted))]`;

// ── Question Jar ─────────────────────────────────────────────────────────

const TOPIC_ICONS: Record<Topic, LucideIcon> = {
  all: Shuffle, silly: Laugh, favourites: Heart, today: Sun, imagine: Sparkles,
};

/** A glass jar with folded question slips; decoration only. */
function JarArt() {
  return (
    <svg viewBox="0 0 120 140" className="h-36 w-32" aria-hidden="true">
      <rect x="34" y="6" width="52" height="16" rx="5" className="fill-cg-amber-bright" />
      <path d="M30 26h60c6 0 10 4 10 10v8c8 8 12 18 12 30v44c0 9-7 16-16 16H24c-9 0-16-7-16-16V74c0-12 4-22 12-30v-8c0-6 4-10 10-10z"
            className="fill-white stroke-cg-slate" strokeWidth="4" />
      <g className="stroke-cg-slate" strokeWidth="2">
        <rect x="24" y="92" width="26" height="16" rx="3" transform="rotate(-12 37 100)" className="fill-cg-sage-bright" />
        <rect x="52" y="98" width="26" height="16" rx="3" transform="rotate(8 65 106)" className="fill-cg-amber-bright" />
        <rect x="74" y="86" width="24" height="15" rx="3" transform="rotate(-6 86 93)" className="fill-cg-slate-tint" />
        <rect x="38" y="72" width="24" height="15" rx="3" transform="rotate(14 50 80)" className="fill-cg-amber-bright" />
        <rect x="62" y="66" width="24" height="15" rx="3" transform="rotate(-16 74 73)" className="fill-cg-sage-bright" />
      </g>
    </svg>
  );
}

export function QuestionJarBoard({ s, me, play, names }: { s: QJState; me: Player | null; play: Play; names: Names }) {
  const can = me !== null;
  const card = s.card !== null ? CARDS[s.card] : undefined;
  const firstName = s.turn === me ? 'You' : names[s.turn];
  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {card ? (
          <figure className={`rounded-3xl border-2 border-[var(--portal-primary)] ${SURFACE} p-5 text-center`}>
            <p className={`flex items-center justify-center gap-2 text-sm font-bold uppercase tracking-wide ${MUTED}`}>
              {(() => { const Icon = TOPIC_ICONS[card.topic]; return <Icon className="h-4 w-4" aria-hidden="true" />; })()}
              {TOPIC_LABELS[card.topic]}
            </p>
            <blockquote className={`mt-2 text-2xl font-bold leading-snug ${INK}`} style={{ fontFamily: 'var(--font-kid-heading)' }}>
              {card.text}
            </blockquote>
            <figcaption className={`mt-3 text-base ${MUTED}`}>
              {firstName === 'You' ? 'You answer first' : `${firstName} answers first`}, then swap.
            </figcaption>
          </figure>
        ) : (
          <p className={`text-center text-lg ${MUTED}`}>
            Tap the jar. You both answer the question, then pick another.
          </p>
        )}
      </div>
      <div className="flex justify-center">
        <button type="button" disabled={!can} onClick={() => play({ kind: 'draw' })}
                className={`flex flex-col items-center rounded-3xl px-6 pb-3 pt-2 ${INK} hover:bg-[var(--portal-surface-hover,var(--muted))] motion-safe:transition-transform motion-safe:active:scale-95 ${RING}`}>
          <JarArt />
          <span className="text-lg font-bold">{card ? 'Pick another question' : 'Pick a question'}</span>
        </button>
      </div>

      <section aria-label="Change the questions" className="space-y-2 pt-2">
        <div role="group" aria-label="Level" className="flex flex-wrap justify-center gap-2">
          {BANDS.map((b) => (
            <button key={b} type="button" disabled={!can} aria-pressed={s.band === b}
                    onClick={() => play({ kind: 'band', band: b })}
                    className={`${CHIP} ${s.band === b ? CHIP_ON : CHIP_OFF}`}>
              {BAND_LABELS[b]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Kind of question" className="flex flex-wrap justify-center gap-2">
          {TOPICS.map((t) => {
            const Icon = TOPIC_ICONS[t];
            return (
              <button key={t} type="button" disabled={!can} aria-pressed={s.topic === t}
                      onClick={() => play({ kind: 'topic', topic: t })}
                      className={`${CHIP} ${s.topic === t ? CHIP_ON : CHIP_OFF}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
                {TOPIC_LABELS[t]}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ── Story Stones ─────────────────────────────────────────────────────────

const STONE_ART: Record<StoneId, { icon: LucideIcon; name: string }> = {
  rabbit: { icon: Rabbit, name: 'rabbit' }, cat: { icon: Cat, name: 'cat' }, dog: { icon: Dog, name: 'dog' },
  bird: { icon: Bird, name: 'bird' }, fish: { icon: Fish, name: 'fish' }, turtle: { icon: Turtle, name: 'turtle' },
  snail: { icon: Snail, name: 'snail' }, squirrel: { icon: Squirrel, name: 'squirrel' }, key: { icon: Key, name: 'key' },
  rain: { icon: CloudRain, name: 'rain cloud' }, sun: { icon: Sun, name: 'sun' }, moon: { icon: Moon, name: 'moon' },
  star: { icon: Star, name: 'star' }, castle: { icon: Castle, name: 'castle' }, boat: { icon: Sailboat, name: 'boat' },
  rocket: { icon: Rocket, name: 'rocket' }, tree: { icon: TreePine, name: 'tree' },
  mountain: { icon: Mountain, name: 'mountain' }, crown: { icon: Crown, name: 'crown' },
  present: { icon: Gift, name: 'present' }, map: { icon: MapIcon, name: 'map' }, cake: { icon: Cake, name: 'cake' },
  umbrella: { icon: Umbrella, name: 'umbrella' }, snow: { icon: Snowflake, name: 'snowflake' },
  flower: { icon: Flower2, name: 'flower' }, wand: { icon: WandSparkles, name: 'magic wand' },
  bike: { icon: Bike, name: 'bike' }, train: { icon: TrainFront, name: 'train' }, tent: { icon: Tent, name: 'tent' },
  shell: { icon: Shell, name: 'shell' }, egg: { icon: Egg, name: 'egg' }, apple: { icon: Apple, name: 'apple' },
  music: { icon: Music, name: 'song' }, telescope: { icon: Telescope, name: 'telescope' },
  compass: { icon: Compass, name: 'compass' }, lamp: { icon: Lamp, name: 'lamp' }, anchor: { icon: Anchor, name: 'anchor' },
  rainbow: { icon: Rainbow, name: 'rainbow' }, feather: { icon: Feather, name: 'feather' },
  clock: { icon: Clock, name: 'clock' }, gem: { icon: Gem, name: 'jewel' }, drum: { icon: Drum, name: 'drum' },
  bug: { icon: Bug, name: 'bug' }, bell: { icon: Bell, name: 'bell' }, footprints: { icon: Footprints, name: 'footprints' },
};

/** Look up a stone from a synced id; unknown ids render as a plain stone. */
function art(stoneId: number) {
  const id = STONES[stoneId];
  return id ? STONE_ART[id] : { icon: Sparkles, name: 'stone' };
}

const MIDDLE_STARTERS = ['Then…', 'Suddenly…', 'After that…', 'But then…', 'Next…'];
/** Story words for each line, so younger children know how to begin. */
export function starterFor(position: number, total: number): string {
  if (position === 0) return 'Once upon a time…';
  if (position === total - 1) return 'And in the end…';
  return MIDDLE_STARTERS[(position - 1) % MIDDLE_STARTERS.length];
}

function StoryStrip({ s, current }: { s: SSState; current: number | null }) {
  if (s.order.length === 0) return null;
  return (
    <ol aria-label="The story so far" className="flex flex-wrap justify-center gap-2">
      {s.order.map((pos, i) => {
        const { icon: Icon, name } = art(s.stones[pos]);
        const on = current === i;
        return (
          <li key={pos} aria-current={on ? 'step' : undefined}
              className={`flex w-20 flex-col items-center rounded-2xl border-2 p-1.5 ${on ? 'border-[var(--portal-primary)] bg-[var(--portal-surface-hover,var(--muted))]' : `${BORDER} ${SURFACE}`}`}>
            <Icon className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden="true" />
            <span className={`mt-0.5 text-xs font-semibold leading-tight ${INK}`}>{i + 1}. {name}</span>
          </li>
        );
      })}
    </ol>
  );
}

const RETELL_MS = 4000;

export function StoryStonesBoard({ s, me, play, names }: { s: SSState; me: Player | null; play: Play; names: Names }) {
  const done = s.outcome !== null;
  const can = !done && me !== null && s.turn === me;
  const lastPos = s.order.length ? s.order[s.order.length - 1] : null;
  const lastBy = (1 - s.turn) as Player; // the player who turned the last stone
  const last = lastPos !== null ? art(s.stones[lastPos]) : null;

  // "Tell it again": step a highlight along the finished story, on this device only.
  const [retell, setRetell] = useState<number | null>(null);
  useEffect(() => {
    if (retell === null) return;
    const t = window.setTimeout(() => setRetell(retell + 1 < s.order.length ? retell + 1 : null), RETELL_MS);
    return () => window.clearTimeout(t);
  }, [retell, s.order.length]);

  let status: string;
  if (done) status = 'The end! What a story.';
  else if (s.order.length === 0) status = s.turn === me ? 'You start the story. Turn over a stone.' : `${names[s.turn]} starts the story…`;
  else status = s.turn === me ? 'Your turn. Turn over a stone.' : `${names[s.turn]}'s turn…`;

  return (
    <div className="space-y-5">
      <p role="status" aria-live="polite" className={`text-center text-xl font-bold ${INK}`}>{status}</p>

      {!done && last && (
        <div className={`flex items-center gap-4 rounded-3xl border-2 border-[var(--portal-primary)] ${SURFACE} p-4`}>
          <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-cg-sand">
            <last.icon className="h-12 w-12 text-[var(--portal-primary)]" aria-hidden="true" />
          </span>
          <p className={`text-lg ${INK}`}>
            <span className="font-bold">{lastBy === me ? 'You' : names[lastBy]} turned over the {last.name}.</span>{' '}
            <span className="font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>
              “{starterFor(s.order.length - 1, s.stones.length)}”
            </span>{' '}
            Say a line with the {last.name} in it.
          </p>
        </div>
      )}

      {done ? (
        <div className="space-y-4 text-center">
          <StoryStrip s={s} current={retell} />
          <p className={`text-base ${MUTED}`}>Tell the whole story again together, one picture at a time.</p>
          <button type="button" onClick={() => setRetell(retell === null ? 0 : null)}
                  className={`${CHIP} ${CHIP_OFF} mx-auto`}>
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            {retell === null ? 'Tell it again' : 'Stop'}
          </button>
        </div>
      ) : (
        <>
          <div className="mx-auto grid max-w-sm grid-cols-3 gap-3">
            {s.stones.map((stoneId, pos) => {
              const turned = s.order.indexOf(pos);
              if (turned >= 0) {
                const { icon: Icon, name } = art(stoneId);
                return (
                  <div key={pos} className={`flex aspect-square flex-col items-center justify-center rounded-[40%] border-2 ${BORDER} ${SURFACE}`}>
                    <Icon className="h-10 w-10 text-[var(--portal-primary)]" aria-hidden="true" />
                    <span className={`text-sm font-semibold ${INK}`}>{turned + 1}. {name}</span>
                  </div>
                );
              }
              return (
                <button key={pos} type="button" disabled={!can} onClick={() => play({ kind: 'flip', index: pos })}
                        aria-label={`Stone ${pos + 1}, face down`}
                        className={`aspect-square rounded-[40%] border-4 border-cg-slate/30 bg-cg-slate/70 shadow-[inset_0_-6px_0_rgba(0,0,0,0.12)] hover:bg-cg-slate/80 disabled:cursor-default ${can ? 'motion-safe:hover:-translate-y-0.5 motion-safe:transition-transform' : ''} ${RING}`} />
              );
            })}
          </div>
          <StoryStrip s={s} current={null} />
          {me !== null && s.order.length >= MIN_STONES_TO_END && (
            <div className="text-center">
              <button type="button" onClick={() => play({ kind: 'end' })} className={`${CHIP} ${CHIP_OFF}`}>
                Say “The end”
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
