// The thinking behind Day details. Pure: no calls and no clock of its own. Every row is one of her records, or a plain count of them.
import { placesOf } from './areas.js';
import { FLOWS, FLUSHES, gap, many, range, say, STRONG } from './calendar.js';
import { shift } from './day.js';
import { clock, dayOf, localDay, localTime } from './log.js';

const DAY = 1440, EVENING = -180; // the strip of sky starts at 9 pm the evening before
const upper = (text) => text[0].toUpperCase() + text.slice(1), lower = (text) => text[0].toLowerCase() + text.slice(1);
const LEVEL = { MILD: 0, MODERATE: 1, SEVERE: 2, VERY_SEVERE: 3 }, FLOW = { SPOTTING: 0, LIGHT: 1, MEDIUM: 2, HEAVY: 3, VERY_HEAVY: 4 };
export const LEVELS = ['MILD', 'MODERATE', 'SEVERE', 'VERY_SEVERE'];
const hm = (n) => [n >= 60 ? `${Math.floor(n / 60)} h` : '', n % 60 ? `${n % 60} min` : ''].filter(Boolean).join(' ');
/** Stored codes as plain words; her own words are left as she wrote them. */
const tidy = (text) => (text ?? '').split(' · ').filter(Boolean).map((part) => (/^[A-Z][A-Z_]+$/.test(part) ? upper(part.toLowerCase().replaceAll('_', ' ')) : part)).join(', ');

/** What to ask the timeline for: from noon the day before, so a night that began the evening before is found. */
export const windowOf = (day) => ({ from: localTime(shift(day, -1), '12:00').toISOString(), to: new Date(+localTime(shift(day, 1), '00:00') - 1).toISOString() });

/** The records whose own words or numbers are needed as well as their line on the timeline. */
export const READ = { SYMPTOM: '/health/symptoms', SLEEP: '/health/sleep', CHECK_IN: '/health/check-ins', JOURNAL: '/health/journal', ACTIVITY: '/health/activities' };
const PATH = { ...READ, FOOD: '/health/food', HYDRATION: '/health/hydration', BLEEDING_DAY: '/health/bleeding-days', REPRODUCTIVE_OBSERVATION: '/health/reproductive-observations' };
// plans, reviews and estimates are not things that happened on a day; visits are read from her visits
const SKIP = new Set(['MEDICATION_SCHEDULE', 'MEDICATION_SCHEDULE_ENDED', 'DOCUMENT_REVIEW', 'CYCLE_PREDICTION', 'APPOINTMENT']);

/** The local day an item belongs to; a night belongs to the day she woke up. */
export function dayFor(item, record) {
  if (item.type === 'SLEEP' && record?.endedAt) return localDay(record.endedAt);
  if (item.datePrecision === 'DAY') return item.date.value.slice(0, 10);
  return item.datePrecision === 'DATETIME' ? localDay(item.date.value) : null;
}
/** The items worth reading for this day. A night is judged once its record is read. */
export const itemsFor = (items, day) => items.filter((x) => !SKIP.has(x.type) && !(x.dateBasis === 'RECORDED_AT' && x.type !== 'MEDICATION_DOSE') && (x.type === 'SLEEP' || dayFor(x) === day));

export function sourceOf(p) {
  if (p?.informationClass === 'USER_CONFIRMED') return ['VOICE', 'TEXT'].includes(p.inputChannel) ? 'Taken from your own words, then confirmed by you' : p.inputChannel === 'CONNECTED_DATA' ? 'From a connected app or device, confirmed by you' : 'Read from your document, then confirmed by you';
  return { IMPORTED: 'From a connected app or device', CLINICIAN_CONFIRMED: 'Confirmed by a clinician', SYSTEM_CALCULATED: 'Worked out by FEMME' }[p?.informationClass] ?? 'You logged this in FEMME';
}

