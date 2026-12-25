// The thinking behind Calendar. Pure: no calls and no clock of its own, and an estimate is never mixed with a record.
import { at, iso, shift } from './day.js';

const DAY = 864e5;
export const gap = (from, to) => Math.round((at(to) - at(from)) / DAY);
export const range = (from, to) => Array.from({ length: Math.max(0, gap(from, to) + 1) }, (_, i) => shift(from, i));
export const monthOf = (day) => `${day.slice(0, 7)}-01`;
export const turn = (month, n) => { const d = new Date(at(month)); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)); };
export const monthDays = (month) => range(month, shift(turn(month, 1), -1));
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const upper = (text) => text[0].toUpperCase() + text.slice(1);
const show = (day, options) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(at(day)).replace(',', '');
export const say = { long: (d) => show(d, { weekday: 'long', day: 'numeric', month: 'long' }), date: (d) => show(d, { day: 'numeric', month: 'long' }), month: (d) => show(d, { month: 'long' }), monthYear: (d) => show(d, { month: 'long', year: 'numeric' }), short: (d) => show(d, { month: 'short' }) };

export const STRONG = ['mild', 'moderate', 'severe', 'very severe'];
const LEVEL = { MILD: 0, MODERATE: 1, SEVERE: 2, VERY_SEVERE: 3 }, FLOW = { SPOTTING: 0, LIGHT: 1, MEDIUM: 2, HEAVY: 3, VERY_HEAVY: 4 };
export const FLOWS = ['Spotting', 'Light bleeding', 'Medium bleeding', 'Heavy bleeding', 'Very heavy bleeding'];
export const FLUSHES = 'HOT_FLUSHES';

/** One calendar day from the server, gathered by kind. */
export function readDay(entry) {
  const out = { mood: null, flow: null, flushes: 0, symptoms: new Map(), signs: 0, checks: [], next: false, ovulation: false, fertile: false, phase: entry?.phase?.label ?? 'UNKNOWN' };
  for (const r of entry?.recorded ?? []) {
    // entries come in the order they were made, so the last mood of a day is the one shown
    if (r.labelCode === 'RECORDED_CHECK_IN') { if (r.checkInKind === 'MOOD') { if (r.rating) out.mood = r.rating - 1; } else out.checks.push(r.checkInKind.toLowerCase().replaceAll('_', ' ')); }
    if (r.labelCode === 'RECORDED_BLEEDING') out.flow = FLOW[r.intensity] ?? null;
    if (r.labelCode === 'RECORDED_OBSERVATION') out.signs += 1;
    if (r.labelCode === 'RECORDED_SYMPTOM') {
      if (r.termCode === FLUSHES) out.flushes += 1;
      const key = r.termCode ?? 'OTHER', had = out.symptoms.get(key), level = LEVEL[r.severity] ?? null;
      out.symptoms.set(key, { key, name: r.termDisplay ?? 'Another symptom', level: had && had.level !== null && (level === null || had.level > level) ? had.level : level });
    }
  }
  for (const e of entry?.estimated ?? []) {
    if (e.type === 'NEXT_PERIOD') out.next = true;
    if (e.type === 'OVULATION' && e.position === 'ESTIMATE') out.ovulation = true;
    if (e.type === 'FERTILE_WINDOW') out.fertile = true;
  }
  return out;
}

/** The days of each period she recorded. One with no end yet covers its first day and the days she logged bleeding right after it. */
export function spansOf(records, days) {
  return records.filter((r) => r.verification !== 'REJECTED' && !r.duplicateOfId).map((record) => {
    let end = record.periodEnd ?? record.periodStart;
    if (!record.periodEnd) while (gap(record.periodStart, end) < 9 && (days.get(shift(end, 1))?.flow ?? 0) >= 1) end = shift(end, 1);
    return { record, start: record.periodStart, end };
  }).sort((a, b) => a.start.localeCompare(b.start));
}
export const marksOf = (spans) => new Set(spans.flatMap((s) => range(s.start, s.end)));

/** Her usual period length, from at least three with an end; otherwise none. */
export function usualLength(spans) {
  const all = spans.filter((s) => s.record.periodEnd).map((s) => gap(s.start, s.end) + 1).filter((n) => n <= 15).slice(-6).sort((a, b) => a - b);
  return all.length < 3 ? null : all[Math.floor(all.length / 2)];
}

