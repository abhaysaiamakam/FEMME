import { fitsField, KINDS, type DraftFields, type DraftKind } from './ai-log-kinds.js';
import { DETAIL_FIELDS, detailTerm, readMigraineDetails, readPainDetails, readPmddItems, readSkinHairAreas, type DetailReading } from './ai-log-details.js';
import { readAllergy, readCondition, readContraception, readFamilyHistory, readGoal, readHealthEvent, readLifeStage, readMedicationReaction, readMedicine } from './ai-log-care.js';
import { minutesOf } from './ai-log-lexicon.js';
import { ACTION_TRIGGER, readCheckInCreate, readMedicationReminder, readPauseAll, readPersonalisationPreference, readQuietHours, readUnitPreference, weekdaysIn } from './ai-log-actions.js';
import { readFirstPeriod, readLifestyle, readSchedule, clockTimes } from './ai-log-profile.js';
import { readEpisodeMark, readMedicineResponse } from './ai-log-links.js';
import { readAllergyAssessment, readNoHormonal, readPeriodsStopped, readPregnancyEntry, readSectionNone } from './ai-log-history.js';
import { readCorrection, type Recent } from './ai-log-correction.js';
import { findPartial, findTimes, type TimeMention } from './ai-log-time.js';

/**
 * The deterministic reader of a woman's statement (M13.5 D3, plan finding 1 and 2). It reads English and works with no model.
 * **A value reaches a draft only if it is in her words**: a span of what she wrote, a number she wrote, or a code FEMME maps from a
 * word she wrote. Every value comes with the words it came from (`quotes`). Nothing is assumed: what she did not say stays absent and
 * is asked. A message that is a question, or says nothing recordable, is not a statement to record.
 */
export interface ReaderContext {
  now: Date;
  zone: string;
  /** The condition modules open for her and switched on (migraine, pcos, pain, pmdd). Details of a module that is off are not read: she is told. */
  modules?: ReadonlySet<string>;
  /** Her ongoing pregnancy, when she has one: a draft about it names it, and cannot name another woman's. */
  pregnancyId?: string;
  /** Her active medicines by name, for a dose. Never a medicine she does not have. */
  medications: ReadonlyArray<{ id: string; name: string }>;
  /** What she confirmed through chat in the last 24 hours that can still be corrected, newest first (M13.10 wave 4). */
  recent?: readonly Recent[];
  /** Her allergies by name, so that an assessment is about one of them (never a name she did not record). */
  allergies?: ReadonlyArray<{ id: string; name: string }>;
}

export interface ReadDraft {
  /** For a correction: the confirmed draft whose record it changes, found by FEMME. */
  correctsDraftId?: string;
  /** For an allergy assessment: the allergy of hers it is about, found by FEMME. */
  targetAllergyId?: string;
  /** What FEMME tells her about what was left out, in its own words. */
  notices?: string[];
  kind: DraftKind;
  fields: DraftFields;
  /** For each field, the words she wrote that it came from. */
  quotes: Record<string, string>;
  /** Other kinds of record the same message seemed to hold; only the first is prepared. */
  alsoMentioned: DraftKind[];
}

