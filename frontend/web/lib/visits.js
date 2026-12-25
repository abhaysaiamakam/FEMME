// Her visits: what is next, what to ask, what was said. Her own words; nothing here is checked or judged.
import { gap, many, say } from './calendar.js';

const at = (v) => `${v.day}T${v.startTime ?? '99:99'}`;
/** `14:30` as `2:30 pm`. */
export const hour = (t) => { if (!/^\d\d:\d\d/.test(t ?? '')) return ''; const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3, 5)} ${h < 12 ? 'am' : 'pm'}`; };
export const until = (day, today) => { const n = gap(today, day); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 ? `In ${many(n, 'day')}` : `${many(-n, 'day')} ago`; };
/** The next one, what follows it, the ones nobody said anything about, and what is behind her. */
export function sorted(list, today) {
  const all = [...list].sort((a, b) => (at(a) < at(b) ? -1 : 1)), coming = all.filter((v) => v.status === 'PLANNED' && v.day >= today);
  return { next: coming[0] ?? null, coming: coming.slice(1), asked: all.filter((v) => v.status === 'PLANNED' && v.day < today).reverse(), past: all.filter((v) => v.status !== 'PLANNED').reverse() };
}
export const lineOf = (v) => [hour(v.startTime), v.clinicianName, v.place].filter(Boolean).join(', ');
export const leaf = (day) => { const d = new Date(`${day}T00:00:00Z`), f = (o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(d); return { month: f({ month: 'long' }), day: String(d.getUTCDate()), week: f({ weekday: 'long' }) }; };
export const kindFor = (stage) => (stage === 'PREGNANT' ? 'ANTENATAL' : stage === 'POSTPARTUM' ? 'POSTPARTUM' : 'OTHER');
export const NAMES = (stage) => ({ PREGNANT: ['Routine check', 'Scan', 'Blood test', 'Glucose test'], POSTPARTUM: ['Postnatal check', 'Baby’s check', 'Vaccination', 'Blood test'] }[stage] ?? ['Gynaecologist', 'Blood test', 'Ultrasound', 'Follow-up']);
export const EMPTY = { title: '', day: '', startTime: '', place: '', clinicianName: '', note: '' };
export const formOf = (v) => ({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, v[k] ?? ''])) });
export const wrongWith = (f, was) => (!f.title.trim() ? 'Say what the visit is for.' : !f.day ? 'Choose the day.' : was?.startTime && !f.startTime ? 'The time can be changed, but not taken out. Choose a time.' : '');
/** Only what she filled in; the optional ones are left out when empty. */
export const bodyOf = (f, more) => ({ ...more, title: f.title.trim(), day: f.day, ...Object.fromEntries(['startTime', 'place', 'clinicianName', 'note'].flatMap((k) => (f[k].trim() ? [[k, f[k].trim()]] : []))) });
/** Only what is different, so a visit is never written again for nothing. */
export const changesOf = (f, was) => Object.fromEntries(Object.keys(EMPTY).filter((k) => f[k].trim() !== (was[k] ?? '')).map((k) => [k, f[k].trim()]));
/** What each kind of line is called, and how it is asked for. */
export const NOTES = { QUESTION: ['What I want to ask', 'Your question', 'Add a question'], VISIT_SUMMARY: ['What was said', 'What was said', 'Write what was said'], FOLLOW_UP: ['What to do next', 'What to do next', 'Add something to do'], MEDICINE_CHANGE: ['Medicines we talked about', 'What you were told', 'Add a medicine change'] };
export const STARTS = { QUESTION: ['What does this result mean for me?', 'What are my options?', 'What should I watch for?', 'When should I come back?'], FOLLOW_UP: ['Book the next visit', 'Get a blood test', 'Bring my reports'] };
export const whole = (v) => [say.long(v.day), lineOf(v)].filter(Boolean).join('. ');

/** Her records since the last visit, with their values, as short lines a doctor can read. Nothing is judged. */
export function recordsOf(b) {
  if (!b) return [];
  const last = (l) => l?.at(-1), num = (n) => String(Math.round(n * 10) / 10), out = [], w = b.weight ?? [], first = w[0], end = last(w), up = last(b.bloodPressure?.systolic), down = (b.bloodPressure?.diastolic ?? []).filter((d) => d.day === up?.day).at(-1), sugar = last(b.bloodGlucose);
  for (const s of (b.symptoms ?? []).slice(0, 6)) out.push(`${s.name}: ${s.count === 1 ? 'once' : `${s.count} times`}${s.latestDay ? `, ${s.count === 1 ? '' : 'last '}on ${say.date(s.latestDay)}` : ''}`);
  if (end) out.push(`Weight: ${num(end.value)} ${end.unit} on ${say.date(end.day)}${first.day !== end.day ? ` (${num(first.value)} ${first.unit} on ${say.date(first.day)})` : ''}`);
  if (up && down) out.push(`Blood pressure: ${num(up.value)}/${num(down.value)} ${up.unit} on ${say.date(up.day)}`);
  if (sugar) out.push(`Blood glucose: ${num(sugar.value)} ${sugar.unit} on ${say.date(sugar.day)}`);
  if (b.medicines?.length) out.push(`Medicines: ${b.medicines.map((m) => [m.name, m.dosage && `${m.dosage}${m.dosageUnit ? ` ${m.dosageUnit}` : ''}`].filter(Boolean).join(' ')).join(', ')}`);
  for (const r of b.reports ?? []) out.push(`${r.type === 'SCAN_REPORT' ? 'Scan report' : 'Lab report'} of ${say.date(r.day)}`);
  return out;
}
