import type { Vocabulary } from '../vocabularies/vocabulary.types.js';
import { HEAD_AREAS, MIGRAINE_TRIGGERS, WEATHER_WORDS } from '../migraine/migraine-lists.js';
import { PAIN_FEELS } from '../pain/pain-lists.js';
import { BODY_AREAS } from '../pcos/pcos-lists.js';
import { codeOf } from './ai-log-lexicon.js';

/**
 * What she says about a symptom beyond its name (M13.10 wave 1): what came with a headache, how a pain felt, where on her body skin or hair
 * is affected, and a PMDD day in her own words. FEMME's code reads them, from her words only, with the vocabularies the forms use; a word
 * these do not know is not read. **None of it is ever asked for**, and the three most private (pain during sex, opening the bowels, passing
 * urine) are recorded only when she says them. A "trigger" is only what she says she thinks may have played a part, never a cause.
 */
export type DetailGroup = 'MIGRAINE' | 'PAIN' | 'SKIN_HAIR';

/** The code of the vocabulary term a symptom's name stands for, when it has details in the app. */
const TERMS: Array<[RegExp, string, DetailGroup]> = [
  [/^(?:headaches?|migraines?)$/i, 'HEADACHE', 'MIGRAINE'],
  [/^(?:cramps?|cramping)$/i, 'CRAMPS', 'PAIN'],
  [/^pelvic pain$/i, 'PELVIC_PAIN', 'PAIN'],
  [/^acne$/i, 'ACNE', 'SKIN_HAIR'],
  [/^hair loss$/i, 'HAIR_LOSS', 'SKIN_HAIR'],
  [/^hair growth$/i, 'HAIR_GROWTH', 'SKIN_HAIR'],
];

