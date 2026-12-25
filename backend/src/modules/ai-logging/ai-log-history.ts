import type { DraftFields } from './ai-log-kinds.js';
import { findPartial, type TimeMention } from './ai-log-time.js';

/**
 * Statements about her history, in her words (M13.10 wave 5): that she uses no hormonal medicine, that her periods have stopped, that there
 * is nothing to list in a part of her record, that an allergy she has was confirmed or ruled out, and a pregnancy that has ended. English,
 * engineering drafts. **All five are clinical statements**: only FEMME's own rules read them (never a model), they are shown with what they
 * change, and they need two confirms. A question, a doubt or someone else's history is not read.
 */
export interface Read {
  fields: DraftFields;
  quotes: Record<string, string>;
  /** The allergy of hers an assessment is about, found by FEMME in her own list. */
  targetAllergyId?: string;
}

interface Ctx {
  now: Date;
  zone: string;
  allergies?: ReadonlyArray<{ id: string; name: string }>;
}

const make = (): Read => ({ fields: {}, quotes: {} });
const put = (read: Read, name: string, value: string | number | boolean, words: string) => {
  read.fields[name] = value;
  read.quotes[name] = words.trim().slice(0, 200);
};
const UNSURE = /\b(?:think|thought|maybe|perhaps|possibly|probably|suspect(?:ed)?|might|not sure|wonder|could be|if i|whether|afraid|scared|worried|worry|fear|hope|hoping)\b/i;
const OTHER_PERSON = /\b(?:my|her|his)\s+(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|wife|colleague)\b/i;

export function readNoHormonal(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text)) return null;
  const match = /\bi(?:'m| am)?\s+(?:not\s+(?:on|taking|using)|do(?:n't| not)\s+(?:take|use)|never\s+(?:took|used|taken))\s+(?:any\s+)?(?:hormonal\s+(?:medicines?|medications?|contraception|birth control|treatments?|pills?)|hormones?)\b/i.exec(text);
  if (!match) return null;
  const read = make();
  put(read, 'stated', true, match[0]);
  return read;
}

export function readPeriodsStopped(text: string, times: TimeMention[]): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER_PERSON.test(text)) return null;
  const match = /\bmy\s+periods\s+(?:have\s+|has\s+)?(?:stopped|ended|gone)\b|\bi(?:'ve| have)\s+stopped\s+(?:having|getting)\s+(?:my\s+)?periods?\b|\bi(?:'m| am)\s+no\s+longer\s+(?:having|getting)\s+(?:my\s+)?periods?\b|\bi\s+(?:have\s+not|haven't)\s+had\s+a\s+period\s+(?:since|for)\b/i.exec(text);
  if (!match) return null;
  const read = make();
  put(read, 'stated', true, match[0]);
  const day = times.find((mention) => mention.kind === 'DAY');
  if (day?.date && /\b(?:last|since|stopped)\b|period/i.test(text)) put(read, 'lastPeriodOn', day.date, day.text);
  return read;
}

