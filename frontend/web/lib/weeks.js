// Week by week: which week a day belongs to, her own notes about her body, and the date her weeks are counted from. Pure: no calls, no clock, nothing judged.
import { shift } from './day.js';
import { stageOf } from './pregnancy.js';

const DAY = 86_400_000, gap = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
/** The day her weeks are counted from, taken from the due date the server worked out. */
export const zeroOf = (due) => shift(due, -280);
export const weekOn = (day, due) => Math.floor(gap(zeroOf(due), day) / 7);
export const SPAN = [5, 40];
/** The weeks she can look at: the reading covers 5 to 40, and her own week is always one of them. */
export const rangeFor = (mine) => [Math.min(SPAN[0], mine), Math.max(SPAN[1], mine)];
/** How far the drawn belly has grown, 0 to 1. The same rule the symptom map uses. */
export const bellyAt = (week) => Math.min(1, Math.max(0, (week - 8) / 30));
export const PART_NAME = { early: 'First three months', middle: 'Middle three months', late: 'Last three months' };
export const partName = (week) => PART_NAME[stageOf(week)];

/** The server's own list. The places light up on the body; the last two belong to no one place. */
export const KINDS = [
  ['BELLY', 'Belly', ['tNav', 'tUp', 'pLow', 'tMidL', 'tMidR']], ['BREASTS', 'Breasts', ['bUOL', 'bUOR']], ['BACK_AND_HIPS', 'Back and hips', ['kLow', 'pHipL', 'pHipR']], ['SKIN', 'Skin', ['hCheekL', 'hCheekR', 'tFlankL', 'tFlankR']],
  ['HAIR', 'Hair', ['hTop']], ['SWELLING', 'Swelling', ['lAnkL', 'lAnkR', 'lFooL', 'lFooR']], ['ENERGY', 'Energy', []], ['OTHER', 'Something else', []],
];
export const kindName = (key) => KINDS.find(([k]) => k === key)?.[1] ?? 'Something else';
/** Where a tap on the whole body leads. */
export const kindAt = (part) => ({ head: 'HAIR', chest: 'BREASTS', tummy: 'BELLY', back: 'BACK_AND_HIPS' })[part] ?? (/^(arm|leg)/.test(part) ? 'SWELLING' : '');

/** Her notes up to the end of the chosen week light the body: that week’s own strongly, earlier ones softly. */
export function glowOf(notes, due, week) {
  const glow = {};
  for (const n of notes) {
    const at = weekOn(n.day, due);
    if (at > week) continue;
    for (const place of KINDS.find(([k]) => k === n.category)?.[2] ?? []) glow[place] = Math.max(glow[place] ?? 0, at === week ? 0.95 : 0.42);
  }
  return glow;
}
export const inWeek = (notes, due, week) => notes.filter((n) => weekOn(n.day, due) === week);
export const placeOf = (day, due) => { const w = weekOn(day, due); return w < 0 ? 'Before this pregnancy' : `Week ${w}`; };

/** Sudden swelling is one of the signs the reviewed pregnancy texts name, so it is said where she would write it down. */
export const careWith = (category, week) => (category === 'SWELLING' && week >= 13 ? 'Sudden swelling of your face or hands? Call your care team now. Do not wait.' : '');

// ---- the date her weeks are counted from
export const BASES = [['CLINICIAN_DUE_DATE', 'A due date I was given'], ['LAST_PERIOD', 'My last period'], ['ULTRASOUND', 'A scan'], ['IVF_TRANSFER', 'An IVF transfer']];
export const DATE_ASK = { CLINICIAN_DUE_DATE: 'What is the due date?', LAST_PERIOD: 'What was its first day?', ULTRASOUND: 'What day was the scan?', IVF_TRANSFER: 'What day was the transfer?' };
export const baseName = { CLINICIAN_DUE_DATE: 'Due date you were given', LAST_PERIOD: 'First day of your last period', ULTRASOUND: 'Your scan', IVF_TRANSFER: 'Your IVF transfer' };
const whole = (v) => /^\d{1,2}$/.test(String(v).trim());
/** What still needs fixing, in words, or ''. The server checks the rest. */
export function datingWrong({ basis, date, weeks, days, embryo }, today) {
  if (!basis) return 'Choose what you know.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return 'Choose the date.';
  if (basis !== 'CLINICIAN_DUE_DATE' && date > today) return 'That day is still to come. Check the date.';
  if (basis === 'ULTRASOUND' && (!whole(weeks) || (String(days).trim() && (!whole(days) || +days > 6)))) return 'Write how many weeks, and 0 to 6 days, the scan said.';
  if (basis === 'IVF_TRANSFER' && !embryo) return 'Choose how old the embryo was.';
  return '';
}
export const datingBody = ({ basis, date, weeks, days, embryo }) => ({ basis, basisDate: date, ...(basis === 'ULTRASOUND' ? { ageDays: +weeks * 7 + (+days || 0) } : basis === 'IVF_TRANSFER' ? { ageDays: +embryo } : {}) });

// ---- when it has ended
/** Her stage after it. A birth leads to recovery; anything else to a quiet Today. */
export const stageAfter = (outcome) => (outcome === 'LIVE_BIRTH' ? 'POSTPARTUM' : 'PREGNANCY_ENDED');
export const endBody = ({ out, own, date }, revision) => ({ status: 'ENDED', outcome: out, ...(out === 'OTHER' ? { outcomeDetail: own.trim() } : {}), ...(date ? { endedOn: { value: date, precision: 'DAY' } } : {}), expectedRevision: revision });
export const endWrong = ({ out, own, date }, today) => (!out ? 'Choose how it ended, or that you’d rather not say.' : out === 'OTHER' && !own.trim() ? 'Write it in your own words.' : date && date > today ? 'That day is still to come. Check the date.' : '');
