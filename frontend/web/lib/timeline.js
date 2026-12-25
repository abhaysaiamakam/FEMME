/** Her whole health history as one line, newest first. It is a view of her records: nothing is copied, worked out or left out without saying so. Pure: no calls and no clock. */
import { FLOWS, FLUSHES, many, say } from './calendar.js';
import { shift } from './day.js';
import { localDay, localTime } from './log.js';

const up = (t) => t.replace(/^./, (c) => c.toUpperCase()), low = (t) => t.replace(/^./, (c) => c.toLowerCase());
const FLOW = { SPOTTING: 0, LIGHT: 1, MEDIUM: 2, HEAVY: 3, VERY_HEAVY: 4 }, STRENGTH = { MILD: 'mild', MODERATE: 'moderate', SEVERE: 'strong', VERY_SEVERE: 'very strong' };
const PAPERS = { LAB_REPORT: 'Lab report', PRESCRIPTION: 'Prescription', SCAN_REPORT: 'Scan report', DISCHARGE_SUMMARY: 'Hospital discharge', MEDICAL_CERTIFICATE: 'Medical certificate', MEDICAL_HISTORY: 'Medical notes' };
const EVENTS = { PROCEDURE: 'Operation or procedure', HOSPITAL_ADMISSION: 'Hospital stay', DIAGNOSIS: 'Diagnosis', APPOINTMENT: 'Visit' };
const BIG = ['CONDITION', 'CONDITION_RESOLVED', 'HEALTH_EVENT', 'MILESTONE', 'MILESTONE_ENDED', 'APPOINTMENT', 'ALLERGY', 'CONTRACEPTION', 'CONTRACEPTION_ENDED', 'MEDICATION', 'MEDICATION_PRESCRIBED', 'MEDICATION_ENDED', 'MEDICATION_REACTION', 'MEDICATION_REACTION_ENDED', 'LABORATORY_RESULT', 'LABORATORY_RESULT_REPORTED', 'MEDICAL_DOCUMENT', 'MEDICAL_DOCUMENT_DATE', 'CYCLE_RECORD'];
/** What she can look at. The big moments come first: years of glasses of water would hide them. */
export const VIEWS = [['big', 'Big moments', { types: BIG.join(',') }], ['all', 'Everything', {}], ['cycle', 'Periods', { domains: 'reproductive' }], ['symptoms', 'Symptoms', { domains: 'symptoms' }], ['meds', 'Medicines', { domains: 'medications' }], ['tests', 'Tests and papers', { domains: 'laboratory,documents' }], ['daily', 'Sleep, food and mood', { domains: 'lifestyle,wellbeing,measurements' }]];
/** What to ask the server for. A condition or a symptom looks through everything. */
export function askOf(view, f = {}, cursor = '') {
  const q = new URLSearchParams({ limit: '100' });
  if (!f.condition && !f.symptom) for (const [k, v] of Object.entries(VIEWS.find(([k]) => k === view)?.[2] ?? {})) q.set(k, v);
  if (f.condition) q.set('conditionId', f.condition.id);
  if (f.symptom) q.set('symptomCode', f.symptom.code);
  if (f.from) q.set('from', localTime(f.from, '00:00').toISOString());
  if (f.to) q.set('to', new Date(+localTime(shift(f.to, 1), '00:00') - 1).toISOString());
  if (f.guesses) q.set('includePredictions', 'true');
  if (cursor) q.set('cursor', cursor);
  return q.toString();
}
export const filterWords = (f) => [f.condition?.name, f.symptom?.name, f.from && f.to ? `${short(f.from)} to ${short(f.to)}` : f.from ? `since ${short(f.from)}` : f.to ? `until ${short(f.to)}` : '', f.guesses ? 'with estimates' : ''].filter(Boolean).join(', ');
const short = (d) => `${say.date(d)} ${d.slice(0, 4)}`;

