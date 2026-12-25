// Turns her own readings into what the Measurements screen shows. Pure: no calls and no clock of its own.
// Nothing is judged: no ranges, no targets, no colours for high or low. A reading is shown as she logged it.
import { gap, many } from './calendar.js';
import { shift } from './day.js';
import { clock, localDay } from './log.js';

/** Units: how it is sent and stored, the word shown, how to reach the first unit of its kind, and the decimals shown. `far` only catches slips of the finger. */
export const KINDS = {
  bp: { name: 'Blood pressure', types: ['BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC'], units: [['mm[Hg]', 'mmHg', 0]], add: 'Add a reading', far: [30, 300] },
  kg: { name: 'Weight', types: ['WEIGHT'], units: [['kg', 'kg', 1], ['[lb_av]', 'lb', 1]], step: [0.1, 0.1], from: 60, pad: 1, add: 'Add your weight', far: [20, 400] },
  sugar: { name: 'Blood glucose', types: ['BLOOD_GLUCOSE'], units: [['mg/dL', 'mg/dL', 0], ['mmol/L', 'mmol/L', 1]], step: [1, 0.1], from: 95, pad: 10, add: 'Add a reading', far: [10, 1000] },
  temp: { name: 'Temperature', types: ['BODY_TEMPERATURE'], units: [['Cel', '°C', 1], ['[degF]', '°F', 1]], step: [0.1, 0.1], from: 36.8, pad: 0.4, add: 'Add your temperature', far: [25, 45] },
  pulse: { name: 'Pulse', types: ['HEART_RATE'], units: [['/min', 'a minute', 0]], step: [1], from: 72, pad: 6, add: 'Add your pulse', far: [20, 300] },
  cm: { name: 'Height', types: ['HEIGHT'], units: [['cm', 'cm', 0], ['[in_i]', 'in', 1]], step: [1, 0.5], from: 160, pad: 2, add: 'Add your height', far: [50, 250] },
};
export const ORDER = ['kg', 'sugar', 'temp', 'pulse', 'cm'];
export const ARMS = [['LEFT', 'Left arm'], ['RIGHT', 'Right arm']];
export const MEALS = [['BEFORE_FOOD', 'Before food'], ['AFTER_FOOD', 'After food'], ['BEFORE_BED', 'Before bed']];
export const SPANS = [['Month', 30], ['3 months', 91], ['Year', 365]];
const TAG = { bp: ['arm', ARMS], sugar: ['context', MEALS] };
export const tagsOf = (kind) => TAG[kind]?.[1] ?? [];

// ---- units
const TO_FIRST = { '[lb_av]': (v) => v * 0.45359237, 'mmol/L': (v) => v * 18.0156, '[degF]': (v) => (v - 32) / 1.8, '[in_i]': (v) => v * 2.54, g: (v) => v / 1000, m: (v) => v * 100 };
const FROM_FIRST = { '[lb_av]': (v) => v / 0.45359237, 'mmol/L': (v) => v / 18.0156, '[degF]': (v) => v * 1.8 + 32, '[in_i]': (v) => v / 2.54 };
/** A value in another unit of its kind. Same unit, same number. */
export function convert(value, from, to) { if (from === to) return value; const first = (TO_FIRST[from] ?? ((v) => v))(value); return (FROM_FIRST[to] ?? ((v) => v))(first); }
const unitOf = (kind, code) => KINDS[kind].units.find(([c]) => c === code) ?? null;
export const wordOf = (kind, code) => unitOf(kind, code)?.[1] ?? code ?? '';
export const shown = (kind, value, code) => value.toFixed(unitOf(kind, code)?.[2] ?? 1);
const plain = (v) => String(Number(Number(v).toFixed(4)));