/** One tap while marking: beside marked days it changes one day; on its own it fills a period, never past today. */
export function tapDay(marks, day, length, today) {
  const next = new Set(marks);
  if (day > today) return { marks: next, filled: 0 };
  if (next.delete(day)) return { marks: next, filled: 0 };
  next.add(day);
  if (marks.has(shift(day, -1)) || marks.has(shift(day, 1))) return { marks: next, filled: 1 };
  let n = 1;
  for (; n < length; n += 1) { const d = shift(day, n); if (d > today || marks.has(d) || marks.has(shift(d, 1))) break; next.add(d); }
  return { marks: next, filled: n };
}

const runs = (marks) => { const out = []; for (const d of [...marks].sort()) { const last = out.at(-1); if (last && shift(last.end, 1) === d) last.end = d; else out.push({ start: d, end: d }); } return out; };
const shared = (a, b) => Math.max(0, gap(a.start > b.start ? a.start : b.start, a.end < b.end ? a.end : b.end) + 1);

/**
 * What must be saved so her records match the days she marked. A period she did not touch is left exactly as it is;
 * a changed one keeps its own record (and its notes); only a period with no days left is removed.
 */
export function planChanges(spans, after) {
  const before = marksOf(spans), left = new Set(after), touched = [];
  for (const s of spans) {
    const own = range(s.start, s.end), edges = [shift(s.start, -1), shift(s.end, 1)];
    if (own.every((d) => after.has(d)) && edges.every((d) => before.has(d) === after.has(d))) own.forEach((d) => left.delete(d)); else touched.push(s);
  }
  const plan = { add: [], change: [], remove: [] }, free = new Set(touched), pairs = [];
  const todo = runs(left);
  for (const run of todo) for (const s of touched) { const n = shared(run, s); if (n) pairs.push({ run, s, n }); }
  pairs.sort((a, b) => b.n - a.n || a.s.start.localeCompare(b.s.start));
  const done = new Set();
  for (const { run, s } of pairs) {
    if (done.has(run) || !free.has(s)) continue;
    done.add(run); free.delete(s);
    if (run.start === s.start && run.end === s.end) continue;
    const part = { ...(run.start === s.record.periodStart ? {} : { periodStart: run.start }), ...(run.end === s.record.periodEnd ? {} : { periodEnd: run.end }) };
    if (Object.keys(part).length) plan.change.push({ record: s.record, ...part });
  }
  for (const run of todo) if (!done.has(run)) plan.add.push({ periodStart: run.start, periodEnd: run.end });
  plan.remove = [...free].map((s) => s.record);
  return plan;
}
export const changedDays = (before, after) => [...after].filter((d) => !before.has(d)).length + [...before].filter((d) => !after.has(d)).length;

/** The views offered: the first ones depend on her stage. */
export function lensesFor({ stage, cycle, due }) {
  const own = due ? [['weeks', 'Weeks']] : stage === 'POSTPARTUM' ? [['bleeding', 'Bleeding']] : stage === 'MENOPAUSE' ? [['flushes', 'Hot flushes']] : [['cycle', cycle ? 'Cycle' : 'Periods'], ...(stage === 'PERIMENOPAUSE' ? [['flushes', 'Flushes']] : [])];
  return [...own, ['mood', 'Mood'], ['symptoms', 'Symptoms']];
}

/** The estimate days that may be drawn. None unless her stage has estimates, and never a day that has already passed for the next period. */
export function estimates({ days, cycle, today }) {
  const none = { next: new Set(), passed: null, first: false, fertile: new Set(), ovulation: null };
  if (!cycle) return none;
  const on = [...days].sort(([a], [b]) => a.localeCompare(b)), all = on.filter(([, d]) => d.next).map(([d]) => d), window = cycle.firstEstimate?.window;
  const from = all.length ? all : window ? range(window.from, window.to) : [], next = new Set(from.filter((d) => d >= today));
  return { next, passed: from.length && !next.size ? [from[0], from.at(-1)] : null, first: !all.length && from.length > 0, fertile: new Set(on.filter(([, d]) => d.fertile).map(([d]) => d)), ovulation: on.find(([, d]) => d.ovulation)?.[0] ?? null };
}