export const QUESTION_START = /^\s*(?:please\s+)?(?:what|why|how|when|where|which|who|can|could|would|should|do|does|did|is|are|was|were|will|tell|show|explain|summari[sz]e|give|list|help|compare|find|check|remind|am i|have i|has my|any)\b/i;
const FIRST_PERSON = /\b(?:i|i'm|i've|i'd|my|me|we|we're|we've|our|us)\b/i;

/** A question, an instruction or a message with no first person is not something she is recording. */
export const JOURNAL_TRIGGER = /^\s*(?:dear diary|journal(?: entry)?\s*[:,-]|note to self\s*[:,-]?)|\b(?:in|to|into) my (?:journal|diary)\b|\b(?:journal|diary) (?:entry|this)\b/i;

/** "that headache was a migraine" is a statement without a first person. */
const HEADACHE_MARK = /^\s*(?:(?:actually|update|just to say)[,:]?\s+)?(?:that|this|the)\s+(?:\w+\s+)?headache\b[^.?]{0,50}\bmigraine\b/i;

export function looksLikeStatement(text: string): boolean {
  // a short note with a number in it ("BP today 130/85") is a statement without saying "I"
  const terse = text.trim().split(/\s+/).length <= 12 && /\d/.test(text);
  const label = /^\s*(?:pmdd|pms|bbt|bp|bleeding|spotting|mood|energy|stress)\b/i.test(text);
  return !text.includes('?') && !QUESTION_START.test(text) && (FIRST_PERSON.test(text) || terse || label);
}

const SYMPTOM_TERMS = [
  'headaches', 'headache', 'migraines', 'migraine', 'cramps', 'cramping', 'cramp', 'nausea', 'vomiting', 'bloating', 'bloated', 'fatigue', 'dizziness', 'dizzy', 'back pain', 'lower back pain',
  'pelvic pain', 'abdominal pain', 'stomach pain', 'stomach ache', 'stomachache', 'breast pain', 'breast tenderness', 'hot flashes', 'hot flushes', 'hot flash', 'night sweats',
  'acne', 'hair loss', 'hair growth', 'mood swings', 'insomnia', 'constipation', 'diarrhoea', 'diarrhea', 'fever', 'cough', 'sore throat', 'chest pain', 'shortness of breath', 'joint pain',
  'leg pain', 'muscle pain', 'sore breasts', 'tender breasts', 'heavy legs', 'itching', 'rash', 'palpitations', 'anxiety', 'cravings',
];
const SYMPTOM_PATTERN = new RegExp(`\\b(${SYMPTOM_TERMS.sort((a, b) => b.length - a.length).join('|')})\\b`, 'i');
const BODY_PARTS = ['head', 'forehead', 'temples', 'neck', 'shoulders', 'back', 'lower back', 'upper back', 'chest', 'stomach', 'abdomen', 'belly', 'pelvis', 'hips', 'legs', 'knees', 'joints', 'breasts', 'throat', 'left side', 'right side'];
const BODY_PATTERN = new RegExp(`\\b(?:in|on|around|behind)\\s+(?:my|the)\\s+(${BODY_PARTS.sort((a, b) => b.length - a.length).join('|')})\\b`, 'i');
const SEVERITY_WORDS: Array<[RegExp, string]> = [[/\bvery severe\b/i, 'VERY_SEVERE'], [/\bsevere\b/i, 'SEVERE'], [/\bmoderate\b/i, 'MODERATE'], [/\bmild\b/i, 'MILD']];
const INTENSITY_WORDS: Array<[RegExp, string]> = [[/\bspotting\b/i, 'SPOTTING'], [/\bheavy\b/i, 'HEAVY'], [/\bmedium\b/i, 'MEDIUM'], [/\blight\b/i, 'LIGHT']];
const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

const clock = (hh: number, mm: number) => `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

export interface Found { fields: DraftFields; quotes: Record<string, string>; notices?: string[]; targetAllergyId?: string }
const put = (found: Found, name: string, value: string | number, words: string) => {
  found.fields[name] = value;
  found.quotes[name] = words.trim().slice(0, 200);
};

/** The day she named nearest the start of a phrase, as a day field and, when she named a part of a day, its words. */
function dayAndClock(times: TimeMention[], found: Found, dayField: string, timeField: string | null, near?: { before?: number; after?: number }): void {
  const inRange = (mention: TimeMention) => (near?.after === undefined || mention.start >= near.after) && (near?.before === undefined || mention.end <= near.before);
  const day = times.find((mention) => mention.kind === 'DAY' && inRange(mention));
  if (day?.date) put(found, dayField, day.date, day.text);
  const at = times.find((mention) => mention.kind === 'CLOCK' && inRange(mention));
  if (at && timeField && day) put(found, timeField, clock(at.hh!, at.mm!), at.text);
}

function readPeriod(text: string, times: TimeMention[]): Found | null {
  const found: Found = { fields: {}, quotes: {} };
  const start = /\b(?:my period|period)\s+(?:has\s+|had\s+)?(?:just\s+)?(?:started|begun|began|came|arrived|is here|has come)\b|\b(?:got|started|had)\s+my period\b|\bi(?:'ve| have)?\s+started\s+(?:my\s+)?(?:period|bleeding|menstruating)\b/i.exec(text);
  const end = /\b(?:my period|period)\s+(?:has\s+|had\s+)?(?:just\s+)?(?:ended|stopped|finished|is over|has gone)\b|\bperiod (?:is |was )?over\b/i.exec(text);
  if (!start && !end) return null;
  if (start && !end) {
    dayAndClock(times, found, 'periodStart', null);
    const intensity = INTENSITY_WORDS.find(([pattern]) => pattern.test(text) && !/\bspotting\b/i.test(pattern.source));
    if (intensity) put(found, 'bleedingIntensity', intensity[1], intensity[0].exec(text)![0]);
    return found;
  }
  return null;
}

function readPeriodEnd(text: string, times: TimeMention[]): Found | null {
  if (!/\b(?:my period|period)\s+(?:has\s+|had\s+)?(?:just\s+)?(?:ended|stopped|finished|is over|has gone)\b|\bperiod (?:is |was )?over\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  dayAndClock(times, found, 'periodEnd', null);
  return found;
}

function readBleedingDay(text: string, times: TimeMention[]): Found | null {
  if (!/\b(?:spotting|bleeding)\b/i.test(text)) return null;
  if (/\bperiod\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  const intensity = INTENSITY_WORDS.find(([pattern]) => pattern.test(text));
  if (intensity) put(found, 'intensity', intensity[1], intensity[0].exec(text)![0]);
  dayAndClock(times, found, 'day', null);
  return found;
}

/** The name of a medicine in her list that she wrote, or the only active one when she wrote only "my medication". */
function matchMedicine(text: string, medications: ReaderContext['medications']): { id: string; name: string; words: string } | null {
  const lower = text.toLowerCase();
  const hits = medications.filter((medication) => {
    const first = medication.name.toLowerCase().split(/[\s,(]+/)[0];
    return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
  });
  if (hits.length === 1) {
    const first = hits[0].name.toLowerCase().split(/[\s,(]+/)[0];
    return { ...hits[0], words: new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').exec(text)![0] };
  }
  if (hits.length > 1) return null;
  const generic = /\b(?:my|the)\s+(?:medication|medicine|meds?|pills?|tablets?)\b/i.exec(text);
  if (generic && medications.length === 1) return { ...medications[0], words: generic[0] };
  return null;
}

function readDose(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!/\bi\s+(?:have\s+|'ve\s+)?(?:just\s+)?(?:took|taken|take)\b|\bjust\s+took\b|\btook\s+(?:my|the)\b/i.test(text)) return null;
  const mentionsMedicine = /\b(?:medication|medicine|meds?|pills?|tablets?)\b/i.test(text) || context.medications.some((medication) => new RegExp(`\\b${medication.name.toLowerCase().split(/[\s,(]+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
  if (!mentionsMedicine) return null;
  // "10 tablets of insulin": a medicine she names that is not in her list is not a dose she can record here
  const named = /\b(?:tablets?|pills?|capsules?|injections?|doses?|units?|drops?)\s+of\s+([a-z][a-z-]{2,})/i.exec(text);
  if (named && !context.medications.some((medication) => medication.name.toLowerCase().startsWith(named[1].toLowerCase()))) return null;
  const found: Found = { fields: { status: 'TAKEN' }, quotes: { status: /\b(?:took|taken|take)\b/i.exec(text)![0] } };
  const medicine = matchMedicine(text, context.medications);
  if (medicine) {
    put(found, 'medicationId', medicine.id, medicine.words);
    put(found, 'medicationName', medicine.name, medicine.words);
  }
  const amount = /\b(\d+(?:\.\d+)?)\s*(mg|mcg|µg|g|ml|iu)\b/i.exec(text);
  if (amount) {
    put(found, 'doseAmount', Number(amount[1]), amount[0]);
    put(found, 'doseUnit', amount[2].toLowerCase() === 'iu' ? 'IU' : amount[2].toLowerCase() === 'ml' ? 'mL' : amount[2].toLowerCase(), amount[0]);
  }
  const now = /\b(?:just now|just took|a moment ago|right now)\b/i.exec(text);
  if (now) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: context.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(context.now);
    const get = (type: string) => parts.find((part) => part.type === type)!.value;
    put(found, 'takenDay', `${get('year')}-${get('month')}-${get('day')}`, now[0]);
    put(found, 'takenTime', `${get('hour')}:${get('minute')}`, now[0]);
  } else {
    dayAndClock(times, found, 'takenDay', 'takenTime');
    // a clock time without a day: today only if she wrote "today" is already handled above; otherwise it is asked
  }
  return found;
}

function readSleep(text: string, times: TimeMention[]): Found | null {
  if (!/\b(?:slept|sleep|sleeping|nap|napped)\b/i.test(text) || !/\bi\b|\bmy\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  const hours = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+and\s+a\s+half)?\s*(?:hours?|hrs?|h)\b(?:\s*(?:and\s*)?(?:(\d{1,2})\s*(?:minutes?|mins?)))?/i.exec(text);
  const minutes = /\b(\d{1,3})\s*(?:minutes?|mins?)\b/i.exec(text);
  if (hours) {
    const n = /^\d/.test(hours[1]) ? Number(hours[1]) : WORD_NUMBERS[hours[1].toLowerCase()];
    const extra = /and a half/i.test(hours[0]) ? 30 : hours[2] ? Number(hours[2]) : 0;
    put(found, 'durationMinutes', Math.round(n * 60 + extra), hours[0]);
  } else if (minutes) put(found, 'durationMinutes', Number(minutes[1]), minutes[0]);
  const quality: Array<[RegExp, string]> = [[/\b(?:badly|poorly|terribly|restless(?:ly)?|barely)\b/i, 'POOR'], [/\b(?:well|soundly|great|deeply)\b/i, 'GOOD'], [/\b(?:okay|ok|fine|so-so|alright)\b/i, 'FAIR']];
  const hit = quality.find(([pattern]) => pattern.test(text));
  if (hit) put(found, 'quality', hit[1], hit[0].exec(text)![0]);
  dayAndClock(times, found, 'startedDay', null);
  // a night she names and nothing about how long or how is not a sleep record ("no sleep" as a guess at a headache's cause is not one either)
  return found.fields.durationMinutes !== undefined || found.fields.quality !== undefined ? found : null;
}

function readDrink(text: string, times: TimeMention[]): Found | null {
  const amount = /\b(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?|l|litres?|liters?|fl\s*oz|oz)\b/i.exec(text);
  if (!amount || !/\b(?:drank|drink|drinking|had|finished|water|tea|coffee|juice|milk)\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  const raw = amount[2].toLowerCase().replace(/\s+/g, '');
  const unit = raw.startsWith('m') ? 'mL' : raw === 'l' || raw.startsWith('lit') ? 'L' : 'fl oz';
  put(found, 'amount', Number(amount[1]), amount[0]);
  put(found, 'unit', unit, amount[0]);
  const drink = /\b(water|tea|coffee|juice|milk|coconut water|lemonade|soup|smoothie)\b/i.exec(text);
  if (drink) put(found, 'drink', drink[1].toLowerCase(), drink[0]);
  dayAndClock(times, found, 'occurredDay', null);
  return found;
}

function readWeight(text: string, times: TimeMention[]): Found | null {
  const match = /\b(?:i\s+weigh(?:ed)?|my\s+weight\s+(?:is|was)|weighed\s+in\s+at|weight\s+(?:is|was)|i\s+am|i'm)\s+(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|lbs?|pounds?)\b/i.exec(text);
  if (!match) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'value', Number(match[1]), match[0]);
  put(found, 'unit', /^k/i.test(match[2]) ? 'kg' : 'lb', match[2]);
  dayAndClock(times, found, 'measuredDay', null);
  return found;
}

const MEAL_WORDS: Array<[RegExp, string]> = [[/\bbreakfast\b/i, 'BREAKFAST'], [/\blunch\b/i, 'LUNCH'], [/\b(?:dinner|supper)\b/i, 'DINNER'], [/\bsnack(?:s|ed)?\b/i, 'SNACK']];

function readFood(text: string, times: TimeMention[]): Found | null {
  const meal = MEAL_WORDS.find(([pattern]) => pattern.test(text));
  const ate = /\b(?:i\s+)?(?:ate|eaten|had|having|snacked on|grabbed)\s+(.{3,160}?)(?=\s+(?:for|at|with my|today|yesterday|last night|this morning|and i|but)\b|[.,;!]|$)/i.exec(text);
  // "had" alone is too common ("I had a headache"): it needs a meal word, or the plain verb "ate"
  if (!ate || (!meal && !/\b(?:ate|eaten|snacked)\b/i.test(text))) return null;
  if (/\b(?:headache|migraine|cramps?|pain|period|nausea|dizz\w+|fever|cough|trouble|problem|bad night)\b/i.test(ate[1])) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'description', ate[1].trim(), ate[1]);
  if (meal) put(found, 'mealType', meal[1], meal[0].exec(text)![0]);
  dayAndClock(times, found, 'occurredDay', null);
  return found;
}

const ACTIVITY_PATTERN = /\b(?:went (?:for )?(?:a |an )?(walk|run|jog|swim|cycle|bike ride|ride|hike)|(walked|ran|jogged|swam|cycled|hiked|danced|exercised)|did (?:some |a |an )?(yoga|pilates|zumba|workout|cardio|strength training|weights|stretching|hiit|aerobics)|(worked out)|played (tennis|badminton|football|cricket|basketball|squash)|(yoga|pilates|gym))\b/i;

function readActivity(text: string, times: TimeMention[]): Found | null {
  // a plain count she gives ("6,000 steps"); a goal or a wish is not a count
  const counted = /\b(\d{1,3}(?:,\d{3})+|\d{1,6})\s*steps\b/i.exec(text);
  const wished = /\b(?:want|wanted|plan|planning|should|will|going to|goal|target|aim|can't|cannot|couldn't|didn't)\b/i.test(text);
  const match = ACTIVITY_PATTERN.exec(text) ?? (counted && !wished && /\b(?:did|got|took|made|logged?|done)\b/i.test(text) ? counted : null);
  if (!match || (wished && !/\b(?:did|went|walked|ran)\b/i.test(text))) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'name', match === counted ? 'walking' : (match.slice(1).find(Boolean) ?? match[0]).toLowerCase(), match[0]);
  const steps = counted && !wished ? Number(counted[1].replace(/,/g, '')) : 0;
  if (counted && steps >= 1 && steps <= 100000) put(found, 'steps', steps, counted[0]);
  const minutes = minutesOf(text);
  const length = /\b(?:for\s+)?(?:\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:and\s+a\s+half\s+)?(?:hours?|hrs?|h|minutes?|mins?)\b|\bhalf an? hour\b/i.exec(text);
  if (minutes && length) put(found, 'durationMinutes', minutes, length[0]);
  const effort: Array<[RegExp, string]> = [[/\b(?:vigorous|intense|hard|tough|brutal|heavy|strenuous)\b/i, 'VIGOROUS'], [/\b(?:moderate|steady|brisk)\b/i, 'MODERATE'], [/\b(?:light|easy|gentle|slow|relaxed|leisurely)\b/i, 'LIGHT']];
  const level = effort.find(([pattern]) => pattern.test(text));
  if (level) put(found, 'effort', level[1], level[0].exec(text)![0]);
  dayAndClock(times, found, 'startedDay', null);
  return found;
}

function readBloodPressure(text: string, times: TimeMention[]): Found | null {
  const match = /\b(?:bp|blood pressure)\b[^.]{0,40}?(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})\b/i.exec(text);
  if (!match) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'systolic', Number(match[1]), match[0]);
  put(found, 'diastolic', Number(match[2]), match[0]);
  dayAndClock(times, found, 'measuredDay', null);
  return found;
}