// ---- readings
/** One reading: a blood pressure pair is one, by its pairing. A reading set aside as a copy of another is left out. */
export function readingsOf(kind, rows) {
  const make = (r, more) => ({ id: r.id, kind, v: Number(r.value), unit: r.unitCode, word: r.unit, day: r.measuredAt ? localDay(r.measuredAt) : r.measuredOn?.precision === 'DAY' ? r.measuredOn.value.slice(0, 10) : null, at: r.measuredAt ?? null, on: r.measuredOn ?? null, revision: r.revision, meta: r.metadata ?? null, made: r.createdAt, ...more });
  const kept = rows.filter((r) => !r.duplicateOfId);
  let out;
  if (kind !== 'bp') out = kept.map((r) => make(r));
  else {
    const pairs = new Map();
    for (const r of kept) { const key = r.pairingId ?? `${r.measuredAt ?? r.measuredOn?.value}`; pairs.set(key, { ...pairs.get(key), [r.type.slice(15)]: r }); }
    out = [...pairs.values()].filter((p) => p.SYSTOLIC && p.DIASTOLIC).map(({ SYSTOLIC: s, DIASTOLIC: d }) => make(s, { id: s.pairingId ?? s.id, paired: !!s.pairingId, w: Number(d.value), revision: s.revision + d.revision - 1 }));
  }
  return out.sort(newest);
}
const when = (r) => `${r.day ?? '0000'} ${r.at ? new Date(r.at).toTimeString().slice(0, 5) : '99:99'} ${r.made ?? ''}`;
/** Newest first. On one day a reading without a time comes first, and one without a day comes last. */
const newest = (a, b) => when(b).localeCompare(when(a));
export const wordsOf = (r) => (r.kind === 'bp' ? `${plain(r.v)}/${plain(r.w)}` : unitOf(r.kind, r.unit) ? asLogged(r) : plain(r.v));
/** What she logged is never rounded away: 61.25 stays 61.25, and 61 kg reads 61.0. */
const asLogged = (r) => { const p = plain(r.v), least = shown(r.kind, r.v, r.unit); return Number(least) === Number(p) ? least : p; };
export const unitWord = (r) => unitOf(r.kind, r.unit)?.[1] ?? r.word;
export const tagOf = (r) => { const [key, list] = TAG[r.kind] ?? []; return key ? list.find(([k]) => k === r.meta?.[key])?.[1] ?? '' : ''; };
export const tagCode = (r) => { const [key, list] = TAG[r.kind] ?? []; return key && list.some(([k]) => k === r.meta?.[key]) ? r.meta[key] : null; };
/** Her note about it, kept beside anything else already stored with the reading. Nothing to send when it did not change. */
export function metaFor(kind, tag, r) {
  const key = TAG[kind]?.[0];
  if (!key || (r ? tagCode(r) : null) === tag) return {};
  const { [key]: _, ...rest } = r?.meta ?? {}, next = tag ? { ...rest, [key]: tag } : rest;
  return { metadata: Object.keys(next).length ? next : null };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
export const dayWord = (day, today) => (!day ? 'Day not known' : day === today ? 'Today' : day === shift(today, -1) ? 'Yesterday' : `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`);
export const whenWords = (r, today) => dayWord(r.day, today) + (r.at ? `, ${clock(r.at)}` : '');

// ---- what she types
/** Reads a typed number. A comma counts as the decimal point. Null when it is not one. */
export const numberOf = (text) => { const t = String(text).trim().replace(',', '.'); return /^\d+(\.\d+)?$|^\.\d+$/.test(t) && Number(t) > 0 ? Number(t) : null; };
export const typed = (text) => text.replace(/[^\d.,]/g, '').slice(0, 6);
/** Why it can not be saved, or '' when it can. */
export function problem(kind, { sys, dia, v }) {
  if (kind !== 'bp') return numberOf(v) === null ? 'Enter a number first.' : '';
  const a = numberOf(sys), b = numberOf(dia);
  if (a === null || b === null) return 'Enter both numbers, the top one and the bottom one.';
  if (a > 400 || b > 400) return 'That number is too long. Check your monitor.';
  return a <= b ? 'The top number is always the bigger one. Check your monitor and swap them.' : '';
}
/** True for a number no such reading has, like 368 for a temperature: she is asked to look once more, never refused. */
export function farOff(kind, value, unit) { const [lo, hi] = KINDS[kind].far, first = convert(value, unit, KINDS[kind].units[0][0]); return first < lo || first > hi; }
/** One step up or down, from what is typed, else from her last one, else from a plain starting point. */
export function nudge(kind, text, unit, last, way) {
  const i = KINDS[kind].units.findIndex(([c]) => c === unit), step = KINDS[kind].step[i], now = numberOf(text), base = now ?? (last ? convert(last.v, last.unit, unit) : convert(KINDS[kind].from, KINDS[kind].units[0][0], unit));
  return Math.max(step, base + (now === null && !last ? 0 : way * step)).toFixed(step < 1 ? 1 : 0);
}
/** What is typed, in the other unit. */
export const retype = (kind, text, from, to) => { const n = numberOf(text); return n === null || from === to ? text : shown(kind, convert(n, from, to), to); };

// ---- the chart
const STEPS = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
function scale(kind, vals, unit) {
  const pad = kind === 'bp' ? 8 : convert(KINDS[kind].pad, KINDS[kind].units[0][0], unit) - (unit === '[degF]' ? 32 : 0);
  let lo = Math.min(...vals) - pad, hi = Math.max(...vals) + pad;
  if (kind === 'bp') { lo = Math.min(lo, 58); hi = Math.max(hi, 138); }
  const step = STEPS.find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 5) ?? 500;
  lo = Math.max(0, Math.floor(lo / step) * step); hi = Math.ceil(hi / step - 1e-9) * step;
  const ticks = []; for (let t = lo; t <= hi + 1e-6; t += step) ticks.push(Number(t.toFixed(1)));
  return { lo, hi, ticks };
}
const along = (r) => (r.at ? (new Date(r.at).getHours() * 60 + new Date(r.at).getMinutes()) / 1440 : 0.5);
/** Readings of one time span on true dates, so a gap between readings looks like a gap. All in the unit of her newest one. */
export function chartOf(kind, list, days, today) {
  const first = shift(today, -days + 1), rows = list.filter((r) => r.day && r.day >= first && r.day <= today).reverse();
  if (!rows.length) return null;
  const unit = list.find((r) => r.day)?.unit ?? rows[0].unit, val = (r) => convert(r.v, r.unit, unit);
  const { lo, hi, ticks } = scale(kind, rows.flatMap((r) => (kind === 'bp' ? [r.v, r.w] : [val(r)])), unit), y = (v) => 100 - ((v - lo) / (hi - lo)) * 100, x = (r) => 4 + 92 * ((gap(first, r.day) + along(r)) / days);
  const marks = rows.map((r) => ({ id: r.id, x: x(r), y: y(val(r)), h: kind === 'bp' ? y(r.w) - y(r.v) : 0, hollow: kind === 'sugar' && tagCode(r) === 'AFTER_FOOD', top: kind === 'bp' ? plain(r.v) : shown(kind, val(r), unit), low: kind === 'bp' ? plain(r.w) : '' }));
  return { rows, unit, ticks: ticks.map((t) => ({ y: y(t), name: String(t) })), marks, line: kind === 'bp' || kind === 'sugar' ? '' : marks.map((m, i) => `${i ? 'L' : 'M'}${m.x.toFixed(2)} ${m.y.toFixed(2)}`).join(''), dates: [first, shift(first, Math.floor(days / 2)), today].map((d) => dayWord(d, today)), mixed: rows.some((r) => r.unit !== unit) };
}
/** The mark nearest to where she touched. */
export const nearest = (marks, x) => marks.reduce((a, b) => (Math.abs(b.x - x) <= Math.abs(a.x - x) ? b : a)).id;
export const chartWords = (kind, c, today) => `${KINDS[kind].name}, ${many(c.rows.length, 'reading')}. ${c.rows.slice(-12).map((r) => `${dayWord(r.day, today)} ${wordsOf(r)}`).join(', ')}`;
/** The shortest span that shows every reading of the newest three months, so a new user does not start on an almost empty chart. */
export const startSpan = (list, today) => { const old = list.filter((r) => r.day && r.day >= shift(today, -90)).at(-1); return old ? (old.day >= shift(today, -29) ? 0 : 1) : list.some((r) => r.day && r.day >= shift(today, -364)) ? 2 : 1; };
/** The small line beside a kind. Glucose has none: before and after food do not belong on one line. */
export function spark(kind, list) {
  const rows = list.filter((r) => r.day).slice(0, 12).reverse();
  if (kind === 'sugar' || rows.length < 3) return '';
  const unit = rows.at(-1).unit, v = rows.map((r) => convert(r.v, r.unit, unit)), a = Math.min(...v), b = Math.max(...v), t = rows.map((r) => gap(rows[0].day, r.day) + along(r)), wide = t.at(-1) - t[0] || 1;
  return rows.map((_, i) => `${i ? 'L' : 'M'}${(4 + (70 * (t[i] - t[0])) / wide).toFixed(1)} ${(b === a ? 16 : 27 - (22 * (v[i] - a)) / (b - a)).toFixed(1)}`).join('');
}