// ---- one line for one kind of thing
const hm = (n) => [n >= 60 ? `${Math.floor(n / 60)} h` : '', n % 60 ? `${n % 60} min` : ''].filter(Boolean).join(' ');
const tidy = (text) => (text ?? '').split(' · ').filter(Boolean).map((t) => (/^[A-Z][A-Z_]+$/.test(t) ? up(t.toLowerCase().replaceAll('_', ' ')) : t.replace(/^(\d+)\.(\d*?)0+(?=\D|$)/, (m, a, b) => (b ? `${a}.${b}` : a)))).join(', ');
const cut = (t) => t.replace(/^[A-Z][^:]*: /, '');
const number = (t) => t.replace(/^(\d+)\.(\d*?)0+(?=\D|$)/, (m, a, b) => (b ? `${a}.${b}` : a));
/** The words for one item: its name, the rest, a drawing, and whether it is one of the big moments. */
export function wordsOf(x) {
  const s = x.summary ?? '', parts = s.split(' · '), t = x.title;
  switch (x.type) {
    case 'CONDITION': return { icon: 'pulse', name: cut(t), detail: x.dateBasis === 'RECORDED_AT' ? 'You added this condition' : 'Diagnosed', to: 'conditions' };
    case 'CONDITION_RESOLVED': return { icon: 'pulse', name: cut(t), detail: 'No longer active', to: 'conditions' };
    case 'HEALTH_EVENT': return { icon: 'visit', name: t, detail: EVENTS[parts[0]] ?? tidy(s), to: 'history' };
    case 'MILESTONE': return /^Stage changed to /.test(t) ? { icon: 'kick', name: `You chose ${t.slice(17)}`, detail: 'Your stage in FEMME' } : t === 'Pregnancy milestone' ? { icon: 'kick', name: s, detail: 'A moment in your pregnancy' } : { icon: 'kick', name: t, detail: up(tidy(s)), to: /^First period|^Pregnancy/.test(t) ? 'history' : '' };
    case 'MILESTONE_ENDED': return { icon: 'kick', name: t, detail: tidy(s), to: 'history' };
    case 'APPOINTMENT': return { icon: 'visit', name: s || 'Your visit', detail: up(t.replace(/^Appointment /, '')) };
    case 'ALLERGY': return { icon: 'pulse', name: `${cut(t)} allergy`, detail: tidy(parts.filter((p) => ['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING'].includes(p)).join(' · ')), to: 'history' };
    case 'CONTRACEPTION': case 'CONTRACEPTION_ENDED': return { icon: 'pillc', name: t, detail: tidy(s), to: 'history' };
    case 'MEDICATION': return { icon: 'pillc', name: `${x.dateBasis === 'RECORDED_AT' ? 'Added' : 'Started'} ${cut(t)}`, detail: number(parts[0] === 'ACTIVE' ? '' : parts[0] ?? ''), to: 'meds' };
    case 'MEDICATION_PRESCRIBED': return { icon: 'pillc', name: `${cut(t)} was prescribed`, detail: '', to: 'meds' };
    case 'MEDICATION_ENDED': return { icon: 'pillc', name: `Stopped ${cut(t)}`, detail: '', to: 'meds' };
    case 'MEDICATION_SCHEDULE': return { icon: 'pillc', name: `${cut(t)}: plan starts`, detail: parts[0] === 'AS_NEEDED' ? 'Only when needed' : tidy(parts[0]), to: 'meds' };
    case 'MEDICATION_SCHEDULE_ENDED': return { icon: 'pillc', name: `${cut(t)}: plan ends`, detail: '', to: 'meds' };
    case 'MEDICATION_REACTION': return { icon: 'pillc', name: cut(t), detail: ['A reaction you noted', tidy(s)].filter(Boolean).join('. '), to: 'meds' };
    case 'MEDICATION_REACTION_ENDED': return { icon: 'pillc', name: cut(t), detail: 'The reaction ended', to: 'meds' };
    case 'MEDICATION_DOSE': { const [, state = '', name = t] = /^Dose (\w+): (.*)$/.exec(t) ?? []; return { icon: 'pillc', name, detail: up(state), small: true, to: 'meds' }; }
    case 'LABORATORY_RESULT': case 'LABORATORY_RESULT_REPORTED': return { icon: 'chart', name: t, detail: parts.filter((p) => !/^Reference: /.test(p)).map(number).join(' '), to: 'labs' };
    case 'MEDICAL_DOCUMENT': return { icon: 'paper', name: `You added a ${(PAPERS[parts[0]] ?? 'Document').toLowerCase()}`, detail: '', to: 'docs' };
    case 'MEDICAL_DOCUMENT_DATE': return { icon: 'paper', name: PAPERS[parts[0]] ?? 'Document', detail: 'The date on the paper', to: 'docs' };
    case 'DOCUMENT_REVIEW': return { icon: 'paper', name: 'You checked a value', detail: '', small: true, to: 'docs' };
    case 'CYCLE_RECORD': return { icon: 'drop', name: 'Period started', detail: FLOWS[FLOW[s]] ?? '' };
    case 'CYCLE_PERIOD_ENDED': return { icon: 'drop', name: 'Period ended', detail: '' };
    case 'BLEEDING_DAY': return { icon: 'drop', name: FLOWS[FLOW[s]] ?? 'Bleeding', detail: '', small: true };
    case 'CYCLE_PREDICTION': return { icon: 'drop', name: { NEXT_PERIOD: 'Your period may start', OVULATION: 'You may ovulate', FERTILE_WINDOW: 'Your fertile days may start' }[t.replace(/^Predicted /, '')] ?? 'An estimate', detail: 'FEMME’s estimate, not a promise', guess: true };
    case 'REPRODUCTIVE_OBSERVATION': return { icon: 'drop', name: t.replace(/ (recorded|observation)$/, ''), detail: tidy(s), small: true };
    case 'SYMPTOM': { const pain = /^pain (\d+)\/10$/, place = parts.filter((p) => p && !STRENGTH[p] && !pain.test(p) && !/^Felt like/.test(p) && p !== 'migraine episode'), n = parts.map((p) => pain.exec(p)?.[1]).find(Boolean); return { icon: 'pulse', name: t, detail: up([STRENGTH[parts[0]] ?? '', n ? `pain ${n} of 10` : '', ...place.map(low)].filter(Boolean).join(', ')), small: true }; }
    case 'SYMPTOM_ENDED': return { icon: 'pulse', name: `${cut(t)} ended`, detail: '', small: true };
    case 'MEASUREMENT': return { icon: 'chart', name: up(t.toLowerCase().replaceAll('_', ' ')), detail: number(s), small: true };
    case 'SLEEP': { const n = Number(/^(\d+) min$/.exec(parts[0])?.[1]); return { icon: 'moon', name: n ? `${hm(n)} of sleep` : 'Sleep', detail: /^[A-Z_]+$/.test(parts.at(-1)) ? `You said: ${parts.at(-1).toLowerCase().replaceAll('_', ' ')}` : '', small: true }; }
    case 'ACTIVITY': { const n = Number(/^(\d+) min$/.exec(parts[0])?.[1]); return { icon: 'steps', name: t, detail: n ? hm(n) : tidy(s), small: true }; }
    case 'FOOD': return { icon: 'bowl', name: t, detail: tidy(s), small: true };
    case 'HYDRATION': return { icon: 'cup', name: t, detail: s.replace(/mL$/, 'ml'), small: true };
    case 'CHECK_IN': return { icon: 'face', name: up(t.toLowerCase().replaceAll('_', ' ')), detail: tidy(s), small: true };
    case 'JOURNAL': return { icon: 'face', name: 'You wrote in your journal', detail: '', small: true };
    default: return { icon: 'paper', name: t, detail: tidy(s) };
  }
}