const NONE: Array<[string, RegExp]> = [
  ['ALLERGIES', /\bi(?:'ve| have| got)(?: got)?\s+no\s+(?:known\s+)?allerg(?:y|ies)\b|\bno\s+known\s+allerg(?:y|ies)\b|\bi(?:'m| am)\s+not\s+allergic\s+to\s+anything\b/i],
  ['MEDICAL_HISTORY', /\bi(?:'ve| have| got)(?: got)?\s+no\s+(?:known\s+)?(?:medical|health)\s+(?:conditions?|history|problems?|issues?)\b|\bno\s+known\s+(?:medical|health)\s+(?:conditions?|problems?)\b/i],
  ['PREGNANCIES', /\bi(?:'ve| have)\s+never\s+been\s+pregnant\b|\bno\s+(?:previous|past|earlier)\s+pregnanc(?:y|ies)\b|\bi\s+(?:have|had)\s+no\s+(?:previous|past|earlier)\s+pregnanc(?:y|ies)\b/i],
  ['CONTRACEPTION', /\bi(?:'m| am)\s+not\s+(?:using|on)\s+(?:any\s+)?(?:contraception|birth control)\b|\bi\s+(?:don't|do not)\s+use\s+(?:any\s+)?(?:contraception|birth control)\b/i],
  ['FAMILY_HISTORY', /\bno\s+(?:known\s+)?family\s+(?:history|health\s+(?:history|problems))\b|\bnothing\s+runs\s+in\s+my\s+family\b/i],
];

export function readSectionNone(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER_PERSON.test(text)) return null;
  const hit = NONE.find(([, pattern]) => pattern.test(text));
  if (!hit) return null;
  const read = make();
  put(read, 'section', hit[0], hit[1].exec(text)![0]);
  return read;
}

const REFUTED = /\b(?:not\s+allergic\s+to|no\s+longer\s+allergic\s+to|never\s+(?:was|been)\s+allergic\s+to|isn'?t\s+an?\s+allergy|is\s+not\s+an?\s+allergy|wasn'?t\s+an?\s+allergy|ruled\s+out)\b/i;
const CONFIRMED = /\b(?:confirmed|proved|tested\s+positive)\b/i;

export function readAllergyAssessment(text: string, ctx: Ctx, times: TimeMention[]): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER_PERSON.test(text) || !ctx.allergies || ctx.allergies.length === 0) return null;
  const lower = text.toLowerCase();
  const mine = ctx.allergies.filter((allergy) => allergy.name.length >= 3 && lower.includes(allergy.name.toLowerCase()));
  if (mine.length !== 1) return null;
  const refuted = REFUTED.test(text);
  const confirmed = !refuted && CONFIRMED.test(text) && /\b(?:allerg|doctor|test|specialist|allergist)/i.test(text);
  if (!refuted && !confirmed) return null;
  // "I'm not allergic to X" with X on her list that she recorded only as suspected is her ruling it out: the same words, the same draft
  const read = make();
  const start = lower.indexOf(mine[0].name.toLowerCase());
  put(read, 'substance', text.slice(start, start + mine[0].name.length), text.slice(start, start + mine[0].name.length));
  put(read, 'assessment', refuted ? 'REFUTED' : 'CONFIRMED', (refuted ? REFUTED : CONFIRMED).exec(text)![0]);
  const day = times.find((mention) => mention.kind === 'DAY');
  if (day?.date) put(read, 'assessedOn', day.date, day.text);
  read.targetAllergyId = mine[0].id;
  return read;
}

const OUTCOMES: Array<[string, RegExp]> = [
  ['MISCARRIAGE', /\bmiscarr(?:iage|ied)\b|\blost\s+(?:a\s+|the\s+|my\s+)?(?:baby|pregnancy)\b/i],
  ['ECTOPIC', /\bectopic\b/i],
  ['STILLBIRTH', /\bstill-?birth\b|\bstillborn\b/i],
  ['MOLAR', /\bmolar\s+pregnancy\b/i],
  ['TERMINATION', /\b(?:terminat(?:ed|ion)|abortion)\b/i],
  ['LIVE_BIRTH', /\bgave\s+birth\b|\bi\s+had\s+(?:a|my)\s+(?:baby|son|daughter|boy|girl)\b|\bmy\s+(?:son|daughter|baby)\s+was\s+born\b|\bdelivered\s+(?:a|my)\s+(?:baby|son|daughter)\b/i],
];

export function readPregnancyEntry(text: string, ctx: Ctx): Read | null {
  if (text.includes('?') || UNSURE.test(text) || !/\bi\b/i.test(text)) return null;
  const outcome = OUTCOMES.find(([, pattern]) => pattern.test(text));
  // someone else's pregnancy is not hers ("my sister had a miscarriage"); "I had my daughter" is hers
  if (!outcome || OTHER_PERSON.test(text.replace(outcome[1], ' '))) return null;
  const date = findPartial(text, ctx.now, ctx.zone);
  const today = ctx.now.toISOString().slice(0, 10);
  // a birth she describes as recent is her stage of life (after the birth), not a past pregnancy: a birth entry needs an earlier year, month or day
  if (outcome[0] === 'LIVE_BIRTH') {
    if (!date) return null;
    const cutoff = new Date(`${today}T00:00:00Z`);
    cutoff.setUTCDate(cutoff.getUTCDate() - 60);
    const span = date.value.length === 4 ? `${date.value}-12-31` : date.value.length === 7 ? `${date.value}-28` : date.value;
    if (span > cutoff.toISOString().slice(0, 10)) return null;
  }
  const read = make();
  put(read, 'status', 'ENDED', outcome[1].exec(text)![0]);
  put(read, 'outcome', outcome[0], outcome[1].exec(text)![0]);
  if (date) put(read, 'endedWhen', date.value, date.words);
  const mode: Array<[string, RegExp]> = [['CAESAREAN', /\b(?:c-?section|caesarean|cesarean)\b/i], ['ASSISTED_VAGINAL', /\b(?:forceps|ventouse|vacuum)\b/i], ['VAGINAL', /\bvaginal(?:ly)?\b|\bnatural birth\b/i]];
  const delivery = mode.find(([, pattern]) => pattern.test(text));
  if (delivery && outcome[0] === 'LIVE_BIRTH') put(read, 'deliveryMode', delivery[0], delivery[1].exec(text)![0]);
  const weeks = /\bat\s+(\d{1,2})\s+weeks?\b/i.exec(text);
  if (weeks && Number(weeks[1]) >= 1 && Number(weeks[1]) <= 50) put(read, 'gestationWeeksAtEnd', Number(weeks[1]), weeks[0]);
  return read;
}