const slept = (r) => r.durationMinutes ?? (r.startedAt && r.endedAt ? Math.round((new Date(r.endedAt) - new Date(r.startedAt)) / 6e4) : null);
const NAMED = { MEASUREMENT: (t) => upper(t.toLowerCase().replaceAll('_', ' ')), MEDICATION: (t) => `${t.replace(/^Medication: /, '')} started`, MEDICATION_ENDED: (t) => `${t.replace(/^Medication ended: /, '')} ended`, MEDICATION_PRESCRIBED: (t) => `${t.replace(/^Medication prescribed: /, '')} prescribed`, SYMPTOM_ENDED: (t) => `${t.replace(/^Symptom ended: /, '')} ended`, CONDITION: (t) => `${t.replace(/^Condition record: /, '')} diagnosed`, CYCLE_RECORD: () => 'Period started', CYCLE_PERIOD_ENDED: () => 'Period ended', MEDICAL_DOCUMENT: () => 'Document added', MEDICAL_DOCUMENT_DATE: () => 'Document from this day' };
const DRAWN = { MEASUREMENT: 'chart', FOOD: 'bowl', ACTIVITY: 'steps', BLEEDING_DAY: 'drop', CYCLE_RECORD: 'drop', CYCLE_PERIOD_ENDED: 'drop', MEDICATION: 'pillc', MEDICATION_PRESCRIBED: 'pillc', MEDICATION_ENDED: 'pillc', MEDICATION_REACTION: 'pillc', LABORATORY_RESULT: 'paper', LABORATORY_RESULT_REPORTED: 'paper', MEDICAL_DOCUMENT: 'paper', MEDICAL_DOCUMENT_DATE: 'paper', MILESTONE: 'kick', MILESTONE_ENDED: 'kick', CONDITION: 'paper', CONDITION_RESOLVED: 'paper', HEALTH_EVENT: 'visit' };

/**
 * Everything she recorded on one day: `rows` in the order they happened, the mood shown as her face, and her own written words.
 * `read` maps a record's id to the whole record; without it a row still shows what the timeline says.
 */