/** The symptoms she logged between two days, most often first. */
export function symptomList(days, from, to) {
  const all = new Map();
  for (const [day, d] of days) if (day >= from && day <= to) for (const s of d.symptoms.values()) { const had = all.get(s.key) ?? { key: s.key, name: s.name, on: [] }; had.on.push(day); all.set(s.key, had); }
  return [...all.values()].sort((a, b) => b.on.length - a.on.length || a.name.localeCompare(b.name));
}
export function symptomLine(item, marks, when) {
  const near = item.on.filter((d) => marks.has(d) || marks.has(shift(d, 1))).length;
  return `${item.name} on ${many(item.on.length, 'day')} ${when}.${marks.size ? ` ${near} ${near === 1 ? 'was' : 'were'} in a period or the day before one.` : ''}`;
}
export function moodLine(days, from, to, when) {
  const all = [...days].filter(([d, x]) => d >= from && d <= to && x.mood !== null).map(([, x]) => x.mood);
  if (all.length === 1) return `You logged your mood on 1 day in ${when}.`;
  return all.length ? `You felt good or great on ${all.filter((m) => m > 2).length} of the ${many(all.length, 'day')} you logged in ${when}.` : '';
}
export function yearLine(spans, year, cycling) {
  const starts = spans.map((s) => s.start).filter((d) => d.startsWith(year)), apart = starts.slice(1).map((d, i) => gap(starts[i], d));
  if (!starts.length) return `No periods logged in ${year}.`;
  const low = Math.min(...apart), high = Math.max(...apart);
  return `${many(starts.length, 'period')} logged in ${year}.${cycling && apart.length ? ` ${low === high ? low : `${low} to ${high}`} days from one to the next.` : ''}`;
}

const weeks = (n) => `${many(Math.floor(n / 7), 'week')}${n % 7 ? ` and ${many(n % 7, 'day')}` : ''}`;
/** Which week of pregnancy starts on this day, from week 4 to her due date. */
export const weekStart = (day, due) => { const n = due ? 280 - gap(day, due) : -1; return n >= 28 && n <= 280 && n % 7 === 0 ? n / 7 : null; };
export const weekOf = (day, due) => { const n = due ? 280 - gap(day, due) : -1; return n >= 28 && n <= 280 ? Math.floor(n / 7) : null; };
const PHASE = { FOLLICULAR: 'Perhaps your follicular phase, by estimate.', OVULATORY: 'Ovulation may be around now, by estimate.', LUTEAL: 'Perhaps your luteal phase, by estimate.' };

/** The one line under a day's name. */
export function dayLine({ day, today, stage, spans, est, info, due, birth, cycling }) {
  const span = [...spans].reverse().find((s) => s.start <= day), inside = span && day <= span.end;
  if (due) {
    const n = 280 - gap(day, due);
    if (n < 0) return inside ? 'A period day, from before this pregnancy.' : 'Before this pregnancy.';
    return day === due ? 'Your estimated due date. Babies often come on another day.' : day > due ? 'After your estimated due date.' : n < 7 ? 'Weeks of pregnancy are counted from around here.' : `${weeks(n)} pregnant.`;
  }
  if (stage === 'POSTPARTUM' && birth) { const n = gap(birth, day); return n < 0 ? (inside ? 'A period day, from before the birth.' : 'Before the birth.') : n === 0 ? 'The day of the birth.' : n < 7 ? `${many(n, 'day')} since the birth.` : `${weeks(n)} since the birth.`; }
  if (day > today) return est.next.has(day) ? 'Your period may start around now. This is an estimate, not a promise.' : est.fertile.has(day) ? 'In your estimated fertile window. This is an estimate, not a promise.' : '';
  if (inside) return `Day ${gap(span.start, day) + 1} of your period.`;
  if (!span) return spans.length ? 'Before your first logged period.' : '';
  const n = gap(span.start, day) + 1;
  if (!cycling || n > 60) return `Your last logged period before this started on ${say.date(span.start)}${span.start.slice(0, 4) === day.slice(0, 4) ? '' : ` ${span.start.slice(0, 4)}`}.`;
  return [`Day ${n} of your cycle.`, day === est.ovulation ? PHASE.OVULATORY : est.fertile.has(day) ? 'In your estimated fertile window.' : PHASE[info?.phase] ?? ''].filter(Boolean).join(' ');
}