// ---- many small things on one day are one line
const sum = (list) => { const n = list.map((x) => /^([\d.]+) mL$/.exec(x.summary ?? '')?.[1]); return n.every(Boolean) ? `${n.reduce((a, b) => a + Number(b), 0)} ml in all` : ''; };
export function rowsOf(items) {
  const said = new Set(items.map((x) => `${x.type} ${x.provenance.sourceId}`)), rows = new Map();
  for (const x of items) {
    // the same record twice on one day is said once: a result taken and printed, a headache that came and went
    if (/^(LABORATORY_RESULT_REPORTED|SYMPTOM_ENDED)$/.test(x.type) && said.has(`${x.type.replace(/_(REPORTED|ENDED)$/, '')} ${x.provenance.sourceId}`)) continue;
    const w = wordsOf(x), k = { LABORATORY_RESULT: 'lab', LABORATORY_RESULT_REPORTED: 'lab', MEDICAL_DOCUMENT: 'added', HYDRATION: 'drink', DOCUMENT_REVIEW: 'check', MEDICATION_DOSE: `dose ${x.title}`, SYMPTOM: `s ${x.title}`, SYMPTOM_ENDED: `e ${x.title}`, REPRODUCTIVE_OBSERVATION: `o ${x.title}` }[x.type] ?? (x.type === 'MEASUREMENT' && /^BLOOD_PRESSURE_/.test(x.title) ? `bp ${x.date?.value}` : x.id);
    const had = rows.get(k); if (had) had.items.push(x); else rows.set(k, { key: x.id, ...w, items: [x] });
  }
  for (const [k, r] of rows) {
    const n = r.items.length, kind = k.split(' ')[0], first = r.items[0];
    if (kind === 'bp') { const v = (end) => number(r.items.find((x) => x.title.endsWith(end))?.summary?.split(' ')[0] ?? ''), a = v('_SYSTOLIC'), b = v('_DIASTOLIC'); Object.assign(r, { name: 'Blood pressure', detail: a && b ? `${a} over ${b}` : `${a ? 'Upper' : 'Lower'} number ${a || b}` }); } else if (kind === 'drink') { const water = r.items.every((x) => x.title === 'Water' && x.summary === '250 mL'); if (n > 1 || water) Object.assign(r, { name: water ? `${many(n, 'glass', 'glasses')} of water` : many(n, 'drink'), detail: n > 1 ? sum(r.items) : '' }); } else if (n > 1) {
      if (kind === 'lab') { const names = r.items.map((x) => x.title); Object.assign(r, { name: many(n, 'test result'), detail: n > 3 ? `${names.slice(0, 2).join(', ')} and ${n - 2} more` : names.join(', ') }); } else if (kind === 'added') Object.assign(r, { name: `You added ${many(n, 'document')}`, detail: '' });
      else if (kind === 'check') Object.assign(r, { name: `You checked ${many(n, 'value')}` });
      else if (kind === 'dose') r.detail = `${r.detail}, ${n} times`;
      else if (kind === 's') r.detail = first.title === 'Hot flushes' || first.title === FLUSHES ? `${n} times` : [r.detail, `${n} times`].filter(Boolean).join(', ');
      else r.detail = `${n} times`;
    }
  }
  // the big moments of a day come before its small ones
  const all = [...rows.values()];
  return [...all.filter((r) => !r.small), ...all.filter((r) => r.small)];
}