function readBodyMeasurement(text: string, times: TimeMention[]): Found | null {
  const found: Found = { fields: {}, quotes: {} };
  const temperature = /\b(?:body\s+)?temp(?:erature)?\b(?!\s*\(?basal)[^.]{0,30}?(\d{2,3}(?:\.\d{1,2})?)\s*(°\s*[cf]\b|degrees?\s*(?:celsius|fahrenheit|c|f)\b|celsius|fahrenheit|[cf]\b)/i.exec(text);
  const glucose = /\b(?:blood\s+)?(?:sugar|glucose)\b[^.]{0,30}?(\d{1,3}(?:\.\d)?)\s*(mg\s*\/\s*dl|mmol\s*\/\s*l|mg per dl)/i.exec(text);
  const heart = /\b(?:heart\s*rate|pulse|resting heart rate)\b[^.]{0,30}?(\d{2,3})\s*(?:bpm|beats(?:\s+per\s+minute)?)?\b/i.exec(text);
  const height = /\b(?:i\s*(?:am|'m)\s+|my\s+height\s+(?:is|was)\s+|height\s*(?:is|was)?\s*)(\d{2,3}(?:\.\d{1,2})?)\s*(cm|centimet(?:re|er)s?|m(?![a-z])|metres?|meters?|in(?:ch(?:es)?)?\b)\s*(?:tall)?/i.exec(text);
  if (temperature && !/\b(?:bbt|basal)\b/i.test(text)) {
    const unit = /f/i.test(temperature[2].replace(/\bdegrees?\b/i, '')) ? '°F' : '°C';
    put(found, 'measureType', 'BODY_TEMPERATURE', temperature[0]);
    put(found, 'value', Number(temperature[1]), temperature[0]);
    put(found, 'bodyUnit', unit, temperature[2]);
  } else if (glucose) {
    put(found, 'measureType', 'BLOOD_GLUCOSE', glucose[0]);
    put(found, 'value', Number(glucose[1]), glucose[0]);
    put(found, 'bodyUnit', /mmol/i.test(glucose[2]) ? 'mmol/L' : 'mg/dL', glucose[2]);
  } else if (heart) {
    put(found, 'measureType', 'HEART_RATE', heart[0]);
    put(found, 'value', Number(heart[1]), heart[0]);
    put(found, 'bodyUnit', 'bpm', heart[0]);
  } else if (height && /\b(?:tall|height)\b/i.test(text)) {
    put(found, 'measureType', 'HEIGHT', height[0]);
    put(found, 'value', Number(height[1]), height[0]);
    put(found, 'bodyUnit', /^c/i.test(height[2]) ? 'cm' : /^m(?:etre|eter)?s?$|^m$/i.test(height[2]) ? 'm' : 'in', height[2]);
  } else return null;
  dayAndClock(times, found, 'measuredDay', null);
  return found;
}

function readFertility(text: string, times: TimeMention[]): Found | null {
  const found: Found = { fields: {}, quotes: {} };
  const bbt = /\b(?:bbt|basal(?:\s+body)?\s+temp(?:erature)?)\b[^\d.]{0,25}(\d{2,3}(?:\.\d{1,2})?)\s*(°\s*[cf]\b|degrees?\s*(?:celsius|fahrenheit|c|f)\b|celsius|fahrenheit|[cf]\b)?/i.exec(text);
  const mucus = /\b(?:cervical\s+)?(?:mucus|discharge)\b/i.test(text);
  const test = /\b(?:ovulation|opk|lh)\s*(?:test|strip|kit)?\b|\bovulation\s+test\b/i.test(text);
  if (bbt) {
    put(found, 'obsType', 'BASAL_BODY_TEMPERATURE', bbt[0]);
    put(found, 'temperature', Number(bbt[1]), bbt[0]);
    if (bbt[2]) put(found, 'temperatureUnit', /f/i.test(bbt[2].replace(/\bdegrees?\b/i, '')) ? 'FAHRENHEIT' : 'CELSIUS', bbt[2]);
  } else if (mucus) {
    put(found, 'obsType', 'CERVICAL_MUCUS', /\b(?:cervical\s+)?(?:mucus|discharge)\b/i.exec(text)![0]);
    const words: Array<[RegExp, string]> = [[/\begg[\s-]?white\b|\braw egg\b|\bstretchy\b/i, 'EGG_WHITE'], [/\bwatery\b|\bwet\b/i, 'WATERY'], [/\bcreamy\b|\blotion\b/i, 'CREAMY'], [/\bsticky\b|\btacky\b|\bgummy\b/i, 'STICKY'], [/\bdry\b|\bnothing\b/i, 'DRY']];
    const hit = words.find(([pattern]) => pattern.test(text));
    if (hit) put(found, 'result', hit[1], hit[0].exec(text)![0]);
  } else if (test) {
    put(found, 'obsType', 'OVULATION_TEST', /\b(?:ovulation|opk|lh)\s*(?:test|strip|kit)?\b/i.exec(text)![0]);
    const outcome: Array<[RegExp, string]> = [[/\bpositive\b|\bsurge\b/i, 'POSITIVE'], [/\bnegative\b/i, 'NEGATIVE'], [/\binvalid\b|\bno control line\b/i, 'INVALID'], [/\binconclusive\b|\bunclear\b/i, 'INCONCLUSIVE']];
    const hit = outcome.find(([pattern]) => pattern.test(text));
    if (hit) put(found, 'result', hit[1], hit[0].exec(text)![0]);
  } else return null;
  dayAndClock(times, found, 'observedDay', null);
  return found;
}

/** A journal entry only when she says it is one: "journal:", "note to self", "write this in my journal". The entry is her words as she wrote them. */
function readJournal(text: string, times: TimeMention[]): Found | null {
  const trigger = JOURNAL_TRIGGER.exec(text);
  if (!trigger) return null;
  const content = text.replace(/^\s*(?:dear diary|journal(?: entry)?\s*[:,-]|note to self\s*[:,-]?)\s*/i, '').trim();
  if (content.length < 3) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'content', content, content);
  dayAndClock(times, found, 'occurredDay', null);
  return found;
}

/** A PMDD day: only for a woman who has the PMDD page on, and only when she names the condition or says at least two of the five things, each with how much. */
function readPmddDay(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!context.modules?.has('pmdd')) return null;
  const read = readPmddItems(text);
  const named = /\bpmdd\b|\bpremenstrual\b|\bpmt\b|\bpms\b/i.test(text);
  const count = Object.keys(read.fields).length;
  if (count === 0 || (!named && count < 2)) return null;
  const found: Found = { fields: { ...read.fields } as DraftFields, quotes: { ...read.quotes } };
  dayAndClock(times, found, 'day', null);
  return found;
}

/** A day she and her partner tried to conceive: only when she has switched the attempts log on, and only when she says it plainly. */
function readAttemptDay(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!context.modules?.has('attempts')) return null;
  if (!/\b(?:we|i)\s+tried\s+(?:to conceive|for a baby|to get pregnant)\b|\btried to (?:conceive|get pregnant)\b|\btrying to conceive (?:today|tonight)\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  dayAndClock(times, found, 'day', null);
  return found;
}

function readPregnancyTest(text: string, times: TimeMention[]): Found | null {
  if (!/\b(?:pregnancy|preg|home)\s+(?:test|stick)\b/i.test(text) || /\bovulation\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  const outcome: Array<[RegExp, string]> = [[/\bpositive\b/i, 'POSITIVE'], [/\bnegative\b/i, 'NEGATIVE'], [/\binvalid\b/i, 'INVALID'], [/\bunclear\b|\binconclusive\b/i, 'UNCLEAR']];
  const hit = outcome.find(([pattern]) => pattern.test(text));
  if (hit) put(found, 'result', hit[1], hit[0].exec(text)![0]);
  dayAndClock(times, found, 'day', null);
  return found;
}

/** Starting to try for a baby, or stopping, pausing: the second changes the period she has open. */
function readTrying(text: string, times: TimeMention[]): Found | null {
  const start = /\b(?:we|i)(?:'ve| have)?\s+(?:started|begun|began)\s+(?:trying|to try)\b|\bstarted trying\b/i.exec(text);
  const end = /\b(?:we|i)(?:'ve| have)?\s+(?:stopped|paused|given up|decided to stop|taking a break from)\s+(?:trying|to try)\b|\b(?:stopped|paused) trying\b/i.exec(text);
  if (!start && !end) return null;
  const found: Found = { fields: {}, quotes: {} };
  if (start && !end) {
    dayAndClock(times, found, 'startedOn', null);
    return { ...found, fields: { ...found.fields, __kind: 'TRYING_START' } as DraftFields };
  }
  dayAndClock(times, found, 'endedOn', null);
  const ending: Array<[RegExp, string]> = [[/\bpregnant\b|\bpositive\b/i, 'PREGNANT'], [/\bpaus(?:ed|e)\b|\bbreak\b/i, 'PAUSED'], [/\bstopped\b|\bgiven up\b|\bdecided to stop\b/i, 'STOPPED']];
  const reason = ending.find(([pattern]) => pattern.test(text));
  if (reason) put(found, 'ending', reason[1], reason[0].exec(text)![0]);
  return { ...found, fields: { ...found.fields, __kind: 'TRYING_END' } as DraftFields };
}

export const MILESTONE_CUE = /\b(?:heartbeat|first kick|felt (?:the baby|her|him|them|it) (?:move|kick)|kicked|quickening|first scan|anomaly scan|dating scan|\d+[- ]week scan|found out|baby shower|nursery|first time (?:i|we)|booked|told (?:my|the)|gender reveal)\b/i;

function clauseWords(text: string, index: number): string {
  const before = Math.max(text.lastIndexOf('.', index), text.lastIndexOf('!', index), text.lastIndexOf(';', index));
  const after = [text.indexOf('.', index), text.indexOf('!', index), text.indexOf(';', index)].filter((position) => position >= 0);
  return text.slice(before + 1, after.length > 0 ? Math.min(...after) : text.length).trim();
}

function readMilestone(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!context.modules?.has('pregnancy')) return null;
  const cue = MILESTONE_CUE.exec(text);
  if (!cue) return null;
  const clause = clauseWords(text, cue.index);
  // a milestone is a short thing in her words; a long account is not squeezed into a title
  if (clause.length < 3 || clause.length > 120) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'title', clause, clause);
  dayAndClock(times, found, 'day', null);
  return found;
}

export const BODY_CHANGES: Array<[string, RegExp]> = [
  ['SWELLING', /\b(?:swollen|swelling|swell(?:s|ed)?)\b/i],
  ['BELLY', /\b(?:bump|belly|tummy)\b[^.]{0,30}\b(?:growing|bigger|larger|showing|popped|dropped|bigger)\b/i],
  ['BREASTS', /\bbreasts?\b[^.]{0,30}\b(?:bigger|larger|heavier|tender|sore|changed|leaking)\b|\b(?:bigger|larger|heavier) breasts\b/i],
  ['SKIN', /\bstretch marks?\b|\bskin\b[^.]{0,25}\b(?:darker|glowing|dry|itchy|clearer|changed|breaking out)\b|\blinea nigra\b|\bdarker (?:line|patches)\b/i],
  ['HAIR', /\bhair\b[^.]{0,25}\b(?:thicker|thinner|shedding|fuller|falling)\b/i],
  ['ENERGY', /\b(?:more|less|no|little|low|lots of)\s+energy\b|\benergy\b[^.]{0,20}\b(?:back|returned|low|gone|better)\b/i],
];

function readBodyChange(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!context.modules?.has('pregnancy')) return null;
  const hit = BODY_CHANGES.find(([, pattern]) => pattern.test(text));
  if (!hit) return null;
  const clause = clauseWords(text, hit[1].exec(text)!.index);
  if (clause.length < 3 || clause.length > 500) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'category', hit[0], hit[1].exec(text)![0]);
  put(found, 'note', clause, clause);
  dayAndClock(times, found, 'day', null);
  return found;
}

