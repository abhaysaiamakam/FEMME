import type { DraftFields } from './ai-log-kinds.js';
import { findTimes } from './ai-log-time.js';

/**
 * Habits, first period and a medicine schedule, in her words (M13.10 wave 6). **Clinical statements** (two confirms, never from a model).
 * Only what she states is read; nothing is assumed from what she does not say. English, engineering drafts.
 */
export interface Read {
  fields: DraftFields;
  quotes: Record<string, string>;
}

interface Ctx {
  now: Date;
  zone: string;
  medications: ReadonlyArray<{ id: string; name: string }>;
}

const make = (): Read => ({ fields: {}, quotes: {} });
const put = (read: Read, name: string, value: string | number | boolean, words: string) => { read.fields[name] = value; read.quotes[name] = words.trim().slice(0, 200); };
const UNSURE = /\b(?:think|thought|maybe|perhaps|possibly|probably|might|not sure|wonder|could be|if i|whether|want to|plan to|going to|trying to|should)\b/i;
const OTHER = /\b(?:my|her|his)\s+(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|wife|colleague|husband|partner|son|brother|dad|father)\b|\b(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|husband|partner|son|brother|dad|father)(?:'s|s')\b/i;

const FIRST = (pattern: RegExp) => pattern;
const LIFESTYLE: Array<[string, string, RegExp]> = [
  ['smokingStatus', 'FORMER', FIRST(/\bi\s+(?:used\s+to\s+smoke|quit\s+smoking|stopped\s+smoking|gave\s+up\s+smoking)\b|\bi(?:'ve|\s+have)\s+(?:quit|stopped|given\s+up)\s+smoking\b|\bi(?:'m|\s+am)\s+an?\s+ex-?smoker\b/i)],
  ['smokingStatus', 'NEVER', FIRST(/\bi\s+(?:have\s+)?never\s+smoked\b|\bi(?:'ve)\s+never\s+smoked\b|\bi(?:'m|\s+am)\s+a\s+non-?smoker\b|\bi\s+(?:don'?t|do\s+not)\s+smoke\b/i)],
  ['smokingStatus', 'CURRENT', FIRST(/\bi\s+smoke\b|\bi(?:'m|\s+am)\s+a\s+smoker\b/i)],
  ['alcoholUse', 'NONE', FIRST(/\bi\s+(?:don'?t|do\s+not)\s+drink(?:\s+(?:any\s+)?alcohol)?\b|\bi\s+never\s+drink(?:\s+alcohol)?\b|\bi(?:'m|\s+am)\s+teetotal\b|\bi\s+don'?t\s+drink\b/i)],
  ['alcoholUse', 'DAILY', FIRST(/\bi\s+drink(?:\s+alcohol)?\s+(?:every\s+day|daily)\b/i)],
  ['alcoholUse', 'WEEKLY', FIRST(/\bi\s+drink(?:\s+alcohol)?\s+(?:once|twice|a\s+few\s+times|two\s+or\s+three\s+times)\s+a\s+week\b|\bi\s+drink(?:\s+alcohol)?\s+weekly\b/i)],
  ['alcoholUse', 'OCCASIONAL', FIRST(/\bi\s+(?:only\s+)?drink(?:\s+alcohol)?\s+(?:occasionally|sometimes|rarely|socially)\b/i)],
  ['activityLevel', 'VERY_ACTIVE', FIRST(/\bi(?:'m|\s+am)\s+very\s+active\b|\bi\s+train\s+(?:every\s+day|daily)\b/i)],
  ['activityLevel', 'ACTIVE', FIRST(/\bi(?:'m|\s+am)\s+(?:quite\s+|fairly\s+)?active\b|\bi\s+exercise\s+(?:most\s+days|regularly|every\s+day|daily)\b/i)],
  ['activityLevel', 'MODERATE', FIRST(/\bi(?:'m|\s+am)\s+moderately\s+active\b|\bi\s+exercise\s+(?:a\s+few\s+times|two\s+or\s+three\s+times|three\s+times|twice)\s+a\s+week\b/i)],
  ['activityLevel', 'LIGHT', FIRST(/\bi\s+(?:do\s+)?(?:only\s+)?light\s+(?:exercise|activity)\b|\bi(?:'m|\s+am)\s+lightly\s+active\b/i)],
  ['activityLevel', 'SEDENTARY', FIRST(/\bi(?:'m|\s+am)\s+(?:very\s+)?sedentary\b|\bi\s+(?:hardly|barely|rarely)\s+(?:ever\s+)?exercise\b|\bi\s+(?:don'?t|do\s+not)\s+exercise\b/i)],
  ['dietPattern', 'VEGAN', FIRST(/\bi(?:'m|\s+am)\s+(?:a\s+)?vegan\b/i)],
  ['dietPattern', 'VEGETARIAN', FIRST(/\bi(?:'m|\s+am)\s+(?:a\s+)?vegetarian\b/i)],
  ['dietPattern', 'PESCATARIAN', FIRST(/\bi(?:'m|\s+am)\s+(?:a\s+)?pescatarian\b/i)],
  ['dietPattern', 'OMNIVORE', FIRST(/\bi(?:'m|\s+am)\s+an?\s+omnivore\b|\bi\s+eat\s+(?:everything|meat\s+and\s+vegetables)\b/i)],
  ['sleepQuality', 'GOOD', FIRST(/\bi\s+(?:usually\s+|normally\s+|generally\s+)?sleep\s+(?:well|soundly)\b|\bmy\s+sleep\s+is\s+(?:usually\s+)?good\b/i)],
  ['sleepQuality', 'POOR', FIRST(/\bi\s+(?:usually\s+|normally\s+|generally\s+)?sleep\s+(?:badly|poorly)\b|\bmy\s+sleep\s+is\s+(?:usually\s+)?(?:poor|bad)\b/i)],
  ['sleepQuality', 'FAIR', FIRST(/\bmy\s+sleep\s+is\s+(?:usually\s+)?(?:fair|okay|ok|so-so)\b/i)],
  ['occupationStress', 'HIGH', FIRST(/\bmy\s+(?:job|work)\s+is\s+(?:very\s+|really\s+|extremely\s+)?(?:stressful|high[- ]stress)\b/i)],
  ['occupationStress', 'LOW', FIRST(/\bmy\s+(?:job|work)\s+is\s+(?:not\s+(?:very\s+|really\s+)?stressful|low[- ]stress|relaxed)\b/i)],
  ['occupationStress', 'MODERATE', FIRST(/\bmy\s+(?:job|work)\s+is\s+(?:moderately|fairly|a\s+bit)\s+stressful\b/i)],
];

export function readLifestyle(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const read = make();
  for (const [field, value, pattern] of LIFESTYLE) {
    if (read.fields[field] !== undefined) continue;
    const match = pattern.exec(text);
    if (match) put(read, field, value, match[0]);
  }
  const sleep = /\bi\s+(?:usually\s+|typically\s+|normally\s+|generally\s+)?sleep\s+(?:about\s+|around\s+|roughly\s+)?(\d{1,2}(?:\.\d)?)\s+hours?\s+(?:a|each|per|every)\s+(?:night|day)\b/i.exec(text);
  if (sleep) {
    const hours = Number(sleep[1]);
    // the record keeps half-hour steps within one day
    if (hours >= 0 && hours <= 24 && Number.isInteger(hours * 2)) put(read, 'typicalSleepHours', hours, sleep[0]);
  }
  return Object.keys(read.fields).length > 0 ? read : null;
}

export function readFirstPeriod(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const match = /\b(?:my\s+(?:first|1st)\s+period\s+(?:started|came|began|was|happened)\s+(?:when\s+i\s+was|at\s+age|at|around|aged)|i\s+(?:got|had|started)\s+my\s+(?:first|1st)\s+period\s+(?:when\s+i\s+was|at\s+age|at|around|aged))\s+(\d{1,2})\b/i.exec(text);
  if (!match) return null;
  const age = Number(match[1]);
  if (age < 8 || age > 25) return null;
  const read = make();
  put(read, 'menarcheAgeYears', age, match[0]);
  return read;
}

const CLOCK = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?!\w)|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;

/** The clock times she names, as HH:MM, each beside her words. */
export function clockTimes(text: string): Array<{ value: string; words: string }> {
  const out: Array<{ value: string; words: string }> = [];
  for (const match of text.matchAll(CLOCK)) {
    let hour: number;
    let minute: number;
    if (match[3]) {
      hour = Number(match[1]);
      minute = match[2] ? Number(match[2]) : 0;
      if (hour < 1 || hour > 12 || minute > 59) continue;
      const pm = /^p/i.test(match[3]);
      hour = hour % 12 + (pm ? 12 : 0);
    } else {
      hour = Number(match[4]);
      minute = Number(match[5]);
    }
    out.push({ value: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, words: match[0] });
  }
  return out.filter((time, index) => out.findIndex((other) => other.value === time.value) === index);
}

const DAILY = /\b(?:every\s+day|daily|each\s+day|once\s+a\s+day|twice\s+a\s+day|three\s+times\s+a\s+day|every\s+morning|every\s+night|every\s+evening|each\s+morning|each\s+night)\b/i;

/** "I take my metformin every day at 8am and 8pm": a daily schedule for one medicine on her list. The times are hers; none is made up. */
export function readSchedule(text: string, ctx: Ctx): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text) || !/\b(?:i|my)\b/i.test(text)) return null;
  const frequency = DAILY.exec(text);
  if (!frequency || !/\b(?:take|taking|have|use|using|on)\b/i.test(text)) return null;
  const lower = text.toLowerCase();
  const named = ctx.medications.filter((medication) => {
    const first = medication.name.toLowerCase().split(/[\s,(]+/)[0];
    return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
  });
  if (named.length !== 1) return null;
  const read = make();
  const first = named[0].name.split(/[\s,(]+/)[0];
  const at = lower.indexOf(first.toLowerCase());
  const said = text.slice(at, at + first.length);
  put(read, 'medicationId', named[0].id, said);
  put(read, 'medicationName', named[0].name, said);
  put(read, 'frequencyType', 'DAILY', frequency[0]);
  const times = clockTimes(text);
  if (times.length > 0 && times.length <= 4) {
    put(read, 'doseTimes', times.map((time) => time.value).join(', '), times.map((time) => time.words).join(' '));
    // the quote must be in her message as written
    read.quotes.doseTimes = text.slice(text.indexOf(times[0].words), text.lastIndexOf(times[times.length - 1].words) + times[times.length - 1].words.length);
  }
  const start = /\b(?:starting|from|beginning|starts?)\s+(today|tomorrow)\b/i.exec(text);
  if (start) {
    const today = findTimes('today', ctx.now, ctx.zone)[0]?.date;
    if (today) {
      const date = new Date(`${today}T00:00:00Z`);
      if (start[1].toLowerCase() === 'tomorrow') date.setUTCDate(date.getUTCDate() + 1);
      put(read, 'startsOn', date.toISOString().slice(0, 10), start[0]);
    }
  }
  return read;
}
