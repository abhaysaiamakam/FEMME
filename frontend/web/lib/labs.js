/** Her results over time: every value beside the range its own report printed. FEMME says where a value sits against that printed range and nothing about what it means. Pure: no calls and no clock. */
import { many, say } from './calendar.js';
import { dayWord } from './pcos.js';

const num = (t) => (t === null || t === undefined || t === '' || !Number.isFinite(Number(t)) ? null : Number(t));
const up = (t) => t.replace(/^./, (c) => c.toUpperCase());
const N = '(\\d+(?:[.,]\\d+)?)', TWO = new RegExp(`^${N}\\s*(?:-|–|—|to)\\s*${N}$`, 'i'), UNDER = new RegExp(`^(?:<=?|≤|up ?to|less than|below|max(?:imum)?)\\s*${N}$`, 'i'), OVER = new RegExp(`^(?:>=?|≥|more than|above|greater than|at least|min(?:imum)?)\\s*${N}$`, 'i');
/** The printed range as its two ends; an end the report left open is null. Nothing when it cannot be read for certain. */
export function endsOf(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim(), n = (x) => Number(x.replace(',', '.')), two = TWO.exec(t), under = UNDER.exec(t), over = OVER.exec(t);
  if (two) return n(two[1]) < n(two[2]) ? [n(two[1]), n(two[2])] : null;
  return under ? [null, n(under[1])] : over ? [n(over[1]), null] : null;
}
export const rangeSaid = (text) => (text ? text.replace(/\s*[-–—]\s*(?=\d)/, ' to ') : '');
/** Where a value sits against its own printed range, as the server worked it out. A place, never a judgement. */
export const PLACE = { WITHIN: 'Inside the range on that report', ABOVE: 'Above the range on that report', BELOW: 'Below the range on that report' };
const SHORT = { WITHIN: 'inside its range', ABOVE: 'above its range', BELOW: 'below its range' };
const APART = { NOT_A_NUMBER: 'It is written in words, so it is not on the picture.', NO_UNIT: 'The report printed no unit, so it is not on the picture.', NO_REFERENCE_UNIT: 'The report printed no unit, so it is not on the picture.', UNIT_NOT_RECOGNISED: 'It is in another unit, so it is not on the picture.', DIFFERENT_KIND_OF_UNIT: 'It is in another unit, so it is not on the picture.', NEEDS_A_TEST_SPECIFIC_FACTOR: 'It is in another unit, so it is not on the picture.' };

/** One test as the server gives it: every result in order, those that can share one picture, and those with no date. */
export function lineOf(series, today) {
  const unit = series.referenceUnit?.unit ?? '';
  const one = (p) => {
    const said = [num(p.value) !== null ? String(num(p.value)) : p.textValue, p.unit].filter(Boolean).join(' '), y = num(p.valueInReferenceUnit), value = p.collected?.value ?? (p.date ? new Date(p.date.sortKey).toISOString().slice(0, 10) : ''), exact = value.length >= 10;
    return { id: p.id, day: value.slice(0, 10), exact, when: !value ? 'No date' : exact ? dayWord(value.slice(0, 10), today) : value.length === 7 ? `${say.month(`${value}-01`)} ${value.slice(0, 4)}` : value.slice(0, 4), said, value: num(p.value) !== null ? String(num(p.value)) : p.textValue ?? '', unit: p.unit ?? '', y, ends: p.unit === series.referenceUnit?.unit ? endsOf(p.referenceRange) : null, own: endsOf(p.referenceRange), printed: rangeSaid(p.referenceRange), place: p.positionInItsRange, flag: p.reportedFlag, apart: y === null || !exact ? APART[p.notComparedBecause] ?? (exact || !value ? '' : 'The report’s day is not known, so it is not on the picture.') : '', doc: p.sourceDocumentId };
  };
  const all = series.points.map(one);
  return { code: series.test.code, name: series.test.display, short: series.test.display.replace(/\s*\(.*\)$/, ''), panel: series.test.panel, unit, all, drawn: all.filter((p) => p.y !== null && p.exact), undated: series.undated.map(one) };
}
export const printedLine = (p) => (p.printed ? `Range printed on that report: ${p.printed}${p.unit ? ` ${p.unit}` : ''}` : 'That report printed no range.');
export const rowWords = (p) => `${up(p.when)}${SHORT[p.place] ? `, ${SHORT[p.place]}` : ''}`;
/** What happened, and nothing more. */
export function betweenWords(line) {
  const [a, z] = [line.drawn[0], line.drawn.at(-1)];
  if (!a) return '';
  if (a === z) return `One result so far, from ${z.when}. When you add another report, they will be joined here.`;
  return `${a.y === z.y ? `${z.y} both times` : `From ${a.y} to ${z.y}`}, between ${a.when} and ${z.when}. ${many(line.drawn.length, 'result')} in all.`;
}