export function readBook({ day, items, read, feeds = [], kicks = [], moods }) {
  const midnight = +localTime(day, '00:00'), mins = (value) => Math.round((new Date(value) - midnight) / 6e4);
  const all = itemsFor(items, day).filter((x) => dayFor(x, read.get(x.provenance.sourceId)) === day);
  const rows = [], drinks = [], words = [], faces = [], pressure = new Map();
  for (const x of all) {
    const id = x.provenance.sourceId, r = read.get(id), t = x.datePrecision === 'DATETIME' ? mins(x.date.value) : null;
    const base = { id: x.id, recordId: id, type: x.type, icon: DRAWN[x.type] ?? 'pulse', name: (NAMED[x.type] ?? String)(x.title), detail: tidy(x.summary), t, source: sourceOf(x.provenance), history: x.revision?.edited ? x.history : null, revision: r?.revision ?? x.revision?.revision ?? null, remove: PATH[x.type] ? `${PATH[x.type]}/${id}` : null, edit: null };
    if (x.type === 'SYMPTOM') {
      const flush = r?.termCode === FLUSHES, level = LEVEL[r?.severity] ?? null;
      rows.push({ ...base, icon: flush ? 'flame' : 'pulse', level, strength: !!r, detail: [level === null ? '' : upper(STRONG[level]), r?.painScore != null ? `pain ${r.painScore} of 10` : '', r?.bodyLocation ? lower(r.bodyLocation) : '', r?.painLocations?.length ? lower(placesOf(r.painLocations)) : ''].filter(Boolean).join(', '), note: r?.description ?? '' });
    } else if (x.type === 'SLEEP') {
      const n = r ? slept(r) : null, timed = r?.startedAt && r?.endedAt;
      rows.push({ ...base, icon: 'moon', edit: 'sleep', name: n ? `${hm(n)} of sleep` : 'Sleep', detail: r?.quality ? `You said: ${r.quality.toLowerCase()}` : '', t: timed ? mins(r.startedAt) : null, end: timed ? mins(r.endedAt) : null, note: r?.note ?? '' });
    } else if (x.type === 'CHECK_IN') {
      if (r?.kind === 'MOOD' && r.rating) faces.push({ ...base, icon: 'face', edit: 'mood', mood: r.rating - 1, name: `Felt ${moods[r.rating - 1].label.toLowerCase()}`, detail: 'Your mood check-in', at: r.occurredAt ?? r.createdAt, note: r.note ?? '' });
      else rows.push({ ...base, icon: 'face', name: upper((r?.kind ?? x.title).toLowerCase().replaceAll('_', ' ')), detail: tidy(x.summary), note: r?.note ?? '' });
    } else if (x.type === 'JOURNAL') { if (r?.content) words.push({ kind: 'journal', id, text: r.content, revision: r.revision, at: r.occurredAt ?? r.createdAt }); }
    else if (x.type === 'HYDRATION') drinks.push({ ...base, amount: x.summary, drink: x.title });
    else if (x.type === 'MEDICATION_DOSE') { const [, state = '', name = x.title] = /^Dose (\w+): (.*)$/.exec(x.title) ?? []; rows.push({ ...base, icon: 'pillc', edit: 'med', name, state, detail: state ? upper(state) : '', remove: x.relationships?.medicationId ? `/health/medications/${x.relationships.medicationId}/doses/${id}` : null }); }
    else if (x.type === 'BLEEDING_DAY') rows.push({ ...base, edit: 'period', name: FLOWS[FLOW[x.summary]] ?? 'Bleeding', detail: '' });
    else if (x.type === 'CYCLE_RECORD' || x.type === 'CYCLE_PERIOD_ENDED') rows.push({ ...base, edit: 'days', detail: '' });
    else if (x.type === 'ACTIVITY') rows.push({ ...base, note: r?.note ?? '' });
    else if (x.type === 'MEASUREMENT' && /^BLOOD_PRESSURE_/.test(x.title)) { const key = x.date.value, had = pressure.get(key) ?? {}; had[x.title.slice(15)] = { base, value: x.summary?.split(' ')[0] }; pressure.set(key, had); }
    else if (x.type === 'LABORATORY_RESULT_REPORTED' && all.some((y) => y.type === 'LABORATORY_RESULT' && y.provenance.sourceId === id)) continue;
    else rows.push(base);
  }
  for (const { SYSTOLIC: s, DIASTOLIC: d } of pressure.values()) rows.push({ ...(s ?? d).base, name: s && d ? `Blood pressure ${s.value} over ${d.value}` : `Blood pressure, ${s ? 'upper' : 'lower'} number ${(s ?? d).value}`, detail: 'mmHg' });
  if (drinks.length) {
    const water = drinks.every((d) => d.drink === 'Water' && d.amount === '250 mL'), kinds = [...new Set(drinks.map((d) => d.drink))], sums = drinks.map((d) => /^([\d.]+) (\S+)$/.exec(d.amount ?? '')), unit = sums[0]?.[2], same = sums.every((m) => m && m[2] === unit);
    const total = same ? `${sums.reduce((n, m) => n + Number(m[1]), 0)} ${unit === 'mL' ? 'ml' : unit}` : '';
    // the newest one is the one taken away first
    rows.push({ ...drinks[0], id: `drinks-${day}`, icon: 'cup', edit: 'water', t: null, history: null, name: water ? `${many(drinks.length, 'glass', 'glasses')} of water` : many(drinks.length, 'drink'), detail: water ? `${total} in all` : [kinds.join(', '), total && `${total} in all`].filter(Boolean).join(', '), one: drinks.length > 1 ? (water ? 'Remove one glass' : 'Remove the last one') : null, many: drinks.length });
  }
  if (feeds.length) {
    const times = feeds.map((f) => f.startTime).filter(Boolean).sort(), said = (time) => clock(localTime(day, time));
    rows.push({ id: `feeds-${day}`, type: 'FEED', icon: 'bottle', name: many(feeds.length, 'feed'), detail: times.length > 1 ? `First at ${said(times[0])}, last at ${said(times.at(-1))}` : times.length ? `At ${said(times[0])}` : '', t: null, source: sourceOf(feeds[0].provenance), edit: 'feed' });
  }
  for (const k of kicks) if (localDay(k.startedAt) === day) rows.push({ id: `kick-${k.id}`, type: 'MOVEMENT', icon: 'kick', name: many(k.movements, 'baby movement'), detail: k.endedAt ? `Counted in ${many(Math.max(1, Math.round((new Date(k.endedAt) - new Date(k.startedAt)) / 6e4)), 'minute')}` : '', note: k.note ?? '', t: mins(k.startedAt), source: sourceOf(k.provenance), remove: `/health/pregnancy/${k.pregnancyId}/movement-sessions/${k.id}` });
  // her last check-in of the day is her face; earlier ones stay in the list
  faces.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  rows.push(...faces.slice(1));
  if (faces[0]?.note) words.unshift({ kind: 'note', id: faces[0].recordId, text: faces[0].note, revision: faces[0].revision, at: faces[0].at });
  rows.sort((a, b) => (a.t ?? 1e6) - (b.t ?? 1e6));
  return { rows, face: faces[0] ?? null, words };
}