export function detailTerm(name: string): { termCode: string; group: DetailGroup } | null {
  const hit = TERMS.find(([pattern]) => pattern.test(name.trim()));
  return hit ? { termCode: hit[1], group: hit[2] } : null;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The codes of a vocabulary whose label or synonym she wrote, with the words. */
export function vocabCodes(vocabulary: Vocabulary, text: string, extra: Record<string, string[]> = {}): { codes: string[]; words: string[]; span: string } {
  const codes: string[] = [];
  const words: string[] = [];
  let first = Infinity;
  let last = -1;
  for (const term of vocabulary.terms) {
    const names = [term.display, ...(term.synonyms ?? []), ...(extra[term.code] ?? [])];
    for (const name of names) {
      const match = new RegExp(`\\b${escape(name.toLowerCase()).replace(/\s+/g, '\\s+')}\\b`, 'i').exec(text);
      if (match) {
        if (!codes.includes(term.code)) {
          codes.push(term.code);
          words.push(match[0]);
          first = Math.min(first, match.index);
          last = Math.max(last, match.index + match[0].length);
        }
        break;
      }
    }
  }
  // the words she wrote that these came from, as she wrote them: from the first to the last
  return { codes, words, span: last >= 0 ? text.slice(first, last) : '' };
}

const clauseOf = (text: string, pattern: RegExp): string => {
  const match = pattern.exec(text);
  if (!match) return '';
  const before = Math.max(text.lastIndexOf(',', match.index), text.lastIndexOf(';', match.index), text.lastIndexOf('.', match.index));
  const after = [text.indexOf(',', match.index), text.indexOf(';', match.index), text.indexOf('.', match.index)].filter((position) => position >= 0);
  return text.slice(before + 1, after.length > 0 ? Math.min(...after) : text.length);
};

export interface DetailReading {
  fields: Record<string, boolean | string | string[]>;
  quotes: Record<string, string>;
}

/** Migraine details: what came with it. A yes or a no only when she says it. */
export function readMigraineDetails(text: string): DetailReading {
  const fields: DetailReading['fields'] = {};
  const quotes: DetailReading['quotes'] = {};
  const set = (name: string, value: boolean | string | string[], words: string) => {
    fields[name] = value;
    quotes[name] = words;
  };
  const nausea = /\b(?:no|without|not)\s+(?:any\s+)?(?:nausea|nauseous|feeling sick)\b/i.exec(text);
  const nauseaYes = /\bnaus(?:ea|eous|eated)\b|\bfeel(?:ing)?\s+(?:so |really |very |quite |a bit )?sick\b|\bqueasy\b/i.exec(text);
  if (nausea) set('nausea', false, nausea[0]);
  else if (nauseaYes) set('nausea', true, nauseaYes[0]);
  const light = /\b(?:sensitiv\w*\s+to\s+(?:the\s+)?light|light\s+(?:hurts|bothers me|is too bright)|bright\s+lights?\s+(?:hurt|bother)\w*|photophobi\w*|can'?t\s+stand\s+(?:the\s+)?(?:light|bright))\b/i.exec(text);
  if (light) set('lightSensitivity', !/\bnot\b/i.test(light[0]), light[0]);
  const sound = /\b(?:sensitiv\w*\s+to\s+(?:the\s+)?(?:sound|noise)|(?:sound|noise)s?\s+(?:hurts?|bothers? me)|loud\s+noises?\s+(?:hurt|bother)\w*|can'?t\s+stand\s+(?:the\s+)?(?:noise|sound))\b/i.exec(text);
  if (sound) set('soundSensitivity', true, sound[0]);
  const areas = vocabCodes(HEAD_AREAS, text, { LEFT_SIDE: ['left'], RIGHT_SIDE: ['right'], BOTH_SIDES: ['both sides'], BACK: ['back of my head', 'back of the head'], AROUND_EYE: ['behind my eye', 'behind my left eye', 'behind my right eye', 'around my eye', 'behind one eye'] });
  if (areas.codes.length > 0) set('headAreas', areas.codes, areas.span);
  // a trigger is what she says she thinks may have played a part: it needs her own cue word in the same clause
  const cue = /\b(?:because of|after|triggered by|trigger(?:s|ed)?|think\s+it(?:'s| is| was)|probably|maybe|might be|due to|from)\b/i;
  const triggerClause = clauseOf(text, cue);
  if (cue.test(text)) {
    const triggers = vocabCodes(MIGRAINE_TRIGGERS, triggerClause || text, { PERIOD: ['my period', 'hormones', 'hormonal'], STRESS: ['stressed', 'stressful', 'work pressure'], POOR_SLEEP: ['no sleep', 'bad sleep', 'lack of sleep', 'not enough sleep', 'slept badly'], MISSED_MEAL: ['skipped breakfast', 'skipped lunch', 'missed lunch', 'missed breakfast', 'didn\'t eat'], CAFFEINE: ['too much coffee', 'tea'], LITTLE_EXERCISE: ['no exercise'] });
    if (triggers.codes.length > 0) set('triggers', triggers.codes, triggers.span);
  }
  if (/\bweather\b|\bhumid(?:ity)?\b|\bstorm(?:y)?\b|\bheat\s*wave\b|\bcold\s+snap\b|\bsudden\s+change\b/i.test(text)) {
    const weather = vocabCodes(WEATHER_WORDS, text, { HUMID: ['humidity'], HOT: ['heat wave', 'heatwave', 'boiling'], COLD: ['cold snap', 'freezing'], SUDDEN_CHANGE: ['weather changed', 'weather change'] });
    if (weather.codes.length > 0) set('weather', weather.codes, weather.span);
  }
  return { fields, quotes };
}

const IMPACT: Array<[RegExp, string]> = [
  [/\b(?:stopped|stops|stop|prevented|kept|keeps)\s+me\s+(?:from\s+)?(?:working|doing|going|moving|walking|sleeping|functioning)\b|\bcouldn'?t\s+(?:work|function|get out of bed|do anything|go to work)\b|\bhad to (?:stop|leave|go home|stay in bed)\b|\bbed[\s-]?bound\b/i, 'STOPPED_ME'],
  [/\b(?:really|badly|seriously|a lot)\s+(?:affected|disrupted|ruined)\s+my\s+(?:day|work|life)\b|\baffected my (?:day|work) a lot\b|\bruined my day\b/i, 'A_LOT'],
  [/\b(?:slowed me down|affected my (?:day|work) a (?:bit|little)|a bit disruptive|bothered me a bit)\b/i, 'SOME'],
  [/\bdidn'?t (?:really )?(?:affect|stop|bother) (?:my|me)\b|\bno (?:effect|impact) on my day\b/i, 'NONE'],
];

/** Pain details: how it felt, what it did to her day, and the private three only when she says them. */
export function readPainDetails(text: string): DetailReading {
  const fields: DetailReading['fields'] = {};
  const quotes: DetailReading['quotes'] = {};
  const feels = vocabCodes(PAIN_FEELS, text, { STABBING: ['stabbing', 'shooting', 'sharp'], DULL: ['dull', 'aching', 'achy'], BURNING: ['burning'], PRESSURE: ['pressure', 'heavy', 'heaviness', 'dragging', 'bearing down'], CRAMPING: ['cramping', 'cramp-like', 'crampy'] });
  if (feels.codes.length > 0) {
    fields.painFeels = feels.codes;
    quotes.painFeels = feels.span;
  }
  const impact = IMPACT.find(([pattern]) => pattern.test(text));
  if (impact) {
    fields.dailyImpact = impact[1];
    quotes.dailyImpact = impact[0].exec(text)![0];
  }
  const sex = /\b(?:pain(?:ful)?|hurts?|hurting|sore)\s+(?:during|with|when|while)\s+(?:sex|intercourse|having sex|making love)\b|\bpainful\s+(?:sex|intercourse)\b/i.exec(text);
  if (sex) {
    fields.duringSex = true;
    quotes.duringSex = sex[0];
  }
  const bowels = /\b(?:pain(?:ful)?|hurts?|hurting)\s+(?:when|while|during|on|with)\s+(?:opening my bowels|going to the toilet|a bowel movement|bowel movements|passing stool|doing a poo|pooing)\b|\bpainful\s+(?:bowel movements|poo)\b/i.exec(text);
  if (bowels) {
    fields.openingBowels = true;
    quotes.openingBowels = bowels[0];
  }
  const urine = /\b(?:pain(?:ful)?|hurts?|hurting|burns?)\s+(?:when|while|during|on|with)\s+(?:passing urine|urinating|peeing|pee|going for a wee)\b|\bpainful\s+(?:urination|peeing)\b/i.exec(text);
  if (urine) {
    fields.passingUrine = true;
    quotes.passingUrine = urine[0];
  }
  return { fields, quotes };
}

/** Where on her body acne, hair loss or hair growth is. */
export function readSkinHairAreas(text: string): DetailReading {
  const areas = vocabCodes(BODY_AREAS, text, { SCALP: ['scalp', 'hairline', 'head'], CHIN: ['chin', 'jaw', 'jawline'], UPPER_LIP: ['upper lip', 'moustache'], FACE: ['face', 'cheeks', 'forehead'], LOWER_BACK: ['lower back'], UPPER_BACK: ['upper back'], LOWER_ABDOMEN: ['lower tummy', 'lower abdomen'], UPPER_ABDOMEN: ['upper abdomen', 'stomach'] });
  return areas.codes.length > 0 ? { fields: { skinAreas: areas.codes }, quotes: { skinAreas: areas.span } } : { fields: {}, quotes: {} };
}

/** How a PMDD item was, in her words. */
const LEVELS: Array<[string, RegExp]> = [
  ['SEVERE', /\b(?:severe(?:ly)?|extreme(?:ly)?|unbearable|awful|terrible|horrible|worst|very bad|really bad|completely)\b/i],
  ['QUITE_A_LOT', /\b(?:quite a lot|a lot|very|really|so much|badly|pretty bad|strong(?:ly)?|intense(?:ly)?)\b/i],
  ['A_LITTLE', /\b(?:a little|a bit|slightly|somewhat|mild(?:ly)?|bit of|little)\b/i],
  ['NONE', /\b(?:none|not at all|no\b|not|fine|normal|nothing)\b/i],
];
export const levelWords = (text: string): { code: string; words: string } | null => {
  const hits = LEVELS.flatMap(([code, pattern]) => {
    const match = pattern.exec(text);
    return match ? [{ code, words: match[0] }] : [];
  });
  // "not very anxious" says something else than "very anxious" and than "not anxious": it is not read, it is asked
  if (hits.length === 0 || (hits.length > 1 && hits.some((hit) => hit.code === 'NONE'))) return null;
  return hits[0];
};

const ITEM_WORDS: Array<[string, RegExp]> = [
  ['irritability', /\birritab(?:le|ility)\b|\bsnappy\b|\bshort[- ]tempered\b|\bangry\b|\bon edge\b/i],
  ['anxiety', /\banxi(?:ous|ety)\b|\bnervous\b|\bpanicky\b|\bworried\b/i],
  ['lowMood', /\blow mood\b|\bfeeling low\b|\bdepress(?:ed|ion)\b|\bsad(?:ness)?\b|\bdown\b|\btearful\b|\bhopeless\b/i],
  ['dayAffected', /\b(?:day|work)\s+(?:was\s+)?(?:affected|disrupted|ruined)\b|\bruined my day\b|\baffected my (?:day|work)\b/i],
  ['lifeAffected', /\b(?:life|relationships?|home life)\s+(?:was\s+)?(?:affected|disrupted)\b|\baffected my (?:life|relationships?)\b/i],
];

/**
 * The PMDD items she names, each with the level she gave it. A level belongs to the item in its own part ("very irritable", "anxious a
 * little"); when she gives one level for several items joined by "and" ("irritable and anxious quite a lot") it is theirs. An item with no
 * level of hers is not read, and neither is one whose level is unclear ("not very anxious").
 */
export function readPmddItems(text: string): DetailReading {
  const fields: DetailReading['fields'] = {};
  const quotes: DetailReading['quotes'] = {};
  for (const segment of text.split(/[,;.]/)) {
    const parts = segment.split(/\s+(?:and|&)\s+/i);
    const own = parts.map((part) => ({ part, items: ITEM_WORDS.filter(([, pattern]) => pattern.test(part)), level: null as ReturnType<typeof levelWords> }));
    const bare = (part: string) => ITEM_WORDS.reduce((rest, [, pattern]) => rest.replace(pattern, ' '), part);
    for (const entry of own) entry.level = levelWords(bare(entry.part));
    // a part with level words that did not add up ("not very anxious") is unclear, and is neither read nor given another part's level
    const unclear = new Set(own.filter((entry) => !entry.level && LEVELS.some(([, pattern]) => pattern.test(bare(entry.part)))).map((entry) => entry.part));
    const levels = new Set(own.flatMap((entry) => (entry.level ? [entry.level.code] : [])));
    for (const entry of own) {
      for (const [item] of entry.items) {
        // its own level, else the one level the segment gives all its items
        const level = entry.level ?? (levels.size === 1 && !unclear.has(entry.part) ? own.find((other) => other.level)!.level : null);
        if (!level || fields[item] !== undefined) continue;
        fields[item] = level.code;
        // the words of her own part, as she wrote them
        quotes[item] = entry.part.trim();
      }
    }
  }
  return { fields, quotes };
}

export const MIGRAINE_FIELDS = ['nausea', 'lightSensitivity', 'soundSensitivity', 'headAreas', 'triggers', 'weather'] as const;
export const PAIN_FIELDS = ['painFeels', 'dailyImpact', 'duringSex', 'openingBowels', 'passingUrine'] as const;
export const SKIN_FIELDS = ['skinAreas'] as const;
export const DETAIL_FIELDS: Readonly<Record<DetailGroup, readonly string[]>> = { MIGRAINE: MIGRAINE_FIELDS, PAIN: PAIN_FIELDS, SKIN_HAIR: SKIN_FIELDS };
export { codeOf };
