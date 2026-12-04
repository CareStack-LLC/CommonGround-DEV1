/**
 * Phrases the child's own device listens for during a call (child wellbeing
 * signal). Matching happens on the device; only the CATEGORY is ever sent.
 *
 * Keep the list short and specific: a match tells both parents, so ordinary
 * play ("help me build this", "I'm scared of the dark") will sometimes match.
 * The parent copy says "it may be nothing" for that reason.
 *
 * i18n: add a language by adding a key (BCP 47 primary tag). Phrases are
 * written lower-case, without punctuation; the matcher normalises speech the
 * same way. Categories must match the backend (aria_family.WellbeingCategory).
 */

export type WellbeingCategory = 'distress' | 'hurt' | 'secrecy' | 'help';

export const WELLBEING_PHRASES: Record<string, Record<WellbeingCategory, string[]>> = {
  en: {
    distress: ["i'm scared", 'i am scared', "i'm frightened", 'i am frightened', "i'm really scared"],
    hurt: [
      'he hurt me', 'she hurt me', 'they hurt me', 'you hurt me',
      'he hit me', 'she hit me', 'they hit me',
    ],
    secrecy: [
      "don't tell mom", "don't tell mum", "don't tell dad", "don't tell my mom",
      "don't tell my mum", "don't tell my dad", 'keep it a secret', 'our secret',
      'do not tell mom', 'do not tell dad',
    ],
    help: ['help me', 'come get me', 'come and get me', 'pick me up', 'i want to go home'],
  },
};

const LANG_SPEECH_TAG: Record<string, string> = { en: 'en-US' };

/** The phrase language for a browser locale, falling back to English. */
export function phraseLanguage(locale: string | undefined | null): string {
  const primary = (locale || 'en').toLowerCase().split('-')[0];
  return WELLBEING_PHRASES[primary] ? primary : 'en';
}

export function speechTag(lang: string): string {
  return LANG_SPEECH_TAG[lang] || 'en-US';
}

/** Lower-case, straight apostrophes, letters/digits/apostrophes and single spaces. */
export function normalise(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

/** Categories whose phrases appear (as whole words) in the text. */
export function matchCategories(text: string, lang = 'en'): WellbeingCategory[] {
  const phrases = WELLBEING_PHRASES[lang] || WELLBEING_PHRASES.en;
  const said = normalise(text);
  return (Object.keys(phrases) as WellbeingCategory[]).filter((cat) =>
    phrases[cat].some((p) => said.includes(` ${normalise(p).trim()} `)),
  );
}