/** Everything said aloud about one day. */
export function facts({ day, today, info, marks, spans, est, visits, moods, due, birth }) {
  const out = [], span = spans.find((s) => s.start <= day && day <= s.end);
  if (day === today) out.push('today');
  if (marks.has(day)) out.push(span ? `period day ${gap(span.start, day) + 1}` : 'period day');
  if (est.next.has(day)) out.push('your period may start, estimate');
  if (day === est.ovulation) out.push('ovulation, estimate'); else if (est.fertile.has(day)) out.push('fertile window, estimate');
  if (weekStart(day, due)) out.push(`week ${weekStart(day, due)} starts`);
  if (day === due) out.push('estimated due date');
  if (day === birth) out.push('birth');
  if (info) {
    if (info.flow !== null) out.push(FLOWS[info.flow].toLowerCase());
    if (info.flushes) out.push(many(info.flushes, 'hot flush', 'hot flushes'));
    if (info.mood !== null) out.push(`mood ${moods[info.mood].label.toLowerCase()}`);
    for (const s of info.symptoms.values()) if (s.key !== FLUSHES) out.push(`${s.name.toLowerCase()}${s.level === null ? '' : `, ${STRONG[s.level]}`}`);
  }
  if (visits.some((v) => v.day === day)) out.push('visit');
  return out;
}

/** What she recorded on one day, as rows: [icon, name, detail]. */
export function dayRows({ info, moods }) {
  if (!info) return [];
  const rows = [];
  if (info.flow !== null) rows.push(['drop', FLOWS[info.flow], 'You logged this']);
  if (info.flushes) rows.push(['flame', many(info.flushes, 'hot flush', 'hot flushes'), 'You logged this']);
  for (const s of info.symptoms.values()) if (s.key !== FLUSHES) rows.push(['pulse', s.name, s.level === null ? 'You logged this' : upper(STRONG[s.level])]);
  if (info.mood !== null) rows.push(['face', `Feeling ${moods[info.mood].label.toLowerCase()}`, 'Your mood check-in']);
  for (const c of new Set(info.checks)) rows.push(['face', upper(c), 'Your check-in']);
  if (info.signs) rows.push(['pulse', many(info.signs, 'cycle sign'), 'You logged this']);
  return rows;
}

/** The plain note under the calendar: what the marks can and cannot tell her. */
export function noteFor({ stage, cycle, due, est, waiting, withdrawn }) {
  if (due) return 'Period and ovulation estimates are off during pregnancy. Your earlier cycles are still here.';
  if (stage === 'POSTPARTUM') return 'FEMME shows no period estimates after a birth.';
  if (stage === 'MENOPAUSE') return 'FEMME shows what you logged. It does not say which stage you are in.';
  if (!cycle) return 'FEMME shows what you logged, without estimates.';
  if (waiting) return 'Your period days changed, so FEMME is making a new estimate.';
  const care = 'do not use them to prevent pregnancy.', off = withdrawn ? ' You have since turned off period estimates, so these will not be renewed.' : '';
  if (est.passed) return `Your period was estimated for ${est.passed[0] === est.passed[1] ? `around ${say.date(est.passed[0])}` : `${say.date(est.passed[0])} to ${say.date(est.passed[1])}`} and has not been logged yet. Estimates can be wrong, so ${care}`;
  if (est.first) return `The dashed days${est.next.size ? ` (${say.date([...est.next].sort()[0])} to ${say.date([...est.next].sort().at(-1))})` : ''} are a guess from what you told FEMME, not from your own history. Please do not rely on them, and ${care}`;
  const dash = [...est.next].sort(), when = dash.length ? ` (${dash.length === 1 ? say.date(dash[0]) : `${say.date(dash[0])} to ${say.date(dash.at(-1))}`})` : '';
  if (est.next.size) return `Dashed days${when}${est.fertile.size ? ' and tinted days' : ''} are estimates from what you logged. They can be wrong, so ${care}${off}`;
  if (cycle.firstEstimate?.status === 'CONSENT_NEEDED') return 'To see an estimate, open Today and tap “Estimate my next period”.';
  return cycle.firstEstimate?.message ?? 'FEMME has no period estimate for you right now.';
}