/** How her pregnancy is dated, in her words: a clinical statement. Only for a woman with a pregnancy that is ongoing, and only by FEMME's rules. */
function readPregnancyDating(text: string, times: TimeMention[], context: ReaderContext): Found | null {
  if (!context.modules?.has('pregnancy')) return null;
  const found: Found = { fields: {}, quotes: {} };
  const future = findTimes(text, context.now, context.zone, { future: true }).filter((mention) => mention.kind === 'DAY');
  const lmp = /\b(?:my\s+)?(?:last (?:menstrual )?period|lmp)\s+(?:was\s+|started\s+|began\s+|first day was\s+)?(?:on\s+)?/i.exec(text);
  const due = /\b(?:due date|due on|i(?:'m| am) due|expected date|edd)\b/i.exec(text);
  const scan = /\b(?:scan|ultrasound|sonogram)\b/i.exec(text);
  const weeks = /\b(\d{1,2})\s*weeks?(?:\s*(?:and\s*)?(\d)\s*days?)?\b/i.exec(text);
  const ivf = /\b(?:embryo\s+)?transfer\b|\bivf\b/i.exec(text);
  const embryo = /\b(\d)\s*[- ]?day\s*(?:embryo|blastocyst|transfer)\b/i.exec(text);
  if (lmp && !scan && !due) {
    const day = times.find((mention) => mention.kind === 'DAY' && mention.start >= lmp.index);
    put(found, 'basis', 'LAST_PERIOD', lmp[0]);
    if (day?.date) put(found, 'basisDate', day.date, day.text);
  } else if (due) {
    const day = future.find((mention) => mention.start >= due.index);
    put(found, 'basis', 'CLINICIAN_DUE_DATE', due[0]);
    if (day?.date) put(found, 'basisDate', day.date, day.text);
  } else if (scan && weeks) {
    put(found, 'basis', 'ULTRASOUND', scan[0]);
    put(found, 'ageDays', Number(weeks[1]) * 7 + (weeks[2] ? Number(weeks[2]) : 0), weeks[0]);
    const day = times.find((mention) => mention.kind === 'DAY');
    if (day?.date) put(found, 'basisDate', day.date, day.text);
  } else if (ivf && embryo) {
    put(found, 'basis', 'IVF_TRANSFER', ivf[0]);
    put(found, 'ageDays', Number(embryo[1]), embryo[0]);
    const day = times.find((mention) => mention.kind === 'DAY');
    if (day?.date) put(found, 'basisDate', day.date, day.text);
  } else return null;
  return found;
}

function readCheckIn(text: string, times: TimeMention[]): Found | null {
  const rated = /\b(mood|energy|fatigue|stress)\b[^.!]*?\b([1-5])\s*(?:\/\s*5|out of 5)\b/i.exec(text);
  const level = /\bstress(?:ed)?\b[^.!]*?\b(low|moderate|high)\b|\b(low|moderate|high)\s+stress\b/i.exec(text);
  const feeling = /\bi(?:'m| am| feel|'ve been feeling| have been feeling)\s+(?:very |really |so |a bit |quite )?(tired|exhausted|stressed|anxious|sad|low|down|happy|energetic)\b/i.exec(text);
  const found: Found = { fields: {}, quotes: {} };
  if (rated) {
    put(found, 'kind', rated[1].toUpperCase(), rated[1]);
    put(found, 'rating', Number(rated[2]), rated[0]);
  } else if (level) {
    put(found, 'kind', 'STRESS', 'stress');
    put(found, 'stressLevel', (level[1] ?? level[2]).toUpperCase(), level[0]);
  } else if (feeling) {
    const word = feeling[1].toLowerCase();
    // the check-in is chosen by her word; her words are kept as the note, and the rating is asked, never inferred
    const kind = ['tired', 'exhausted'].includes(word) ? 'FATIGUE' : ['stressed', 'anxious'].includes(word) ? 'STRESS' : ['energetic'].includes(word) ? 'ENERGY' : 'MOOD';
    put(found, 'kind', kind, feeling[1]);
    put(found, 'note', feeling[0], feeling[0]);
  } else return null;
  dayAndClock(times, found, 'occurredDay', null);
  return found;
}

/** "My headache is gone", "the migraine I logged yesterday has stopped": a change to a symptom she already has, not a new one. */
const SYMPTOM_OVER = /\b(?:is|are|has|have|was|were|had)\s+(?:now\s+|just\s+)?(?:gone|stopped|ended|finished|passed|over)\b|\bwent away\b|\bcleared up\b|\bhas gone\b|\bis gone\b|\bgone away\b|\b(?<!to |i |not )(?:stopped|ended|finished)\b(?!\s+(?:taking|my|the|using|me|from|working|it from))/i;
const NEW_EPISODE = /\bi(?:'ve| have)?\s+(?:had|got)\b|\bstarted\b|\bbegan\b|\bsince\b|\bwoke up with\b|\bgot a\b/i;

function readSymptomUpdate(text: string, times: TimeMention[]): Found | null {
  const name = SYMPTOM_PATTERN.exec(text);
  const over = SYMPTOM_OVER.exec(text);
  if (!name || !over || NEW_EPISODE.test(text) || !/\b(?:my|the)\b/i.test(text)) return null;
  const found: Found = { fields: {}, quotes: {} };
  put(found, 'name', name[1].toLowerCase().replace(/^(headache|migraine)s$/, '$1'), name[0]);
  // "I logged yesterday" says which record; a day after the end words says when it ended
  const logged = /\b(?:i\s+(?:logged|recorded|told you about|entered|noted)|from|of)\b/i.exec(text);
  const dayTimes = times.filter((mention) => mention.kind === 'DAY');
  const endDay = dayTimes.find((mention) => mention.start >= over.index);
  const refDay = dayTimes.find((mention) => mention !== endDay && (!logged || mention.start >= logged.index));
  if (refDay?.date) put(found, 'referenceDay', refDay.date, refDay.text);
  if (endDay?.date) put(found, 'endedDay', endDay.date, endDay.text);
  return found;
}

const MODULE_OF: Record<string, readonly string[]> = { MIGRAINE: ['migraine'], PAIN: ['endometriosis', 'adenomyosis'], SKIN_HAIR: ['pcos'] };
const MODULE_NAME: Record<string, string> = { MIGRAINE: 'migraine', PAIN: 'endometriosis or adenomyosis', SKIN_HAIR: 'PCOS' };

/** What she said about the symptom beyond its name, for the condition pages that take it: only those switched on, and she is told about the rest. */
export function attachDetails(found: Found, text: string, context: ReaderContext | undefined): void {
  const term = typeof found.fields.name === 'string' ? detailTerm(found.fields.name) : null;
  if (!term) return;
  const read: DetailReading = term.group === 'MIGRAINE' ? readMigraineDetails(text) : term.group === 'PAIN' ? readPainDetails(text) : readSkinHairAreas(text);
  if (Object.keys(read.fields).length === 0) return;
  const on = (MODULE_OF[term.group] ?? []).some((key) => context?.modules?.has(key));
  if (!on) {
    found.notices = [`The ${MODULE_NAME[term.group]} page is not switched on for you, so I left out the details you gave. The symptom itself is kept.`];
    return;
  }
  for (const name of DETAIL_FIELDS[term.group]) {
    if (read.fields[name] !== undefined) {
      found.fields[name] = read.fields[name];
      found.quotes[name] = read.quotes[name];
    }
  }
}

/** The clause of the text a symptom word sits in: from the last break before it to the next one. */
function clauseAround(text: string, index: number): string {
  const before = Math.max(text.lastIndexOf(',', index), text.lastIndexOf(';', index), text.lastIndexOf('.', index), text.lastIndexOf(' but ', index), text.lastIndexOf(' and ', index));
  const after = [text.indexOf(',', index), text.indexOf(';', index), text.indexOf('.', index), text.indexOf(' but ', index), text.indexOf(' and ', index)].filter((position) => position >= 0);
  return text.slice(before + 1, after.length > 0 ? Math.min(...after) : text.length);
}

function readSymptom(text: string, times: TimeMention[], context?: ReaderContext): Found | null {
  // "my fatigue is 3 out of 5" is a check-in, not a symptom
  if (/\b[1-5]\s*(?:\/\s*5|out of 5)\b/i.test(text)) return null;
  // the first symptom she mentions as something happening to her: not a negation, and not one that is getting better
  const name = [...text.matchAll(new RegExp(SYMPTOM_PATTERN.source, 'gi'))].find((match) => {
    const clause = clauseAround(text, match.index!);
    if (/\b(?:no|not|without|never)\s+(?:\w+\s+){0,2}(?:headache|migraine|cramps?|nausea|pain)\b/i.test(clause)) return false;
    // someone else's, or something she read: not hers
    if (/\b(?:my\s+(?:sister|mother|mum|mom|father|dad|brother|daughter|son|friend|partner|husband|wife|colleague|grandmother|aunt|cousin|boss|neighbou?r)|she|he|they|someone|people|women|everyone)\b/i.test(clause) || /\bi\s+(?:read|heard|saw|was told|learned)\b|\b(?:is|are) common\b/i.test(clause)) return false;
    return !(/\b(?:better|improving|improved|easing|eased|settling|less\s+\w+)\b/i.test(clause) && !/\b(?:worse|started|began|since)\b/i.test(clause));
  });
  if (!name) return null;
  const found: Found = { fields: {}, quotes: {} };
  // a plural of these two is the same symptom; her own words stay in the quote
  put(found, 'name', name[1].toLowerCase().replace(/^(headache|migraine)s$/, '$1'), name[0]);
  const severity = SEVERITY_WORDS.find(([pattern]) => pattern.test(text));
  if (severity) put(found, 'severity', severity[1], severity[0].exec(text)![0]);
  const pain = /\b(?:pain|it|severity|score|level)\b[^.!]*?\b(10|[0-9])\s*(?:\/\s*10|out of 10)\b|\b(10|[0-9])\s*(?:\/\s*10|out of 10)\b/i.exec(text);
  if (pain) put(found, 'painScore', Number(pain[1] ?? pain[2]), pain[0]);
  const part = BODY_PATTERN.exec(text);
  if (part) put(found, 'bodyLocation', part[1].toLowerCase(), part[0]);
  // when it started: the first day she named, and the end only when she said it stopped
  const ended = /\b(?:stopped|ended|went away|has gone|is gone|gone)\b/i.exec(text);
  const dayTimes = times.filter((mention) => mention.kind === 'DAY');
  const endMention = ended ? dayTimes.find((mention) => mention.start > ended.index - 1) : undefined;
  const startMention = dayTimes.find((mention) => mention !== endMention);
  if (startMention?.date) {
    put(found, 'startedDay', startMention.date, startMention.text);
    const at = times.find((mention) => mention.kind === 'CLOCK' && Math.abs(mention.start - startMention.end) < 25);
    if (at) put(found, 'startedTime', clock(at.hh!, at.mm!), at.text);
  }
  if (endMention?.date && endMention.date >= (found.fields.startedDay as string ?? '')) put(found, 'endedDay', endMention.date, endMention.text);
  attachDetails(found, text, context);
  return found;
}

/**
 * A value that does not fit its field is dropped, never repaired; a day after today is not recorded (the services refuse it too, and the
 * time words never give one: this is the second line).
 */
export function cleanFound(kind: DraftKind, found: Found, todayDay: string | undefined): void {
  const spec = KINDS[kind].fields;
  for (const name of Object.keys(found.fields)) {
    const future = /Day$|^(periodStart|periodEnd|day|startedOn|endedOn)$/.test(name) && todayDay !== undefined && (found.fields[name] as string) > todayDay;
    if (!spec[name] || !fitsField(spec[name], found.fields[name]) || future) {
      delete found.fields[name];
      delete found.quotes[name];
    }
  }
}

/** The trying reader finds a start or an end; each kind takes only its own. */
function asTrying(kind: 'TRYING_START' | 'TRYING_END', found: Found | null): Found | null {
  if (!found || found.fields.__kind !== kind) return null;
  const { __kind: _kind, ...fields } = found.fields;
  return { ...found, fields: fields as DraftFields };
}

/** What must survive checking for a statement to be a record of that kind: at least one of these. */
const ANCHORS: Record<DraftKind, readonly string[]> = {
  CHECK_IN_CREATE: ['trackingKind'], CHECK_INS_PAUSE_ALL: ['stated'], MEDICATION_REMINDER: ['medicationId'], QUIET_HOURS: ['quietEnabled'], UNIT_PREFERENCE: ['weightUnit'], PERSONALISATION_PREFERENCE: ['prefKey'],
  LIFESTYLE_PROFILE: ['activityLevel', 'dietPattern', 'typicalSleepHours', 'sleepQuality', 'smokingStatus', 'alcoholUse', 'occupationStress'], REPRODUCTIVE_HISTORY: ['menarcheAgeYears'], MEDICATION_SCHEDULE: ['medicationId'],
  EPISODE_MARK: ['symptomId', 'marked'], MIGRAINE_MEDICINE: ['response'], PAIN_MEDICINE: ['response'],
  NO_HORMONAL_MEDICINES: ['stated'], PERIODS_STOPPED: [], SECTION_NONE: ['section'], ALLERGY_ASSESSMENT: ['assessment'], PREGNANCY_ENTRY: ['status'], CORRECTION: [], HEALTH_EVENT: ['title'], HEALTH_GOAL: ['customText'], CONDITION: ['name'], ALLERGY: ['substance'], FAMILY_HISTORY: ['conditionText'], MEDICINE: ['name'], MEDICATION_REACTION: ['medicationId'], CONTRACEPTION: [], LIFE_STAGE: ['stage'],
  ATTEMPT_DAY: [], PREGNANCY_TEST: [], TRYING_START: [], TRYING_END: [], PREGNANCY_MILESTONE: ['title'], PREGNANCY_BODY_CHANGE: ['category'], PREGNANCY_DATING: ['basis'],
  PMDD_DAY: ['irritability', 'anxiety', 'lowMood', 'dayAffected', 'lifeAffected'], SYMPTOM: ['name'], SYMPTOM_UPDATE: ['name'], PERIOD: [], PERIOD_END: [], BLEEDING_DAY: [], MEDICINE_DOSE: ['status'], SLEEP: ['durationMinutes', 'quality', 'startedDay'],
  CHECK_IN: ['kind'], DRINK: ['amount'], WEIGHT: ['value'], FOOD: ['description'], ACTIVITY: ['name'], BLOOD_PRESSURE: ['systolic'], BODY_MEASUREMENT: ['value'],
  FERTILITY_OBSERVATION: ['obsType'], JOURNAL: ['content'],
};

/**
 * Reads one statement. Kinds are tried in a fixed order; the first that matches is prepared and the others are named. Returns null for
 * a question, an instruction, or a statement with nothing FEMME can record (it is then answered as a question is).
 */
export function readStatement(text: string, context: ReaderContext): ReadDraft | null {
  // a change to something she confirmed in the last day is read first: it is short and says nothing else
  if (context.recent && context.recent.length > 0) {
    const correction = readCorrection(text, context.recent, context.now, context.zone);
    if (correction) {
      const found: Found = { fields: correction.fields, quotes: correction.quotes };
      cleanFound('CORRECTION', found, findTimes('today', context.now, context.zone)[0]?.date);
      // a value the record could not hold is dropped, as for any other draft; with nothing left it is not a correction
      // a unit with no amount (the amount was out of range) says nothing
      if (found.fields.unit !== undefined && found.fields.amount === undefined && found.fields.value === undefined) { delete found.fields.unit; delete found.quotes.unit; }
      if (Object.keys(found.fields).length > 0) return { kind: 'CORRECTION', fields: found.fields, quotes: found.quotes, alsoMentioned: [], correctsDraftId: correction.correctsDraftId };
    }
  }
  if ((!looksLikeStatement(text) && !JOURNAL_TRIGGER.test(text) && !(HEADACHE_MARK.test(text) && context.modules?.has('migraine')) && !ACTION_TRIGGER.test(text)) || text.length > 2000) return null;
  const times = findTimes(text, context.now, context.zone);
  const readers: Array<[DraftKind, () => Found | null]> = [
    ['PERIOD_END', () => readPeriodEnd(text, times)],
    ['PERIOD', () => readPeriod(text, times)],
    ['SYMPTOM_UPDATE', () => readSymptomUpdate(text, times)],
    ['MEDICINE_DOSE', () => readDose(text, times, context)],
    ['BLEEDING_DAY', () => readBleedingDay(text, times)],
    ['JOURNAL', () => readJournal(text, times)],
    ['CHECK_IN_CREATE', () => readCheckInCreate(text)],
    ['CHECK_INS_PAUSE_ALL', () => readPauseAll(text)],
    ['MEDICATION_REMINDER', () => readMedicationReminder(text, context)],
    ['QUIET_HOURS', () => readQuietHours(text)],
    ['UNIT_PREFERENCE', () => readUnitPreference(text)],
    ['PERSONALISATION_PREFERENCE', () => readPersonalisationPreference(text)],
    ['MEDICATION_SCHEDULE', () => readSchedule(text, context)],
    ['LIFESTYLE_PROFILE', () => readLifestyle(text)],
    ['REPRODUCTIVE_HISTORY', () => readFirstPeriod(text)],
    ['EPISODE_MARK', () => readEpisodeMark(text, times, context)],
    ['MIGRAINE_MEDICINE', () => readMedicineResponse(text, context, 'MIGRAINE')],
    ['PAIN_MEDICINE', () => readMedicineResponse(text, context, 'PAIN')],
    ['ALLERGY_ASSESSMENT', () => readAllergyAssessment(text, context, times)],
    ['PREGNANCY_ENTRY', () => readPregnancyEntry(text, context)],
    ['SECTION_NONE', () => readSectionNone(text)],
    ['NO_HORMONAL_MEDICINES', () => readNoHormonal(text)],
    ['PERIODS_STOPPED', () => { const found = readPeriodsStopped(text, times); if (!found) return null; const { stated: _stated, ...rest } = found.fields; return { ...found, fields: rest, quotes: Object.fromEntries(Object.entries(found.quotes).filter(([name]) => name !== 'stated')) }; }],
    ['LIFE_STAGE', () => readLifeStage(text, context, times)],
    ['CONTRACEPTION', () => readContraception(text, context)],
    ['ALLERGY', () => readAllergy(text)],
    ['CONDITION', () => readCondition(text, context)],
    ['FAMILY_HISTORY', () => readFamilyHistory(text)],
    ['MEDICATION_REACTION', () => readMedicationReaction(text, context, times)],
    ['MEDICINE', () => readMedicine(text, context, times)],
    ['HEALTH_GOAL', () => readGoal(text)],
    ['HEALTH_EVENT', () => readHealthEvent(text, times)],
    ['PMDD_DAY', () => readPmddDay(text, times, context)],
    ['PREGNANCY_DATING', () => readPregnancyDating(text, times, context)],
    ['PREGNANCY_TEST', () => readPregnancyTest(text, times)],
    ['TRYING_START', () => asTrying('TRYING_START', readTrying(text, times))],
    ['TRYING_END', () => asTrying('TRYING_END', readTrying(text, times))],
    ['ATTEMPT_DAY', () => readAttemptDay(text, times, context)],
    ['PREGNANCY_BODY_CHANGE', () => readBodyChange(text, times, context)],
    ['PREGNANCY_MILESTONE', () => readMilestone(text, times, context)],
    ['BLOOD_PRESSURE', () => readBloodPressure(text, times)],
    ['FERTILITY_OBSERVATION', () => readFertility(text, times)],
    ['BODY_MEASUREMENT', () => readBodyMeasurement(text, times)],
    ['SLEEP', () => readSleep(text, times)],
    ['DRINK', () => readDrink(text, times)],
    ['WEIGHT', () => readWeight(text, times)],
    ['ACTIVITY', () => readActivity(text, times)],
    ['FOOD', () => readFood(text, times)],
    ['CHECK_IN', () => readCheckIn(text, times)],
    ['SYMPTOM', () => readSymptom(text, times, context)],
  ];
  const todayDay = findTimes('today', context.now, context.zone)[0]?.date;
  const hits: Array<[DraftKind, Found]> = [];
  for (const [kind, read] of readers) {
    const found = read();
    if (!found) continue;
    cleanFound(kind, found, todayDay);
    // a statement whose defining value was dropped (a weight of 0, a drink with no amount) is not a record of that kind
    if (ANCHORS[kind].length > 0 && !ANCHORS[kind].some((name) => found.fields[name] !== undefined)) continue;
    hits.push([kind, found]);
  }
  // the reaction in an allergy, or to a medicine, is that statement and not also a symptom she has
  if (hits.some(([kind]) => kind === 'ALLERGY' || kind === 'MEDICATION_REACTION')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'SYMPTOM'));
  // her stage of life is not also read from the reason she gives for something else she says (trying, a test, a dating)
  if (hits.some(([kind]) => ['TRYING_END', 'TRYING_START', 'PREGNANCY_TEST', 'PREGNANCY_DATING', 'PREGNANCY_MILESTONE', 'PERIOD', 'PERIOD_END', 'CONTRACEPTION'].includes(kind))) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'LIFE_STAGE'));
  // a stage of life, a diagnosis or a family history already says what it says: the name of the condition is not also a symptom she has
  if (hits.some(([kind]) => kind === 'CONDITION' || kind === 'FAMILY_HISTORY')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'HEALTH_EVENT' && kind !== 'SYMPTOM'));
  // the migraine or pain a medicine is said to have helped is not also a new symptom, a dose or a medicine she started
  if (hits.some(([kind]) => kind === 'EPISODE_MARK' || kind === 'MIGRAINE_MEDICINE' || kind === 'PAIN_MEDICINE')) hits.splice(0, hits.length, ...hits.filter(([kind]) => !['SYMPTOM', 'MEDICINE_DOSE', 'MEDICINE', 'HEALTH_EVENT', 'MEDICATION_REACTION'].includes(kind)));
  // "the ibuprofen helped my migraine" says how a medicine worked: it is not a symptom she reports
  if (/\b(?:helped|worked|eased|didn'?t help|did not help|didn'?t work|no effect)\b[^.]{0,25}\b(?:my|the)\s+(?:\w+\s+)?(?:migraine|headache|pain|cramps?)\b/i.test(text)) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'SYMPTOM'));
  // an action on a reminder or a setting is not also a record: not a symptom, a sleep, a drink, a dose, a weight or a check-in she is logging
  if (hits.some(([kind]) => ['CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE', 'PERSONALISATION_PREFERENCE'].includes(kind))) hits.splice(0, hits.length, ...hits.filter(([kind]) => ['CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE', 'PERSONALISATION_PREFERENCE'].includes(kind)));
  // a schedule, a habit or a first period is not also a dose, a medicine she started, a symptom or a food
  if (hits.some(([kind]) => kind === 'MEDICATION_SCHEDULE')) hits.splice(0, hits.length, ...hits.filter(([kind]) => !['MEDICINE_DOSE', 'MEDICINE', 'SYMPTOM', 'ACTIVITY', 'FOOD', 'SLEEP', 'DRINK'].includes(kind)));
  if (hits.some(([kind]) => kind === 'LIFESTYLE_PROFILE')) hits.splice(0, hits.length, ...hits.filter(([kind]) => !['SYMPTOM', 'ACTIVITY', 'FOOD', 'SLEEP', 'DRINK', 'CHECK_IN', 'CONDITION', 'JOURNAL'].includes(kind)));
  if (hits.some(([kind]) => kind === 'REPRODUCTIVE_HISTORY')) hits.splice(0, hits.length, ...hits.filter(([kind]) => !['PERIOD', 'PERIOD_END', 'SYMPTOM', 'BLEEDING_DAY'].includes(kind)));
  // an earlier pregnancy that ended is not also her stage of life, a procedure, or a symptom; a section with nothing to list is not also a condition or an allergy
  if (hits.some(([kind]) => kind === 'PREGNANCY_ENTRY')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'LIFE_STAGE' && kind !== 'HEALTH_EVENT' && kind !== 'SYMPTOM' && kind !== 'PREGNANCY_MILESTONE'));
  if (hits.some(([kind]) => kind === 'SECTION_NONE' || kind === 'ALLERGY_ASSESSMENT' || kind === 'NO_HORMONAL_MEDICINES' || kind === 'PERIODS_STOPPED')) hits.splice(0, hits.length, ...hits.filter(([kind]) => !['ALLERGY', 'CONTRACEPTION', 'MEDICINE', 'FAMILY_HISTORY', 'CONDITION', 'PERIOD', 'PERIOD_END', 'HEALTH_EVENT', 'SYMPTOM'].includes(kind)));
  // what she uses to prevent pregnancy is not also a medicine she started
  if (hits.some(([kind]) => kind === 'CONTRACEPTION')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'MEDICINE'));
  // a dating is not also a milestone; a change in her body in pregnancy is not also a symptom or a check-in of the same words
  if (hits.some(([kind]) => kind === 'PREGNANCY_DATING')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'PREGNANCY_MILESTONE' && kind !== 'PERIOD' && kind !== 'PERIOD_END'));
  if (hits.some(([kind]) => kind === 'PREGNANCY_BODY_CHANGE')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'SYMPTOM' && kind !== 'CHECK_IN'));
  // the same words as a PMDD day are not also a mood check-in
  if (hits.some(([kind]) => kind === 'PMDD_DAY')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'CHECK_IN'));
  // the same words as a symptom that is over cannot also be a new symptom
  if (hits.some(([kind]) => kind === 'SYMPTOM_UPDATE')) hits.splice(0, hits.length, ...hits.filter(([kind]) => kind !== 'SYMPTOM'));
  if (hits.length === 0) return null;
  // a message about more than one thing: the rules cannot tell which day word belongs to which, so they keep none (the model points at the
  // right words for each, or she is asked); a wrong day would be worse than a question
  if (hits.length > 1) {
    for (const [, found] of hits) {
      for (const name of Object.keys(found.fields)) {
        if (/(?:Day|Time)$|^(?:periodStart|periodEnd|day|startedOn|endedOn|basisDate|diagnosedOn|assessedOn|endedWhen|lastPeriodOn|startsOn|doseTimes)$/.test(name)) {
          delete found.fields[name];
          delete found.quotes[name];
        }
      }
    }
  }
  const [kind, found] = hits[0];
  return { kind, fields: found.fields, quotes: found.quotes, alsoMentioned: hits.slice(1).map(([other]) => other), ...(found.notices ? { notices: found.notices } : {}), ...(found.targetAllergyId ? { targetAllergyId: found.targetAllergyId } : {}) };
}

