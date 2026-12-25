/**
 * Words FEMME maps to the codes a record can hold (M13.5 D3). Written by FEMME, English, an engineering draft: **a word of hers that is
 * not here is asked about, never guessed**, and the woman always sees the words a code came from and can change it. A model never
 * decides what her word means; it can only point at her words, and this table says what, if anything, they stand for.
 */
type Entry<T extends string> = readonly [T, RegExp];

const words = (list: string): RegExp => new RegExp(`\\b(?:${list})\\b`, 'i');

/** How strong a symptom was, in her words. The order matters: the strongest is tried first. */
export const SEVERITY: ReadonlyArray<Entry<'VERY_SEVERE' | 'SEVERE' | 'MODERATE' | 'MILD'>> = [
  ['VERY_SEVERE', words('very severe|unbearable|excruciating|agoni[sz]ing|the worst|worst (?:ever|i(?:\'ve| have) had)|can\'?t (?:bear|stand|take) it|killing me|couldn\'?t function|blinding|searing')],
  ['SEVERE', words('severe|really bad|very bad|so bad|terrible|awful|horrible|intense|strong|pounding|throbbing|really painful|very painful|a lot of pain|bad pain|crippling|debilitating')],
  ['MODERATE', words('moderate|medium|so-so|not too bad|manageable|noticeable|annoying|uncomfortable|fairly (?:bad|painful)|quite painful')],
  ['MILD', words('mild|slight|slightly|minor|a little|a bit|faint|dull|barely|light(?! bleeding)')],
];

/** How heavy bleeding was. */
export const INTENSITY: ReadonlyArray<Entry<'SPOTTING' | 'HEAVY' | 'MEDIUM' | 'LIGHT'>> = [
  ['SPOTTING', words('spotting|spots? of blood|a few drops|just drops')],
  ['HEAVY', words('heavy|very heavy|soaking|flooding|gushing|clots?|a lot of blood|bleeding a lot|through (?:a|my) (?:pad|tampon)')],
  ['LIGHT', words('light|very light|scanty|little blood|a little|slight|barely')],
  ['MEDIUM', words('medium|moderate|normal flow|regular flow|average')],
];

export const SLEEP_QUALITY: ReadonlyArray<Entry<'POOR' | 'GOOD' | 'FAIR'>> = [
  ['POOR', words('badly|poorly|terribly|awful(?:ly)?|restless(?:ly)?|barely|hardly|tossed and turned|kept waking|woke up (?:a lot|often|many times)|couldn\'?t sleep|no sleep|didn\'?t sleep|insomnia|nightmares?|disturbed|broken')],
  ['GOOD', words('well|soundly|great|deeply|like a baby|wonderfully|peacefully|good sleep|slept good|rested|refreshed')],
  ['FAIR', words('okay|ok|fine|so-so|alright|not great|average|meh')],
];

/** Which check-in a word is about. */
export const CHECK_IN_ASPECT: ReadonlyArray<Entry<'FATIGUE' | 'ENERGY' | 'STRESS' | 'MOOD'>> = [
  ['FATIGUE', words('tired|exhausted|drained|fatigue[d]?|worn out|wiped out|run down|sleepy|lethargic|no energy')],
  ['STRESS', words('stress(?:ed)?|overwhelmed|anxious|anxiety|tense|on edge|panicky|pressure')],
  ['ENERGY', words('energetic|energy|energised|energized|lively|full of beans|active')],
  ['MOOD', words('mood|sad|low|down|depressed|happy|upbeat|irritable|cranky|moody|tearful|crying|angry|emotional|cheerful|numb|hopeless|lonely|content|calm|great|good|okay')],
];

export const STRESS_LEVEL: ReadonlyArray<Entry<'HIGH' | 'MODERATE' | 'LOW'>> = [
  ['HIGH', words('high|very|extremely|a lot|really|so|through the roof|overwhelming|overwhelmed|intense')],
  ['LOW', words('low|little|slight|barely|not much|minimal|calm')],
  ['MODERATE', words('moderate|medium|some|a bit|somewhat|okay|manageable')],
];

/** The first code whose words appear in the text, or null. */
export function codeOf<T extends string>(table: ReadonlyArray<Entry<T>>, text: string): { code: T; words: string } | null {
  for (const [code, pattern] of table) {
    const match = pattern.exec(text);
    if (match) return { code, words: match[0] };
  }
  return null;
}

const NUMBER_WORDS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, an: 1, a: 1 };

/** A whole number written as digits or a number word, or null. */
export function wholeNumber(text: string): number | null {
  const digits = /\b(\d{1,3})\b/.exec(text);
  if (digits) return Number(digits[1]);
  const word = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.exec(text);
  return word ? NUMBER_WORDS[word[1].toLowerCase()] : null;
}

/** How long she slept, in minutes: "6 hours", "seven and a half hours", "an hour and a half", "45 minutes", "half an hour". Null when it is not stated plainly. */
export function minutesOf(text: string): number | null {
  const lower = text.toLowerCase();
  if (/\bhalf an? hour\b/.test(lower)) return 30;
  const hours = /\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(\s+and\s+a\s+half)?\s*(?:hours?|hrs?|h)\b(?:\s*(?:and\s*)?(\d{1,2})\s*(?:minutes?|mins?))?/.exec(lower);
  if (hours) {
    const base = /^\d/.test(hours[1]) ? Number(hours[1]) : NUMBER_WORDS[hours[1]];
    const extra = hours[2] ? 30 : hours[3] ? Number(hours[3]) : /\ban? hour and a half\b/.test(lower) ? 30 : 0;
    return Math.round(base * 60 + extra);
  }
  const minutes = /\b(\d{1,3})\s*(?:minutes?|mins?)\b/.exec(lower);
  return minutes ? Number(minutes[1]) : null;
}

/** An amount and a volume or mass unit FEMME knows, from her words. */
export function amountWithUnit(text: string): { amount: number; unit: string; words: string } | null {
  const match = /\b(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?|litres?|liters?|l|fl\.?\s*oz|oz|kgs?|kilograms?|lbs?|pounds?|mg|mcg|µg|g|iu)\b/i.exec(text);
  if (!match) return null;
  const raw = match[2].toLowerCase().replace(/[.\s]/g, '');
  // pounds before litres: "lbs" starts with an l
  const unit = /^(?:lb|pound)/.test(raw) ? 'lb' : /^k/.test(raw) ? 'kg' : /^(?:floz|oz)/.test(raw) ? 'fl oz' : /^ml$|^milli/.test(raw) ? 'mL' : /^(?:l|lit)/.test(raw) ? 'L' : raw === 'iu' ? 'IU' : raw === 'µg' ? 'mcg' : raw;
  return { amount: Number(match[1]), unit, words: match[0] };
}
