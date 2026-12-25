/** The thyroid space: each result beside the range its own report printed, with her tablets and how she felt on the same months. FEMME never says high, low, better or worse, and never anything about a dose. Pure: no calls and no clock. */
import { gap, many, monthDays, monthOf, say, turn } from './calendar.js';
import { dayOf } from './log.js';
import { dayWord } from './pcos.js';

export const TESTS = [['TSH', 'TSH'], ['T4_FREE', 'Free T4'], ['T3_FREE', 'Free T3'], ['T4_TOTAL', 'Total T4'], ['T3_TOTAL', 'Total T3'], ['ANTI_TPO', 'Anti-TPO']];
export const FEEL = [['tired', 'Tired', ['FATIGUE', 'LOW_ENERGY']], ['low', 'Low mood', ['LOW_MOOD']], ['anxious', 'Anxious', ['ANXIETY']], ['sleep', 'Poor sleep', ['SLEEP_DISTURBANCE']], ['hair', 'Hair loss', ['HAIR_LOSS']], ['weight', 'Weight change', ['WEIGHT_CHANGE']]];
/** What she can add for today with one tap; the names the rest of FEMME uses. */
export const TODAY = [['FATIGUE', 'Fatigue', 'Tired'], ['LOW_MOOD', 'Low mood', 'Low mood'], ['ANXIETY', 'Anxiety', 'Anxious'], ['SLEEP_DISTURBANCE', 'Disturbed sleep', 'Slept badly'], ['HAIR_LOSS', 'Hair loss', 'Hair loss'], ['WEIGHT_CHANGE', 'Change in weight', 'Weight change']];
/** From the draft pack (NHS and NICE pages). Not clinically reviewed; the same for everyone, never set off by her results. */
export const SOON = ['Shortness of breath', 'A lump in the neck that grows quickly', 'A hoarse voice that is new', 'Trouble swallowing'];
export const KNOW = [['If you take biotin', 'Biotin is in many hair, skin and nail tablets. A lot of it can make thyroid results look higher or lower than they are. Tell your doctor and the lab if you take it.'], ['If you are pregnant or planning to be', 'Tell your doctor that you have a thyroid condition. They may need to look at your medicine again.'], ['How you feel can take time', 'After a treatment changes, it can take weeks or months before you feel different.']];
const kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED', MONTHS = 12;
const num = (t) => (t === null || t === undefined || t === '' || !Number.isFinite(Number(t)) ? null : Number(t));

// ---- results
/** "0.4 - 4.0", "< 34", "up to 5": the two ends as printed, or nothing when it cannot be read for certain. */
export function rangeOf(text) {
  const t = String(text ?? '').trim(), two = /^(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)$/i.exec(t), under = /^(?:<|≤|up to|less than)\s*(\d+(?:\.\d+)?)$/i.exec(t);
  if (two) return Number(two[1]) < Number(two[2]) ? [Number(two[1]), Number(two[2])] : null;
  return under ? [0, Number(under[1])] : null;
}
/** One test over time. Results are drawn together only when they share a unit; the rest stay in the list as printed. */
export function pointsOf(series) {
  const unit = series?.referenceUnit?.unit ?? null, all = (series?.points ?? []).filter((p) => p.collected?.value).map((p) => { const same = p.unit === unit; return { id: p.id, day: p.collected.value.slice(0, 10), exact: p.collected.precision === 'DAY' || p.collected.precision === 'DATETIME', y: num(p.valueInReferenceUnit), range: same ? rangeOf(p.referenceRange) : null, said: [num(p.value) !== null ? String(num(p.value)) : p.textValue, p.unit].filter(Boolean).join(' '), printed: p.referenceRange ?? '' }; });
  return { unit, all: all.sort((a, b) => a.day.localeCompare(b.day)), drawn: all.filter((p) => p.y !== null && p.exact) };
}
/** A round top for the picture that keeps every dot and every printed range inside it. It always starts at zero. */
export function topOf(points) {
  const most = Math.max(0, ...points.flatMap((p) => [p.y, p.range?.[1] ?? 0])) * 1.12;
  if (!most) return 1;
  const ten = 10 ** Math.floor(Math.log10(most));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * ten).find((n) => n >= most - 1e-9);
}
export const printedWords = (p) => (p.printed ? `The report’s range: ${p.printed.replace(/\s*-\s*/, ' to ')}` : 'The report printed no range');
export const dateWords = (p, today) => (p.exact ? dayWord(p.day, today) : `${say.month(p.day)} ${p.day.slice(0, 4)}`);
/** Her latest result of the first test in the list that has one. */
export function leadOf(series, today) {
  for (const [code, name] of TESTS) { const p = series[code]?.all.at(-1); if (p) return [`Your last ${name} was ${p.said}`, `${dateWords(p, today).replace(/^./, (x) => x.toUpperCase())}. ${printedWords(p)}.`]; }
  return ['No thyroid results yet', 'Until then, keep your tablets and your energy here. It takes two taps a day.'];
}