const PARTS = [['Night', (r) => (r.type === 'SLEEP' ? r.t < 300 : r.t < 300)], ['Morning', (r) => r.t < 720], ['Afternoon', (r) => r.t < 1020], ['Evening', () => true]];
/** The rows under the part of the day they happened in; with no time given they go under "Through the day". */
export function partsOf(rows) {
  const out = new Map([...PARTS.map(([name]) => [name, []]), ['Through the day', []]]);
  for (const r of rows) out.get(r.t === null ? 'Through the day' : PARTS.find(([, inside]) => inside(r))[0]).push(r);
  return [...out].filter(([, list]) => list.length).map(([name, list]) => ({ name, list }));
}
export const whenOf = (r, day) => {
  if (r.t === null) return '';
  const at = (n) => clock(+localTime(day, '00:00') + n * 6e4);
  return r.end != null ? `${at(r.t)} to ${at(r.end)}` : at(r.t);
};

/** Where things sit on the strip of sky, from 9 pm the evening before to midnight, in percent. Marks that would touch move to a second line, then along; the same kind of thing within 45 minutes is one mark. */
export const along = (t) => ((Math.min(DAY, Math.max(EVENING, t)) - EVENING) / (DAY - EVENING)) * 100;
export function stripOf(rows, apart = 9.6) {
  const timed = rows.filter((r) => r.t !== null && r.state !== 'skipped' && r.state !== 'missed'), last = [-99, -99];
  const nights = timed.filter((r) => r.end != null).map((r) => ({ id: r.id, left: along(r.t), width: along(r.end) - along(r.t) }));
  const marks = timed.filter((r) => r.end == null).filter((r, i, list) => !list.slice(0, i).some((x) => x.icon === r.icon && r.t - x.t < 45)).map((r) => {
    const p = Math.min(96, Math.max(4, along(r.t))), line = p - last[0] >= apart ? 0 : p - last[1] >= apart ? 1 : last[0] <= last[1] ? 0 : 1, left = Math.max(p, last[line] + apart);
    last[line] = left;
    return { id: r.id, icon: r.icon, left, line };
  }).filter((m) => m.left <= 96.5); // a very full evening: the list below still holds every one
  return { nights, marks, any: timed.length > 0 };
}
export const stripWords = (rows, day) => `Your day from 9 pm the evening before to midnight. ${rows.filter((r) => r.t !== null).map((r) => `${r.name}, ${whenOf(r, day)}`).join('. ')}.`;

