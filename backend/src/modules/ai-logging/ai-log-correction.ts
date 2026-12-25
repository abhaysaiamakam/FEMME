import type { DraftFields, DraftKind } from './ai-log-kinds.js';
import { findTimes } from './ai-log-time.js';
import { minutesOf } from './ai-log-lexicon.js';

/**
 * Correcting what she confirmed in the last 24 hours (M13.10 wave 4, plan D8): "make that a 6", "it was yesterday, not today", "actually 8
 * hours". The target is never named by her words or a model: FEMME finds it among the records she confirmed through chat in the last day
 * (the newest that the correction fits), and the change is a draft she confirms like any other. Only five kinds of record can be corrected
 * this way, and only the fields listed here; anything older, and everything else, is the form's.
 */
export interface Recent {
  draftId: string;
  kind: DraftKind;
  fields: DraftFields;
}

/** What may be corrected by chat, per kind: the draft's own field names, so that the change uses the same values the draft held. */
export const CORRECTABLE: Readonly<Record<string, { table: string; fields: readonly string[] }>> = {
  SYMPTOM: { table: 'SymptomEntry', fields: ['severity', 'painScore', 'startedDay'] },
  SLEEP: { table: 'SleepEntry', fields: ['durationMinutes', 'quality'] },
  DRINK: { table: 'HydrationEntry', fields: ['amount', 'unit', 'occurredDay'] },
  WEIGHT: { table: 'Measurement', fields: ['value', 'unit'] },
  ACTIVITY: { table: 'ActivityEntry', fields: ['durationMinutes', 'effort', 'startedDay'] },
};

export interface Correction {
  fields: DraftFields;
  quotes: Record<string, string>;
  correctsDraftId: string;
  corrects: DraftKind;
}

const CUE = /\b(?:make (?:that|it|this)|change (?:that|it|this|the [a-z ]{2,24}?) to|actually|i meant|correction|sorry,? (?:it|that)|should (?:be|have been)|it was(?: actually)?|that was(?: actually)?|no,? it was|not [a-z0-9 ]{2,20},? but|update (?:that|it) to)\b/i;
const SEVERITY: Array<[string, RegExp]> = [['VERY_SEVERE', /\b(?:very severe|unbearable|excruciating)\b/i], ['SEVERE', /\b(?:severe|terrible|awful)\b/i], ['MODERATE', /\bmoderate\b/i], ['MILD', /\b(?:mild|slight|minor)\b/i]];
const QUALITY: Array<[string, RegExp]> = [['POOR', /\b(?:badly|poorly|terribly|restless|poor)\b/i], ['GOOD', /\b(?:well|soundly|great|deeply|good)\b/i], ['FAIR', /\b(?:okay|ok|fine|so-so|alright|fair)\b/i]];
const EFFORT: Array<[string, RegExp]> = [['VIGOROUS', /\b(?:vigorous|intense|hard|tough|strenuous)\b/i], ['MODERATE', /\b(?:moderate|steady|brisk)\b/i], ['LIGHT', /\b(?:light|easy|gentle|slow|relaxed)\b/i]];
const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

type Parsed = { fields: DraftFields; quotes: Record<string, string> };