// ---- the twelve months, lined up
export const sinceOf = (today) => turn(monthOf(today), 1 - MONTHS);
const spanOf = (today) => { const from = sinceOf(today), end = monthDays(monthOf(today)).at(-1); return { from, end, days: gap(from, end) + 1 }; };
/** Where a day stands across the twelve months, from 0 to 100, with every month equally wide. */
export function at(day, today) {
  const from = sinceOf(today), m = (Number(day.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(from.slice(5, 7)), days = monthDays(monthOf(day)).length;
  return Math.max(0, Math.min(100, ((m + (Number(day.slice(8, 10)) - 0.5) / days) / MONTHS) * 100));
}
/** Days with a feeling, for each month: two entries on one day are one day. */
export function monthsOf(entries, codes, today) {
  const from = sinceOf(today), days = new Set(entries.filter((e) => kept(e) && codes.includes(e.termCode)).map(dayOf).filter((d) => d && d >= from && d <= today));
  return Array.from({ length: MONTHS }, (_, i) => { const first = turn(from, i); return { first, n: [...days].filter((d) => monthOf(d) === first).length }; });
}
export const feltOf = (entries, today) => FEEL.map(([key, name, codes]) => ({ key, name, months: monthsOf(entries, codes, today) })).map((f) => ({ ...f, n: f.months.reduce((a, m) => a + m.n, 0) }));
/** One bar for each medicine she linked: when it began and ended, as she wrote it. */
export function barsOf(meds, today) {
  const { from, end } = spanOf(today);
  return meds.map((m) => { const start = m.startedOn?.value?.slice(0, 10) ?? '', stop = m.endedOn?.value?.slice(0, 10) ?? '', full = (d, last) => (d.length === 10 ? d : d.length === 7 ? (last ? monthDays(`${d}-01`).at(-1) : `${d}-01`) : d ? `${d}-${last ? '12-31' : '01-01'}` : ''); return { id: m.id, name: m.name, strength: m.strength ?? '', start: full(start), stop: full(stop, true), live: m.status === 'ACTIVE' }; })
    .filter((b) => (b.start || b.live) && (!b.start || b.start <= end) && (!b.stop || b.stop >= from) && (b.live || b.stop))
    .map((b) => ({ ...b, l: b.start && b.start > from ? at(b.start, today) : 0, r: b.stop && b.stop < today ? at(b.stop, today) : at(today, today), since: b.start > from })).sort((a, b) => a.l - b.l || a.name.localeCompare(b.name));
}
/** The month letters under the picture. */
export const ticksOf = (today) => Array.from({ length: MONTHS }, (_, i) => { const first = turn(sinceOf(today), i); return { first, letter: say.month(first).slice(0, 1), name: `${say.month(first)} ${first.slice(0, 4)}` }; });
/** One month, from her own records: results, tablets, days she felt something, and weight. */
export function monthOne(first, { series, felt, meds, summary, today }) {
  const inIt = (d) => monthOf(d) === first, rows = [];
  for (const [code, name] of TESTS) for (const p of series[code]?.all ?? []) if (inIt(p.day)) rows.push([`${name}, ${dateWords(p, today)}`, p.said]);
  for (const b of barsOf(meds, today)) { if (b.start && inIt(b.start)) rows.push([`${b.name}${b.strength ? ` ${b.strength}` : ''}`, `Started ${say.date(b.start)}`]); if (b.stop && inIt(b.stop)) rows.push([`${b.name}${b.strength ? ` ${b.strength}` : ''}`, `Until ${say.date(b.stop)}`]); }
  for (const f of felt) { const n = f.months.find((m) => m.first === first)?.n; if (n) rows.push([f.name, many(n, 'day')]); }
  const s = summary?.result?.months?.find((m) => m.month === first.slice(0, 7)), d = s?.doses;
  if (d && d.taken + d.skipped + d.missed) rows.push(['Tablets marked', [d.taken ? `${d.taken} taken` : '', d.skipped ? `${d.skipped} skipped` : '', d.missed ? `${d.missed} missed` : ''].filter(Boolean).join(', ')]);
  for (const w of s?.weight ?? []) rows.push(['Weight', w.lowest === w.highest ? `${w.lowest} ${w.unit}` : `${w.lowest} to ${w.highest} ${w.unit}`]);
  return rows;
}

// ---- today
export const energyToday = (checks, today) => checks.filter((c) => c.kind === 'ENERGY' && c.rating && (c.occurredAt ? dayOf({ startedAt: c.occurredAt }) : c.occurredOn?.value) === today).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
export const todayOf = (entries, today) => new Set(entries.filter((e) => kept(e) && dayOf(e) === today).map((e) => e.termCode));
export const PAPER = { said: 'Thyroid condition', parts: { symptoms: ['How you felt', 'entry', 'entries'], medications: ['Medicines for your thyroid', 'medicine'], laboratory: ['Thyroid results', 'result'], measurements: ['Weight', 'reading'], 'check-ins': ['Mood and energy', 'check-in'] } };