/** The one line said about another day. */
function lineOf(info) {
  const out = [...(info?.symptoms.values() ?? [])].filter((s) => s.key !== FLUSHES).map((s) => `${s.name}${s.level === null ? '' : `, ${STRONG[s.level]}`}`);
  if (info?.flushes) out.unshift(upper(many(info.flushes, 'hot flush', 'hot flushes')));
  if (info && info.flow !== null) out.push(FLOWS[info.flow]);
  return out.length > 2 ? `${out.slice(0, 2).join('. ')}, and ${out.length - 2} more` : out.join('. ') || (info && info.mood !== null ? 'Mood only' : 'Nothing logged');
}
const anything = (r) => r.mood !== null || r.text !== 'Nothing logged';
/** The same day of her earlier cycles, or the three days before when she has no cycles to compare. Side by side only: nothing is worked out from it. */
export function nearDays({ day, spans, days, cycling }) {
  const at = spans.findLastIndex((s) => s.start <= day), n = at < 0 ? 0 : gap(spans[at].start, day) + 1;
  const row = (d) => ({ day: d, mood: days.get(d)?.mood ?? null, text: lineOf(days.get(d)) });
  if (cycling && at > 0 && n <= 60) {
    const rows = [];
    for (let i = at - 1; i >= 0 && rows.length < 3; i -= 1) { const d = shift(spans[i].start, n - 1); if (d < spans[i + 1].start && days.has(d)) rows.push(row(d)); }
    if (rows.some(anything)) return { title: `Day ${n} in your last ${rows.length === 1 ? 'cycle' : 'cycles'}`, rows };
  }
  const rows = range(shift(day, -3), shift(day, -1)).reverse().filter((d) => days.has(d)).map(row);
  return rows.some(anything) ? { title: 'The days before', rows } : null;
}

/** What a record said at one moment, in a few words. */
function told(type, s) {
  if (type === 'symptoms') return s.severity ? STRONG[LEVEL[s.severity]] : 'no strength given';
  if (type === 'bleeding-days') return FLOWS[FLOW[s.intensity]]?.toLowerCase();
  if (type === 'sleep') { const n = slept(s); return [n ? hm(n) : '', s.quality?.toLowerCase()].filter(Boolean).join(', '); }
  if (type === 'medication-doses') return s.status?.toLowerCase();
  if (type === 'food') return s.description;
  if (type === 'activities') return s.durationMinutes ? hm(s.durationMinutes) : null;
  if (type === 'cycles') return s.periodStart ? `${say.date(s.periodStart.slice(0, 10))}${s.periodEnd ? ` to ${say.date(s.periodEnd.slice(0, 10))}` : ', no end yet'}` : null;
  return null;
}
/** Her earlier versions, oldest first. Each kept version is what the record said before that change. */
export function pastOf({ recordType, revisions }, today) {
  return revisions.map((r, i) => {
    const was = told(recordType, r.snapshot), later = revisions[i + 1] && told(recordType, revisions[i + 1].snapshot), on = localDay(r.createdAt), when = `${on === today ? 'today' : say.date(on)} at ${clock(r.createdAt)}`;
    return was && was !== later ? `It said “${was}” until you changed it ${when}.` : `A detail was changed ${when}.`;
  });
}

/** What she can take with her to a visit: her own records, counted by the server. */
export function takeOf(prep) {
  if (!prep) return { take: [], ask: [] };
  const since = say.date(prep.period.from), take = prep.symptoms.slice(0, 4).map((s) => `${s.name}, logged ${s.count === 1 ? 'once' : `${s.count} times`} since ${since}`);
  if (prep.medicines.length) take.push(`Your medicines: ${prep.medicines.map((m) => m.name).join(', ')}`);
  if (prep.reports.length) take.push(many(prep.reports.length, 'report'));
  if (prep.weight.length) take.push('Your weight records');
  if (prep.bloodPressure.systolic.length) take.push('Your blood pressure records');
  if (prep.bloodGlucose.length) take.push('Your blood sugar records');
  return { take, ask: prep.questions.map((q) => q.text ?? q.content ?? '').filter(Boolean) };
}
export { dayOf };