function parse(kind: string, text: string, recent: Recent, now: Date, zone: string): Parsed | null {
  const fields: DraftFields = {};
  const quotes: Record<string, string> = {};
  const put = (name: string, value: string | number, words: string) => { fields[name] = value; quotes[name] = words.trim(); };
  const times = findTimes(text, now, zone).filter((mention) => mention.kind === 'DAY');
  const day = () => {
    // "yesterday, not today": the day she means is the one before "not", or the only one
    const notAt = text.search(/\bnot\b|\binstead of\b|\brather than\b/i);
    const chosen = notAt >= 0 ? times.find((mention) => text.indexOf(mention.text) < notAt) : times[0];
    return chosen?.date ? chosen : null;
  };
  if (kind === 'SYMPTOM') {
    const score = /\b(\d{1,2})\s*(?:\/|out of)\s*10\b/i.exec(text) ?? /\bpain(?: score| level)?\s+(?:was|is|of)\s+(?:a\s+)?(\d{1,2})\b/i.exec(text) ?? (recent.fields.painScore !== undefined ? /\b(?:make|change)\s+(?:that|it|this)\s+(?:a\s+|an\s+|to\s+)?(\d{1,2})\b/i.exec(text) : null);
    if (score && Number(score[1]) >= 0 && Number(score[1]) <= 10) put('painScore', Number(score[1]), score[0]);
    const level = SEVERITY.find(([, pattern]) => pattern.test(text));
    if (level && fields.painScore === undefined) put('severity', level[0], level[1].exec(text)![0]);
    // a day can be corrected only where she gave none with a time: a clock time would then not match
    const when = day();
    if (when && recent.fields.startedTime === undefined) put('startedDay', when.date!, when.text);
  } else if (kind === 'SLEEP') {
    const hours = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:hours?|hrs?|h)\b(?:\s*(?:and\s*)?(\d{1,2})\s*(?:minutes?|mins?))?/i.exec(text);
    if (hours) {
      const n = /^\d/.test(hours[1]) ? Number(hours[1]) : WORD_NUMBERS[hours[1].toLowerCase()];
      put('durationMinutes', Math.round(n * 60 + (hours[2] ? Number(hours[2]) : 0)), hours[0]);
    }
    const quality = QUALITY.find(([, pattern]) => pattern.test(text));
    if (quality && fields.durationMinutes === undefined) put('quality', quality[0], quality[1].exec(text)![0]);
  } else if (kind === 'DRINK') {
    const amount = /\b(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?|l|litres?|liters?|fl\s*oz|oz)\b/i.exec(text);
    if (amount) {
      const raw = amount[2].toLowerCase().replace(/\s+/g, '');
      put('amount', Number(amount[1]), amount[0]);
      put('unit', raw.startsWith('m') ? 'mL' : raw === 'l' || raw.startsWith('lit') ? 'L' : 'fl oz', amount[0]);
    }
    const when = day();
    if (when && !amount) put('occurredDay', when.date!, when.text);
  } else if (kind === 'WEIGHT') {
    const weight = /\b(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|lbs?|pounds?)\b/i.exec(text);
    if (weight) {
      put('value', Number(weight[1]), weight[0]);
      put('unit', /^k/i.test(weight[2]) ? 'kg' : 'lb', weight[2]);
    }
  } else if (kind === 'ACTIVITY') {
    const length = /\b(?:\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:hours?|hrs?|h|minutes?|mins?)\b|\bhalf an? hour\b/i.exec(text);
    const minutes = length ? minutesOf(text) : null;
    if (length && minutes) put('durationMinutes', minutes, length[0]);
    const effort = EFFORT.find(([, pattern]) => pattern.test(text));
    if (effort && !length) put('effort', effort[0], effort[1].exec(text)![0]);
    const when = day();
    if (when && !length) put('startedDay', when.date!, when.text);
  }
  return Object.keys(fields).length > 0 ? { fields, quotes } : null;
}

/** The correction her message makes, if it is one: a cue, a change that fits a record she confirmed in the last day, and no question. */
export function readCorrection(text: string, recent: readonly Recent[], now: Date, zone: string): Correction | null {
  if (recent.length === 0 || text.includes('?') || text.length > 200 || text.trim().split(/\s+/).length > 20 || !CUE.test(text)) return null;
  for (const item of recent) {
    const spec = CORRECTABLE[item.kind];
    if (!spec) continue;
    const parsed = parse(item.kind, text, item, now, zone);
    if (parsed) return { ...parsed, correctsDraftId: item.draftId, corrects: item.kind };
  }
  return null;
}