// ---- days, months and years
/** The day, month or year an item belongs to. A night belongs to the evening it is recorded under. */
export const placeOf = (x) => (x.datePrecision === 'DATETIME' ? localDay(x.date.value) : x.date?.value?.slice(0, 10) ?? '');
/** Everything loaded, put under its months; `more` says that older ones wait, so the last day may not be whole and is held back. */
export function shelvesOf(items, today, more = false) {
  const days = new Map();
  for (const x of items) { const d = placeOf(x); if (d) days.set(d, [...(days.get(d) ?? []), x]); }
  const order = (d) => `${d}-99-99`.slice(0, 10), list = [...days].sort((a, b) => order(b[0]).localeCompare(order(a[0])));
  if (more && list.length > 1) list.pop();
  const out = [];
  for (const [day, inside] of list) {
    const key = day > today ? 'next' : day.slice(0, 7), last = out.at(-1), rows = rowsOf(inside);
    const one = { day, exact: day.length === 10, name: day.length === 10 ? `${Number(day.slice(8))}` : '', week: day.length === 10 ? say.long(day).split(' ')[0].replace(',', '') : '', loose: day.length === 7 ? 'Some time this month' : day.length === 4 ? 'Some time this year' : '', rows };
    if (last?.key === key) last.days.push(one); else out.push({ key, title: key === 'next' ? 'Still to come' : day.length === 4 ? day : say.month(`${key}-01`), year: key === 'next' || day.length === 4 ? '' : day.slice(0, 4), days: [one] });
  }
  return out;
}
export const whenWords = (day, today) => (day.length === 4 ? `Some time in ${day}` : day.length === 7 ? `Some time in ${say.month(`${day}-01`)} ${day.slice(0, 4)}` : day === today ? 'Today' : day === shift(today, -1) ? 'Yesterday' : `${say.long(day)}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`);
/** What she logged most, to choose one symptom from. */
export function symptomsOf(entries, most = 12) {
  const by = new Map();
  for (const e of entries) if (e.termCode && !e.duplicateOfId) { const had = by.get(e.termCode); if (had) had.n += 1; else by.set(e.termCode, { code: e.termCode, name: e.name, n: 1 }); }
  return [...by.values()].sort((a, b) => b.n - a.n).slice(0, most);
}
