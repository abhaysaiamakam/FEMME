// Turns her medicines, their times and what she marked into a pill box for one day. Pure: no calls and no clock of its own.
// Nothing is judged or advised: a dose she did not mark is only "not marked".
import { shift } from './day.js';
import { clock, due, localDay, localTime } from './log.js';
import { dayWord } from './measures.js';

/** The words for each form, and its drawing in a 48 by 48 box: the shape, the part in a second colour, and one line on it. */
export const FORM = {
  TABLET: ['Tablet', 'M24 9a15 15 0 1 1 0 30 15 15 0 0 1 0-30z', '', 'M14 24h20'], CAPSULE: ['Capsule', 'M15 16a9 9 0 0 1 18 0v16a9 9 0 0 1-18 0z', 'M15 16a9 9 0 0 1 18 0v8H15z', 'M15 24h18'],
  LIQUID: ['Liquid', 'M18 7h12v7l5 6v18a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3V20l5-6z', 'M13 25h22v9H13z', 'M18 13h12'], DROPS: ['Drops', 'M24 7c7 9 11 14 11 20a11 11 0 0 1-22 0c0-6 4-11 11-20z', '', 'M18.500 28a5.500 5.500 0 0 0 5.500 5.500'],
  INJECTION: ['Injection', 'M18.500 13h11v21h-11z', 'M18.500 24h11v10h-11z', 'M24 34v9M24 13V6M18.500 6h11'], INHALER: ['Inhaler', 'M14 7h12v13h9v19H14z', 'M14 7h12v9H14z', 'M14 20h12'],
  PATCH: ['Patch', 'M14 10h20a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z', 'M17 17h14v14H17z', ''], CREAM: ['Cream', 'M13 7h22l-4 26H17z', 'M18 33h12v8H18z', 'M13 12h22'],
  RING: ['Ring', 'M24 9a15 15 0 1 1 0 30 15 15 0 0 1 0-30zM24 16a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', '', ''], IMPLANT: ['Implant', 'M21 8h6v32h-6z', '', ''], PESSARY: ['Pessary', 'M24 7c6 5 9 12 9 20v11H15V27c0-8 3-15 9-20z', '', ''],
};
export const FORMS = Object.keys(FORM);
export const COLOUR = ['#f6d9a8', '#ee8d73', '#c8b2e8', '#f3bd48', '#9ccab6', '#f2a9b8'];
export const PARTS = [['Morning', '08:00', 'M4 17h16M7 17a5 5 0 0 1 10 0M12 5v3M5 9l2 2M19 9l-2 2'], ['Afternoon', '14:00', 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2'], ['Evening', '19:00', 'M4 15h16M7 15a5 5 0 0 1 10 0M8 19h8'], ['Night', '21:30', 'M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z']];
export const HOW = [['DAILY', 'Every day'], ['SELECTED_DAYS', 'Some days'], ['EVERY_N_DAYS', 'Every few days'], ['AS_NEEDED', 'When I need it']];
export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LONG = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
const lower = (w) => w.replace(/^[TY]/, (c) => c.toLowerCase());

/** Morning from 4 am, afternoon from noon, evening from 5 pm, night from 9 pm. */
export const partOf = (time) => { const h = Number(time.slice(0, 2)); return h < 4 || h >= 21 ? 3 : h < 12 ? 0 : h < 17 ? 1 : 2; };
const hm = (value) => new Date(value).toTimeString().slice(0, 5);
export const timeWord = (time) => clock(localTime('2026-01-01', time));

// ---- when she takes it
/** Her plan from now on: the newest one still running, or about to start. Null when no plan is running. */
export function planOf(med, now) {
  const open = running(med, now);
  return open.find((s) => s.frequencyType !== 'AS_NEEDED') ?? open[0] ?? null;
}
const running = (med, now) => med.schedules.filter((s) => s.isActive && (!s.endsAt || (new Date(s.endsAt) > now && localDay(s.endsAt) > localDay(now)))).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
export const isLive = (med) => med.status === 'ACTIVE';
/** Taken by her own judgement, not by the clock. */
export const byNeed = (med, now) => { const p = planOf(med, now); return !p || p.frequencyType === 'AS_NEEDED'; };
export function planWords(med, now) {
  const p = planOf(med, now), today = localDay(now);
  if (!p) return 'No times set';
  if (p.frequencyType === 'AS_NEEDED') return 'When you need it';
  if (p.frequencyType === 'ONCE') return `Once, ${lower(dayWord(localDay(p.startsAt), today))}, ${clock(p.startsAt)}`;
  const days = p.frequencyType === 'DAILY' ? 'Every day' : p.frequencyType === 'EVERY_N_DAYS' ? `Every ${p.intervalDays} days` : and([...p.daysOfWeek].sort().map((d) => LONG[d - 1])), from = localDay(p.startsAt);
  return `${days}, ${and(p.timesOfDay.map(timeWord))}${from > today ? `, from ${from === shift(today, 1) ? 'tomorrow' : dayWord(from, today)}` : ''}`;
}
export const goneWords = (med, today) => { const on = med.endedOn?.precision === 'DAY' || med.endedOn?.precision === 'DATETIME' ? localDay(med.endedOn.precision === 'DAY' ? `${med.endedOn.value.slice(0, 10)}T12:00:00` : med.endedOn.value) : null, word = { PAUSED: 'Paused', COMPLETED: 'Finished' }[med.status] ?? 'Stopped'; return on ? `${word} ${on === today || on === shift(today, -1) ? lower(dayWord(on, today)) : `on ${dayWord(on, today)}`}` : word; };

// ---- one day in the box
const dayOfDose = (d) => localDay(d.scheduledFor ?? d.takenAt ?? d.recordedAt);
const stateOf = (dose) => ({ TAKEN: 'T', SKIPPED: 'S' })[dose?.status] ?? '';
function slots(med, day) {
  const ended = med.endedOn?.value?.slice(0, 10);
  if (!isLive(med) && (!ended || day >= ended)) return [];
  if (med.startedOn?.precision === 'DAY' && day < med.startedOn.value.slice(0, 10)) return []; // the backend keeps no dose from before she started
  const seen = new Set();
  return med.schedules.filter((s) => due(s, day)).flatMap((s) => (s.frequencyType === 'ONCE' ? [new Date(s.startsAt)] : s.timesOfDay.map((t) => localTime(day, t))).filter((at) => at >= new Date(s.startsAt) && (!s.endsAt || at <= new Date(s.endsAt))).map((at) => ({ at, scheduleId: s.id })))
    .filter((x) => !seen.has(+x.at) && seen.add(+x.at)).sort((a, b) => a.at - b.at);
}
/** Every dose of a day, in order: those due by their times, and anything else she marked, so nothing she marked is hidden. */
export function linesOf(meds, day, now) {
  return meds.flatMap((med) => {
    const mine = med.doses.filter((d) => dayOfDose(d) === day), used = new Set(), out = slots(med, day).map((s) => { const dose = mine.find((d) => d.scheduledFor && +new Date(d.scheduledFor) === +s.at) ?? null; if (dose) used.add(dose.id); return { med, ...s, dose, later: s.at > now, extra: false }; });
    const loose = mine.filter((d) => !d.scheduledFor && stateOf(d)).sort((a, b) => dayTime(a) - dayTime(b));
    for (const line of out) if (!line.dose && loose.length) { line.dose = loose.shift(); used.add(line.dose.id); }
    // an open time waits while an earlier one is open too: a dose taken early is kept without its time, so it fills the first open one
    out.forEach((line, i) => { line.wait = line.later && out.slice(0, i).some((x) => !stateOf(x.dose)); });
    return [...out, ...mine.filter((d) => !used.has(d.id) && stateOf(d)).map((dose) => ({ med, dose, at: new Date(dose.scheduledFor ?? dose.takenAt), scheduleId: null, later: false, wait: false, extra: true }))];
  }).map((l) => ({ ...l, st: stateOf(l.dose), part: partOf(hm(l.at)), key: `${l.med.id} ${l.extra ? l.dose.id : +l.at}` })).sort((a, b) => a.at - b.at || a.med.name.localeCompare(b.med.name));
}
const dayTime = (d) => +new Date(d.takenAt ?? d.recordedAt);
/** The part to open first: where something can be marked now, else what comes next, else the first with anything in it. */
export function firstPart(lines) {
  const open = lines.filter((l) => !l.st);
  return (open.find((l) => !l.later) ?? open[0] ?? lines[0])?.part ?? 0;
}
export const sumWords = (lines) => { const n = lines.filter((l) => !l.extra); return n.length ? `${n.filter((l) => l.st).length} of ${n.length} marked` : lines.length ? 'Only what you took when needed' : 'Nothing on this day'; };
/** A dose marked long after its time is kept at its time, so no time is claimed for it. */
export const doneWords = (l) => (l.st === 'S' ? 'Skipped' : l.dose?.takenAt && (+new Date(l.dose.takenAt) !== +l.at || (l.extra && !l.dose.scheduledFor)) ? `Taken at ${clock(l.dose.takenAt)}` : 'Taken');
/** What is sent for a dose. Marked within the hour, it was taken now; marked later, at its time. A time to come is never sent. */
export function doseBody(line, st, now) {
  const slot = line.scheduleId && !line.later ? { scheduleId: line.scheduleId, scheduledFor: line.at.toISOString() } : {};
  if (st === 'S') return { status: 'SKIPPED', ...slot };
  return { status: 'TAKEN', ...slot, takenAt: (line.later || (now >= line.at && now - line.at <= 36e5) ? now : line.at).toISOString() };
}
export const lastWords = (med, today) => { const t = med.doses.filter((d) => d.status === 'TAKEN' && d.takenAt).map((d) => d.takenAt).sort().at(-1); return t ? `Last taken ${lower(dayWord(localDay(t), today))}, ${clock(t)}` : 'Not taken yet'; };

// ---- adding and changing
export function formOf(med, now) {
  const p = med && planOf(med, now), how = !p ? (med ? '' : 'DAILY') : p.frequencyType === 'WEEKLY' ? 'SELECTED_DAYS' : p.frequencyType === 'ONCE' ? '' : p.frequencyType;
  return { med: med ?? null, name: med?.name ?? '', strength: med?.strength ?? '', form: med?.formCode ?? '', how, days: p?.daysOfWeek ?? [], every: p?.intervalDays ?? 2, times: p?.timesOfDay ?? [] };
}
/** Tapping a part of the day puts the medicine in, or takes out everything in that part. */
export const tapPart = (times, i) => (times.some((t) => t && partOf(t) === i) ? times.filter((t) => !t || partOf(t) !== i) : [...times, PARTS[i][1]].sort());
export function planProblem({ how, days, times }) {
  if (!how) return 'Choose how often you take it.';
  if (how === 'SELECTED_DAYS' && !days.length) return 'Choose at least one day.';
  if (how !== 'AS_NEEDED' && !times.length) return 'Tap at least one part of the day.';
  return how !== 'AS_NEEDED' && times.some((t) => !t) ? 'Set each time, or tap that part of the day to take it out.' : '';
}
const shape = ({ how, days, every, times }) => ({ frequencyType: how, timesOfDay: how === 'AS_NEEDED' ? [] : [...new Set(times)].sort(), daysOfWeek: how === 'SELECTED_DAYS' ? [...days].sort() : [], intervalDays: how === 'EVERY_N_DAYS' ? every : null });
/**
 * How to save new times without rewriting the days behind her. Null when nothing changed. `edit`: the plan began today
 * and nothing is marked, so it is simply corrected. Otherwise a new plan starts and the old one ends the moment before:
 * today, or tomorrow when she already marked a dose today, so a changed time never asks her to take today's again.
 */
export function planSteps(med, form, now, timezone) {
  const next = shape(form), today = localDay(now), old = med ? running(med, now) : [], p = old[0];
  const same = old.length === 1 && JSON.stringify(shape({ how: p.frequencyType === 'WEEKLY' ? 'SELECTED_DAYS' : p.frequencyType, days: p.daysOfWeek, every: p.intervalDays, times: p.timesOfDay })) === JSON.stringify(next);
  if (same) return null;
  const marked = med?.doses.some((d) => dayOfDose(d) === today && stateOf(d));
  if (old.length === 1 && (localDay(p.startsAt) > today || (localDay(p.startsAt) === today && !marked))) return { edit: p.id, body: next, end: [], drop: [] };
  let day = marked && old.length && p.frequencyType !== 'AS_NEEDED' ? shift(today, 1) : today;
  // only the time changed for "every 3 days": the days themselves stay the same
  if (p && next.frequencyType === 'EVERY_N_DAYS' && p.frequencyType === 'EVERY_N_DAYS' && p.intervalDays === next.intervalDays) { const from = day; while (!due({ ...p, endsAt: null }, day) && day < shift(from, 366)) day = shift(day, 1); }
  const begin = localTime(day, '00:00'), end = new Date(+begin - 1000);
  return { edit: null, body: { ...next, startsAt: begin.toISOString(), timezone }, day, end: old.filter((s) => new Date(s.startsAt) <= end).map((s) => ({ id: s.id, endsAt: end.toISOString() })), drop: old.filter((s) => new Date(s.startsAt) > end).map((s) => s.id) };
}

// ---- one medicine: four weeks as a blister pack, its reminders and what she noticed
const weekday = (day) => (new Date(`${day}T12:00:00`).getDay() + 6) % 7;
export const longDay = (day) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00`)).replace(',', '');
export const shortDay = (day, today) => dayWord(day, today).replace(/^(Today|Yesterday)$/, () => `${Number(day.slice(8))} ${new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(new Date(`${day}T12:00:00`)).slice(0, 3)}`);
/** Four whole weeks, Monday to Sunday, `back` packs before the one with today in it. */
export function packOf(med, back, today, now) {
  const from = shift(today, -weekday(today) - 21 - 28 * back), days = Array.from({ length: 28 }, (_, i) => { const day = shift(from, i); return { day, ahead: day > today, lines: linesOf([med], day, now) }; });
  const past = days.filter((d) => !d.ahead).flatMap((d) => d.lines).filter((l) => l.st || !l.later), n = (st) => past.filter((l) => l.st === st).length, first = [...med.schedules.map((s) => localDay(s.startsAt)), ...med.doses.map(dayOfDose)].sort()[0] ?? today;
  const timed = days.some((d) => d.lines.some((l) => !l.extra));
  return { days, from, to: back ? shift(from, 27) : today, first: from <= first, sum: !past.length ? 'Nothing marked yet' : timed ? `Taken ${n('T')}, skipped ${n('S')}, not marked ${n('')}` : n('T') === 1 ? 'Taken once' : `Taken ${n('T')} times`, timed };
}
export const dayWords = ({ day, lines }) => `${longDay(day)}: ${lines.length ? lines.map((l) => `${clock(l.at)} ${l.st === 'T' ? 'taken' : l.st ? 'skipped' : l.dose ? 'not confirmed' : 'not marked'}`).join(', ') : 'nothing'}`;

export const LEADS = [[0, 'On time'], [10, '10 min before'], [30, '30 min before'], [60, '1 hour before']];
export const HOURS = [[2, '2 hours'], [4, '4 hours'], [8, '8 hours'], [12, '12 hours']];
/** Her saved choice stays on show, also when it is not one of the usual ones. */
export const withOwn = (list, value, word) => (list.some(([v]) => v === value) ? list : [...list, [value, word(value)]].sort((a, b) => a[0] - b[0]));
/** When the next reminder should come: for the first dose she has not marked whose reminder is still ahead. */
export function nextReminder(med, lead, now) {
  for (let day = localDay(now), i = 0; i < 370; i += 1, day = shift(day, 1)) for (const l of linesOf([med], day, now)) if (!l.st && !l.extra && l.at - lead * 6e4 > now) return new Date(l.at - lead * 6e4);
  return null;
}
export function reminderWords(set, prefs, med, now) {
  if (!set.enabled) return 'Off';
  if (prefs.pausedAll) return 'Every reminder is paused';
  if (set.paused) return 'Paused for this medicine';
  const at = nextReminder(med, set.leadMinutes, now), today = localDay(now), day = at && localDay(at);
  return at ? `Next: ${day === today ? 'today' : day === shift(today, 1) ? 'tomorrow' : longDay(day)}, ${clock(at)}` : 'No more doses to come';
}
/** The dose a reminder is waiting on: the newest one sent in the last 12 hours that she has not answered. */
export function waiting(history, med, now) {
  if (!isLive(med)) return null;
  const r = history.filter((x) => x.status === 'SENT' && now - new Date(x.scheduledFor) < 12 * 36e5).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor))[0];
  if (!r) return null;
  const line = linesOf([med], localDay(r.scheduledFor), now).find((l) => !l.extra && +l.at === +new Date(r.scheduledFor));
  return line && !line.st ? { id: r.id, line } : null;
}

export const FEEL = ['Upset stomach', 'Constipation', 'Headache', 'Dizzy', 'Sleepy', 'Rash or itching', 'Bleeding changes', 'Something else'];
export const STRONG = [['MILD', 'Mild'], ['MODERATE', 'Moderate'], ['SEVERE', 'Severe']];
const OTHER = FEEL.at(-1);
/** A date as exact as she knew it; nothing when she did not say. */
export function sinceWords(on, today) {
  if (!on?.value || on.precision === 'UNKNOWN') return '';
  if (on.precision === 'YEAR') return on.value.slice(0, 4);
  if (on.precision === 'MONTH') return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(`${on.value.slice(0, 7)}-15T12:00:00`));
  return dayWord(dayFrom(on), today);
}
const dayFrom = (on) => (on?.precision === 'DAY' ? on.value.slice(0, 10) : on?.precision === 'DATETIME' ? localDay(on.value) : '');
export const noticedWords = (r, today) => { const on = sinceWords(r.startedOn, today), strong = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe', VERY_SEVERE: 'Very severe' }[r.severity] ?? ''; return [strong, on && `${strong ? 'from' : 'From'} ${lower(on)}`].filter(Boolean).join(', ') + (r.description ? `${strong || on ? '. ' : ''}${r.description}` : ''); };
export function noticeForm(r, today) {
  if (!r) return { feel: '', other: '', strong: '', when: 'today', date: '', text: '' };
  const day = dayFrom(r.startedOn), known = FEEL.includes(r.name) && r.name !== OTHER;
  return { feel: known ? r.name : OTHER, other: known ? '' : r.name, strong: r.severity ?? '', when: day === today ? 'today' : day === shift(today, -1) ? 'yesterday' : day ? 'other' : 'keep', date: day, text: r.description ?? '' };
}
/** What to save, or what is missing. "keep" is an older entry whose day is not exactly known: its date is left alone. */
export function noticeBody(f, today) {
  const name = f.feel === OTHER ? f.other.trim() : f.feel, day = { today, yesterday: shift(today, -1), other: f.date }[f.when];
  if (!name) return { error: f.feel ? 'Write what it was.' : 'Choose what you noticed.' };
  if (f.when !== 'keep' && !day) return { error: 'Choose the day it started.' };
  if (day > today) return { error: 'That day has not come yet.' };
  return { body: { name, severity: f.strong || null, description: f.text.trim() || null, ...(f.when === 'keep' ? {} : { startedOn: { value: day, precision: 'DAY' } }) } };
}

export const aboutOf = (med, today) => [['What it is for', med.reasonText], ['How to take it', med.instructions], ['Who gave it', med.prescribedBy], ['Taking it since', sinceWords(med.startedOn, today)]].filter(([, v]) => v);
export const aboutForm = (med) => ({ reasonText: med.reasonText ?? '', instructions: med.instructions ?? '', prescribedBy: med.prescribedBy ?? '', since: dayFrom(med.startedOn) });
/** Only what she changed. An emptied box is cleared. */
export function aboutBody(med, f) {
  const was = aboutForm(med), body = {};
  for (const k of ['reasonText', 'instructions', 'prescribedBy']) if (f[k].trim() !== was[k]) body[k] = f[k].trim() || null;
  if (f.since !== was.since) body.startedOn = f.since ? { value: f.since, precision: 'DAY' } : { value: null, precision: 'UNKNOWN' };
  return body;
}