// ---- the picture
const round = (n) => Number(n.toPrecision(12));
/** The lowest and highest line of the picture: every result and every printed range fits, with a little air. */
export function frameOf(points) {
  const all = points.flatMap((p) => [p.y, ...(p.ends ?? []).filter((n) => n !== null)]), low = Math.min(...all), high = Math.max(...all), air = (high - low || Math.abs(high) || 1) * 0.16;
  return { low: Math.max(0, round(low - air)), high: round(high + air) };
}
/** Where each result stands, in percent. Time is true to scale; days that would touch are nudged apart. */
export function spotsOf(points) {
  const { low, high } = frameOf(points), t = points.map((p) => Date.parse(p.day)), from = t[0], long = t.at(-1) - from || 1, place = (n) => (100 * (n - low)) / (high - low), least = Math.min(11, 88 / Math.max(1, points.length - 1));
  let x = points.map((p, i) => (points.length === 1 ? 50 : 6 + (88 * (t[i] - from)) / long));
  for (let i = 1; i < x.length; i += 1) x[i] = Math.max(x[i], x[i - 1] + least);
  const over = x.at(-1) - 94; if (points.length > 1 && over > 0) { x[x.length - 1] = 94; for (let i = x.length - 2; i >= 0; i -= 1) x[i] = Math.min(x[i], x[i + 1] - least); }
  return points.map((p, i) => ({ ...p, x: x[i], b: place(p.y) }));
}
/** The printed ranges behind the results: one band while the range stays the same, a new one where a report printed another. */
export function bandsOf(spots) {
  const { low, high } = frameOf(spots), out = [];
  spots.forEach((p, i) => {
    if (!p.ends) return;
    const l = i ? (spots[i - 1].x + p.x) / 2 : 0, r = i < spots.length - 1 ? (p.x + spots[i + 1].x) / 2 : 100, a = p.ends[0] ?? low, z = p.ends[1] ?? high, last = out.at(-1);
    if (last && last.low === p.ends[0] && last.top === p.ends[1] && Math.abs(last.l + last.w - l) < 0.01) last.w = r - last.l; else out.push({ key: p.id, a, z, low: p.ends[0], top: p.ends[1], l, w: r - l, b: (100 * (a - low)) / (high - low), h: (100 * (z - a)) / (high - low) });
  });
  return out;
}
/** The dates under the picture: the first, the last, and those between that have room. */
export function datesOf(spots) {
  const out = [];
  spots.forEach((p, i) => { const last = out.at(-1), end = i === spots.length - 1; if (end && last && out.length > 1 && p.x - last.x < 24) out.pop(); if (!out.length || p.x - out.at(-1).x >= 24 || end) out.push({ id: p.id, x: p.x, day: `${Number(p.day.slice(8))} ${say.short(p.day)}`, year: p.day.slice(0, 4) }); });
  return out.length === 2 && out[1].x - out[0].x < 20 ? [out[1]] : out;
}
/** One value on its own printed range, as a small ruler: the range is the middle, and a value far outside rests at the edge. */
export function rulerOf(p) {
  const v = num(p.value), e = p.own;
  if (v === null || !e) return null;
  const [lo, hi] = e, wide = lo !== null && hi !== null ? hi - lo : (hi ?? lo) || 1, from = lo === null ? 0 : Math.max(0, lo - wide * 0.5), to = hi === null ? lo + wide : hi + wide * 0.5, at = (n) => Math.max(0, Math.min(100, (100 * (n - from)) / (to - from)));
  return { l: lo === null ? 0 : at(lo), r: hi === null ? 100 : at(hi), dot: Math.max(3, Math.min(97, at(v))) };
}

// ---- names FEMME does not know
/** Results whose printed name is not one FEMME knows, put together by that name. Her "none of these" is kept, so it is not asked again. */
export function unknownOf(all) {
  const by = new Map();
  for (const r of all) if (!r.duplicateOfId && r.verification !== 'REJECTED' && !['EXACT', 'CHOSEN'].includes(r.testMapping)) { const k = r.testName.trim().toLowerCase(); by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by.values()].map((list) => { const l = [...list].sort((a, b) => (b.collectedOn?.value ?? '').localeCompare(a.collectedOn?.value ?? '')); return { name: l[0].testName, list: l, asked: l.every((r) => r.testMapping === 'DECLINED') }; });
}
export const resultSaid = (r) => [num(r.value) !== null ? String(num(r.value)) : r.textValue ?? r.value, r.unit].filter(Boolean).join(' ');
/** Tests to offer for a printed name: those that share a word with it come first. */
export function offersFor(name, terms, typed) {
  const q = typed.trim().toLowerCase(), words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3), hay = (t) => [t.display, ...(t.synonyms ?? [])].join(' ').toLowerCase();
  if (q) return terms.filter((t) => hay(t).includes(q));
  return terms.map((t) => [words.filter((w) => hay(t).includes(w)).length, t]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, t]) => t);
}