/** Parses her answer to the one thing FEMME asked. Returns null when it cannot (the message is then read as a new one). */
export function readAnswer(field: string, text: string, context: ReaderContext): { skip: true } | { values: DraftFields; quotes: Record<string, string> } | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 200) return null;
  if (/^(?:skip|no|none|i don'?t know|dont know|not sure|never ?mind|pass)\.?$/i.test(trimmed)) return { skip: true };
  // an answer is short and is not a question: "what is severe pain?" is a new message, not the word "severe"
  if (trimmed.includes('?') || QUESTION_START.test(trimmed) || trimmed.split(/\s+/).length > 8) return null;
  const times = findTimes(trimmed, context.now, context.zone);
  const values: DraftFields = {};
  const quotes: Record<string, string> = {};
  const set = (name: string, value: string | number, words: string) => { values[name] = value; quotes[name] = words; };
  const dayOf = (target: string, timeTarget?: string) => {
    const day = times.find((mention) => mention.kind === 'DAY');
    if (!day?.date) return;
    set(target, day.date, day.text);
    const at = times.find((mention) => mention.kind === 'CLOCK');
    if (at && timeTarget) set(timeTarget, clock(at.hh!, at.mm!), at.text);
  };
  switch (field) {
    case 'startedDay': dayOf('startedDay', 'startedTime'); break;
    case 'endedDay': {
      const justNow = /^(?:just now|now|a moment ago|right now)\.?$/i.exec(trimmed);
      if (justNow) set('endedDay', findTimes('today', context.now, context.zone)[0].date!, justNow[0]);
      else dayOf('endedDay', 'endedTime');
      break;
    }
    case 'target': dayOf('targetDay'); break;
    case 'observedDay': dayOf('observedDay'); break;
    case 'startedOn': {
      // a day, or a month or a year when that is all she knows (for what is written as a partial date)
      const date = findPartial(trimmed, context.now, context.zone);
      if (date) set('startedOn', date.value, date.words);
      break;
    }
    case 'lastPeriodOn': dayOf('lastPeriodOn'); break;
    case 'startsOn': {
      const tomorrow = /\btomorrow\b/i.exec(trimmed);
      const today = findTimes('today', context.now, context.zone)[0]?.date;
      if (tomorrow && today) {
        const date = new Date(`${today}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + 1);
        set('startsOn', date.toISOString().slice(0, 10), tomorrow[0]);
        break;
      }
      const day = findTimes(trimmed, context.now, context.zone, { future: true }).find((mention) => mention.kind === 'DAY');
      if (day?.date) set('startsOn', day.date, day.text);
      break;
    }
    case 'frequency': {
      if (/\b(?:every day|daily|each day|everyday)\b/i.test(trimmed)) set('frequency', 'DAILY', trimmed);
      else if (weekdaysIn(trimmed).length > 0 || /\bweekly\b/i.test(trimmed)) {
        set('frequency', 'WEEKLY', trimmed);
        if (weekdaysIn(trimmed).length > 0) set('weekdays', weekdaysIn(trimmed).join(','), trimmed);
      }
      break;
    }
    case 'weekdays': {
      const days = weekdaysIn(trimmed);
      if (days.length > 0) set('weekdays', days.join(','), trimmed);
      break;
    }
    case 'atTime': case 'quietStart': case 'quietEnd': {
      const times = clockTimes(trimmed);
      if (times.length === 1) set(field, times[0].value, times[0].words);
      break;
    }
    case 'leadMinutes': {
      const minutes = /^\s*(\d{1,3})\s*(?:minutes?|mins?)?\s*$/i.exec(trimmed);
      if (minutes && Number(minutes[1]) <= 120) set('leadMinutes', Number(minutes[1]), minutes[0]);
      break;
    }
    case 'doseTimes': {
      const times = clockTimes(trimmed);
      if (times.length > 0 && times.length <= 4) set('doseTimes', times.map((time) => time.value).join(', '), trimmed);
      break;
    }
    case 'endedWhen': {
      const date = findPartial(trimmed, context.now, context.zone);
      if (date) set('endedWhen', date.value, date.words);
      break;
    }
    case 'diagnosedOn': {
      const date = findPartial(trimmed, context.now, context.zone);
      if (date) set('diagnosedOn', date.value, date.words);
      break;
    }
    case 'category': {
      const category: Array<[string, RegExp]> = [['DRUG', /\b(?:drug|medicine|medication|tablet)\b/i], ['FOOD', /\bfood\b/i], ['ENVIRONMENTAL', /\benvironment(?:al)?\b|\bpollen\b|\bdust\b/i], ['INSECT', /\binsect\b|\bsting\b/i], ['LATEX', /\blatex\b/i], ['OTHER', /^(?:other|something else)\.?$/i]];
      const hit = category.find(([, pattern]) => pattern.test(trimmed));
      if (hit) set('category', hit[0], hit[1].exec(trimmed)![0]);
      break;
    }
    case 'assertion': {
      if (/\b(?:had a reaction|reacted|reaction|yes)\b/i.test(trimmed)) set('assertion', 'REACTION_REPORTED', trimmed);
      else if (/\b(?:suspect|only|just a suspicion|not sure|think|maybe|no)\b/i.test(trimmed)) set('assertion', 'SUSPECTED', trimmed);
      break;
    }
    case 'relative': {
      const names: Array<[string, RegExp]> = [['MATERNAL_GRANDMOTHER', /\bmaternal\s+grand(?:mother|ma)\b/i], ['MATERNAL_GRANDFATHER', /\bmaternal\s+grand(?:father|pa)\b/i], ['PATERNAL_GRANDMOTHER', /\bpaternal\s+grand(?:mother|ma)\b/i], ['PATERNAL_GRANDFATHER', /\bpaternal\s+grand(?:father|pa)\b/i], ['MOTHER', /\b(?:mother|mum|mom)\b/i], ['FATHER', /\b(?:father|dad)\b/i], ['SISTER', /\bsister\b/i], ['BROTHER', /\bbrother\b/i], ['DAUGHTER', /\bdaughter\b/i], ['SON', /\bson\b/i], ['AUNT', /\baunt|auntie\b/i], ['UNCLE', /\buncle\b/i], ['COUSIN', /\bcousin\b/i]];
      const hit = names.find(([, pattern]) => pattern.test(trimmed));
      if (hit) set('relative', hit[0], hit[1].exec(trimmed)![0]);
      break;
    }
    case 'method': {
      const methods: Array<[string, RegExp]> = [['PROGESTOGEN_ONLY_PILL', /\bmini[- ]?pill\b|\bprogest\w+[- ]only\b/i], ['COMBINED_PILL', /\bcombined\b/i], ['HORMONAL_IUD', /\bhormonal\b|\bmirena\b|\bkyleena\b/i], ['COPPER_IUD', /\bcopper\b/i], ['IMPLANT', /\bimplant\b/i], ['INJECTION', /\binjection\b|\bdepo\b/i], ['PATCH', /\bpatch\b/i], ['VAGINAL_RING', /\bring\b/i], ['CONDOM', /\bcondoms?\b/i], ['DIAPHRAGM', /\bdiaphragm\b/i]];
      const hit = methods.find(([, pattern]) => pattern.test(trimmed));
      if (hit) set('method', hit[0], hit[1].exec(trimmed)![0]);
      break;
    }
    case 'endedOn': dayOf('endedOn'); break;
    case 'basisDate': {
      const future = findTimes(trimmed, context.now, context.zone, { future: true }).find((mention) => mention.kind === 'DAY');
      if (future?.date) set('basisDate', future.date, future.text);
      break;
    }
    case 'ageDays': {
      const w = /(\d{1,2})\s*weeks?(?:\s*(?:and\s*)?(\d)\s*days?)?/i.exec(trimmed);
      const e = /^(\d)\s*[- ]?day(?:\s*(?:embryo|blastocyst))?$/i.exec(trimmed);
      if (w) set('ageDays', Number(w[1]) * 7 + (w[2] ? Number(w[2]) : 0), w[0]);
      else if (e) set('ageDays', Number(e[1]), e[0]);
      break;
    }
    case 'mealType': {
      const meal = MEAL_WORDS.find(([pattern]) => pattern.test(trimmed));
      if (meal) set('mealType', meal[1], meal[0].exec(trimmed)![0]);
      else if (/^(?:other|something else|a meal)\.?$/i.test(trimmed)) set('mealType', 'OTHER', trimmed);
      break;
    }
    case 'result': {
      const words: Array<[RegExp, string]> = [[/\begg[\s-]?white\b|\braw egg\b|\bstretchy\b/i, 'EGG_WHITE'], [/\bwatery\b/i, 'WATERY'], [/\bcreamy\b/i, 'CREAMY'], [/\bsticky\b/i, 'STICKY'], [/\bdry\b/i, 'DRY'], [/\bpositive\b/i, 'POSITIVE'], [/\bnegative\b/i, 'NEGATIVE'], [/\binvalid\b/i, 'INVALID'], [/\binconclusive\b/i, 'INCONCLUSIVE'], [/\bunclear\b/i, 'UNCLEAR']];
      const hit = words.find(([pattern]) => pattern.test(trimmed));
      if (hit) set('result', hit[1], hit[0].exec(trimmed)![0]);
      break;
    }
    case 'measurementMethod': {
      const method: Array<[RegExp, string]> = [[/\boral(?:ly)?\b|\bmouth\b/i, 'ORAL'], [/\bvagina(?:l|lly)?\b/i, 'VAGINAL'], [/\brectal(?:ly)?\b/i, 'RECTAL'], [/\bwearable\b|\bwatch\b|\bring\b|\bband\b/i, 'WEARABLE'], [/^(?:other|something else)\.?$/i, 'OTHER']];
      const hit = method.find(([pattern]) => pattern.test(trimmed));
      if (hit) set('measurementMethod', hit[1], hit[0].exec(trimmed)![0]);
      break;
    }
    case 'temperature': {
      const temp = /^(\d{2,3}(?:\.\d{1,2})?)\s*(°\s*[cf]|degrees?\s*(?:celsius|fahrenheit|c|f)|celsius|fahrenheit|[cf])$/i.exec(trimmed);
      if (temp) {
        set('temperature', Number(temp[1]), temp[0]);
        set('temperatureUnit', /f/i.test(temp[2].replace(/degrees?/i, '')) ? 'FAHRENHEIT' : 'CELSIUS', temp[2]);
      }
      break;
    }
    case 'systolic': {
      const pair = /^(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})$/i.exec(trimmed);
      if (pair) { set('systolic', Number(pair[1]), pair[0]); set('diastolic', Number(pair[2]), pair[0]); }
      break;
    }
    case 'periodStart': case 'periodEnd': case 'day': case 'occurredDay': case 'measuredDay': dayOf(field); break;
    case 'takenDay': dayOf('takenDay', 'takenTime'); break;
    case 'takenTime': {
      const now = /^(?:just now|now|a moment ago|right now)\.?$/i.exec(trimmed);
      if (now) {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: context.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(context.now);
        const get = (type: string) => parts.find((part) => part.type === type)!.value;
        set('takenDay', `${get('year')}-${get('month')}-${get('day')}`, now[0]);
        set('takenTime', `${get('hour')}:${get('minute')}`, now[0]);
      } else {
        const at = times.find((mention) => mention.kind === 'CLOCK');
        if (at) set('takenTime', clock(at.hh!, at.mm!), at.text);
      }
      break;
    }
    case 'severity': {
      const level = SEVERITY_WORDS.find(([pattern]) => pattern.test(trimmed));
      const score = /^(?:about |around |roughly |it was |it's |its |a |an )*(10|[0-9])(?:\s*(?:\/\s*10|out of 10))?\.?$/i.exec(trimmed);
      if (level) set('severity', level[1], level[0].exec(trimmed)![0]);
      else if (score) set('painScore', Number(score[1]), score[0]);
      break;
    }
    case 'intensity': case 'bleedingIntensity': {
      const hit = INTENSITY_WORDS.find(([pattern]) => pattern.test(trimmed));
      if (hit) set(field, hit[1], hit[0].exec(trimmed)![0]);
      break;
    }
    case 'rating': {
      const n = /^(?:about |around |roughly |it was |it's |its |a |an )*([1-5])(?:\s*(?:\/\s*5|out of 5))?\.?$/i.exec(trimmed);
      if (n) set('rating', Number(n[1]), n[0]);
      break;
    }
    case 'medicationId': {
      const medicine = matchMedicine(trimmed, context.medications);
      if (medicine && !/^(?:my|the)\s/i.test(medicine.words)) { set('medicationId', medicine.id, medicine.words); set('medicationName', medicine.name, medicine.words); }
      break;
    }
    case 'sleepDetail': {
      const read = readSleep(`I slept ${trimmed}`, []);
      if (read?.fields.durationMinutes !== undefined) set('durationMinutes', read.fields.durationMinutes as number, read.quotes.durationMinutes);
      if (read?.fields.quality !== undefined) set('quality', read.fields.quality as string, read.quotes.quality);
      break;
    }
    default: return null;
  }
  return Object.keys(values).length > 0 ? { values, quotes } : null;
}
