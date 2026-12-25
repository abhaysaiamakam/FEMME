import type { DraftFields } from './ai-log-kinds.js';
import { clockTimes } from './ai-log-profile.js';

/**
 * Reminders and settings she asks for, in her words (M13.6). **Reading is all this file does**: it never runs anything. An action is shown
 * to her as a draft with what it will change and runs only with a confirmation token the app issues to her for that exact draft.
 * Never from a model's pointing; never from a question, a doubt or someone else's wish. English, engineering drafts.
 */
export interface Read {
  fields: DraftFields;
  quotes: Record<string, string>;
}

interface Ctx {
  medications: ReadonlyArray<{ id: string; name: string }>;
}

const make = (): Read => ({ fields: {}, quotes: {} });
const put = (read: Read, name: string, value: string | number | boolean, words: string) => { read.fields[name] = value; read.quotes[name] = words.trim().slice(0, 200); };
const UNSURE = /\b(?:think|thought|maybe|perhaps|possibly|probably|might|not sure|wonder|could|should|whether|if i|how (?:do|can)|can you|could you)\b/i;
const OTHER = /\b(?:my|her|his)\s+(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|wife|colleague|husband|partner|son|brother|dad|father)\b/i;

const TRACKING: Array<[string, RegExp]> = [
  ['BASAL_TEMPERATURE', /\b(?:basal(?: body)? temperature|bbt|my temperature)\b/i],
  ['OVULATION_TEST', /\bovulation\s+tests?\b/i],
  ['SYMPTOMS', /\bsymptoms?\b/i],
  ['MOOD', /\b(?:mood|how i(?:'m| am) feeling)\b/i],
  ['SLEEP', /\bsleep\b/i],
  ['HYDRATION', /\b(?:water|hydration|drinks?)\b/i],
];
const DAYS: Array<[number, RegExp]> = [[1, /\bmon(?:day)?s?\b/i], [2, /\btue(?:s|sday)?s?\b/i], [3, /\bwed(?:nesday)?s?\b/i], [4, /\bthu(?:r|rs|rsday)?s?\b/i], [5, /\bfri(?:day)?s?\b/i], [6, /\bsat(?:urday)?s?\b/i], [7, /\bsun(?:day)?s?\b/i]];

/** The weekdays she names, as ISO numbers (1 Monday to 7 Sunday), in order. */
export function weekdaysIn(text: string): number[] {
  return DAYS.filter(([, pattern]) => pattern.test(text)).map(([day]) => day);
}

export function readCheckInCreate(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const cue = /\bremind me\b[^.]{0,60}?\b(?:to\s+)?(?:log|track|record|note|check|do|take)\b|\b(?:set|add|create|make)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:daily\s+|weekly\s+)?(?:reminder|check-?in)\b/i.exec(text);
  if (!cue) return null;
  const subject = TRACKING.find(([, pattern]) => pattern.test(text));
  if (!subject) return null;
  const read = make();
  put(read, 'trackingKind', subject[0], subject[1].exec(text)![0]);
  const weekdays = weekdaysIn(text);
  const daily = /\b(?:every\s+day|daily|each\s+day|every\s+(?:morning|evening|night))\b/i.exec(text);
  const weekly = /\b(?:every\s+week|weekly)\b/i.exec(text) ?? (weekdays.length > 0 ? /\b(?:every|on)\s+\w+day/i.exec(text) : null);
  if (daily) put(read, 'frequency', 'DAILY', daily[0]);
  else if (weekly || weekdays.length > 0) {
    put(read, 'frequency', 'WEEKLY', (weekly ?? [`${weekdays.length}`])[0]);
    if (weekdays.length > 0) put(read, 'weekdays', weekdays.join(','), text.slice(Math.max(0, text.search(/\b(?:every|on)\s+\w+day/i)), undefined).slice(0, 80) || 'weekly');
  }
  const times = clockTimes(text);
  if (times.length === 1) put(read, 'atTime', times[0].value, times[0].words);
  return read;
}

export function readPauseAll(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const match = /\b(?:pause|turn off|switch off|stop|disable)\b[^.]{0,20}\b(?:all\s+(?:of\s+)?)?my\b[^.]{0,15}\b(?:check-?ins?|follow-?ups?|tracking reminders?)\b|\b(?:pause|turn off|switch off|stop|disable)\b[^.]{0,15}\ball\b[^.]{0,15}\b(?:check-?ins?|follow-?ups?)\b/i.exec(text);
  if (!match) return null;
  const read = make();
  put(read, 'stated', true, match[0]);
  return read;
}

export function readMedicationReminder(text: string, ctx: Ctx): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const lower = text.toLowerCase();
  const named = ctx.medications.filter((medication) => {
    const first = medication.name.toLowerCase().split(/[\s,(]+/)[0];
    return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
  });
  if (named.length !== 1) return null;
  const off = /\b(?:turn off|switch off|stop|disable|cancel|no more)\b[^.]{0,30}\breminders?\b|\b(?:turn off|switch off|stop|disable)\b[^.]{0,30}\b(?:my )?\w+\s+reminders?\b/i.exec(text);
  const lead = /\bremind me\b[^.]{0,30}?\b(\d{1,3})\s*(?:minutes?|mins?)\s+before\b/i.exec(text);
  const on = /\b(?:turn on|switch on|enable|set up|set)\b[^.]{0,30}\breminders?\b[^.]{0,30}\b(?:for|on)\b/i.exec(text) ?? /\bremind me\b[^.]{0,20}\b(?:about|to take)\b/i.exec(text);
  if (!off && !lead && !on) return null;
  const read = make();
  const first = named[0].name.split(/[\s,(]+/)[0];
  const at = lower.indexOf(first.toLowerCase());
  const said = text.slice(at, at + first.length);
  put(read, 'medicationId', named[0].id, said);
  put(read, 'medicationName', named[0].name, said);
  if (off && !lead) put(read, 'enabled', false, off[0]);
  else {
    put(read, 'enabled', true, (lead ?? on ?? off)![0]);
    if (lead && Number(lead[1]) >= 0 && Number(lead[1]) <= 120) put(read, 'leadMinutes', Number(lead[1]), lead[0]);
  }
  return read;
}

export function readQuietHours(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text.replace(/\bhow (?:do|can)\b/gi, '')) || OTHER.test(text)) return null;
  const times = clockTimes(text);
  const off = /\b(?:turn off|switch off|stop|disable|end|remove)\b[^.]{0,20}\bquiet hours?\b/i.exec(text);
  const quiet = /\bquiet hours?\b/i.exec(text) ?? /\b(?:don'?t|do not|no)\s+(?:notify|notifications|disturb|message|bother)\b/i.exec(text);
  if (!quiet && !off) return null;
  const read = make();
  if (off) { put(read, 'quietEnabled', false, off[0]); return read; }
  put(read, 'quietEnabled', true, quiet![0]);
  if (times.length === 2) {
    put(read, 'quietStart', times[0].value, times[0].words);
    put(read, 'quietEnd', times[1].value, times[1].words);
  }
  return read;
}

export function readUnitPreference(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const verb = /\b(?:show|display|use|switch to|change|set)\b/i.test(text);
  const unit = /\b(kilograms?|kgs?|kilos?)\b/i.exec(text) ?? /\b(pounds?|lbs?)\b/i.exec(text);
  if (!verb || !unit || !/\bweight\b/i.test(text)) return null;
  const read = make();
  put(read, 'weightUnit', /^k/i.test(unit[1]) ? 'KG' : 'LB', unit[0]);
  return read;
}

const SECTION_WORDS: Array<[string, RegExp]> = [
  ['cycle', /\b(?:cycle|period|periods)\b/i],
  ['conditions', /\b(?:conditions?|health conditions?)\b/i],
  ['pregnancy', /\bpregnancy\b/i],
  ['labs', /\b(?:labs?|lab results?|test results?)\b/i],
  ['documents', /\b(?:documents?|reports?)\b/i],
  ['timeline', /\btimeline\b/i],
  ['insights', /\binsights?\b/i],
  ['wellness', /\bwellness\b/i],
];
export const HOME_SECTIONS = ['today', 'cycle', 'conditions', 'pregnancy', 'labs', 'documents', 'timeline', 'insights', 'ai', 'wellness'] as const;

/**
 * An instruction about how FEMME arranges her screens (M14.5): "put my cycle first on my home", "show me shorter summaries", "turn on
 * simplified entry", "let FEMME adapt by itself" or "ask me before changing my home". It is read from fixed phrases only, one setting
 * at a time, and never from a question, a doubt or someone else's wish. Arrangement only: it can never name a record or a permission.
 */
export function readPersonalisationPreference(text: string): Read | null {
  if (text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const read = make();
  const first = /\b(?:put|move|show|keep)\b[^.]{0,40}?\bfirst\b[^.]{0,30}\b(?:home|home ?screen|dashboard)\b|\b(?:put|move|show|keep)\b[^.]{0,30}?\b(?:home|home ?screen|dashboard)\b[^.]{0,30}\b(?:with|starting with)\b/i.exec(text);
  if (first) {
    const hit = SECTION_WORDS.find(([, pattern]) => pattern.test(text));
    if (!hit) return null;
    put(read, 'prefKey', 'dashboard.layout', first[0]);
    put(read, 'prefValue', [hit[0], ...HOME_SECTIONS.filter((section) => section !== hit[0])].join(','), first[0]);
    return read;
  }
  const density = /\b(?:show|give|use|keep|make|switch to)\b[^.]{0,30}?\b(shorter|short|compact|brief|detailed|fuller|full)\b[^.]{0,20}\b(?:summar(?:y|ies)|views?|screens?|home)\b/i.exec(text);
  if (density) {
    put(read, 'prefKey', 'view.density', density[0]);
    put(read, 'prefValue', /^(?:shorter|short|compact|brief)$/i.test(density[1]) ? 'COMPACT' : 'DETAILED', density[1]);
    return read;
  }
  const simplified = /\b(turn (on|off)|switch (on|off)|use|stop using|enable|disable)\b[^.]{0,20}\b(?:simplified|simple)\s+(?:entry|logging)\b/i.exec(text);
  if (simplified) {
    const on = /^(?:turn on|switch on|use|enable)$/i.test(simplified[1]);
    put(read, 'prefKey', 'entry.simplified', simplified[0]);
    put(read, 'prefValue', on ? 'ON' : 'OFF', simplified[1]);
    return read;
  }
  const auto = /\b(?:let|allow)\s+femme\s+(?:adapt|rearrange|adjust)\b[^.]{0,30}\b(?:by itself|automatically|on its own)\b/i.exec(text);
  if (auto) {
    put(read, 'prefKey', 'adaptation.mode', auto[0]);
    put(read, 'prefValue', 'AUTO', auto[0]);
    return read;
  }
  const ask = /\b(?:ask me|check with me|tell me)\s+before\b[^.]{0,30}\b(?:chang\w+|adapt\w*|rearrang\w+|adjust\w*)\b[^.]{0,30}\b(?:home|screens?|layout|femme)\b|\bstop\s+(?:adapting|rearranging)\b[^.]{0,30}\b(?:by itself|automatically|on its own)\b/i.exec(text);
  if (ask) {
    put(read, 'prefKey', 'adaptation.mode', ask[0]);
    put(read, 'prefValue', 'SUGGEST', ask[0]);
    return read;
  }
  // M14.4: stopping or quietening what FEMME points out by itself. Asking it to stop is always honoured (and switching it on is done in the app, where she chooses what).
  const stopPointing = /\b(?:stop|quit)\s+(?:pointing(?: things)? out|noticing things|telling me what you notice)\b|\b(?:turn off|switch off|disable)\b[^.]{0,30}\b(?:observations|pointing things out|what you notice)\b|\bdon'?t\s+(?:point things out|tell me what you notice)\b/i.exec(text);
  if (stopPointing) {
    put(read, 'prefKey', 'proactive.master', stopPointing[0]);
    put(read, 'prefValue', 'OFF', stopPointing[0]);
    return read;
  }
  const quiet = /\b(?:no|stop|don'?t send(?: me)?)\b[^.]{0,20}\bnotifications?\b[^.]{0,30}\b(?:about (?:this|these)|for (?:this|these)|about observations|for observations)\b/i.exec(text);
  if (quiet) {
    put(read, 'prefKey', 'proactive.discreet', quiet[0]);
    put(read, 'prefValue', 'ON', quiet[0]);
    return read;
  }
  const digest = /\b(?:send|give|make)\b[^.]{0,40}\b(daily|weekly)\b[^.]{0,20}\b(?:digest|summary|roundup)\b[^.]{0,30}\b(?:of )?(?:observations|what you notice|things you point out)\b/i.exec(text);
  if (digest) {
    put(read, 'prefKey', 'proactive.digestEvery', digest[0]);
    put(read, 'prefValue', (digest[1] as string).toUpperCase(), digest[1] as string);
    return read;
  }
  return null;
}

/**
 * Whether a message is an instruction about a reminder or a setting ("remind me ...", "pause all my check-ins", "set my quiet hours ...",
 * "show my weight in pounds"). Such a message is an instruction, not a statement, so it passes the statement gate here; the readers above
 * still decide whether it is one of the five actions, and nothing else about it is read as a record.
 */
export const ACTION_TRIGGER = /^\s*(?:please\s+)?(?:put|move|show|keep|give|let|allow|ask me|check with me|tell me|turn (?:on|off)|switch (?:on|off)|use|stop)\b[^?]*\b(?:home|dashboard|summar(?:y|ies)|simplified (?:entry|logging)|simple (?:entry|logging)|femme (?:adapt|rearrange|adjust)|before (?:chang|adapt|rearrang|adjust)\w*|pointing (?:things )?out|point things out|what you notice|observations|digest)\b|^\s*(?:please\s+)?remind me\b|^\s*(?:please\s+)?(?:pause|turn (?:on|off)|switch (?:on|off)|stop|set|show|display|use|change|disable|enable|add|create|make|don'?t|do not)\b[^?]*\b(?:remind(?:er)?s?|check-?ins?|follow-?ups?|quiet hours?|notify|notifications?|weight\b[^?]*\b(?:kgs?|kilo(?:gram)?s?|pounds?|lbs?))\b/i;
