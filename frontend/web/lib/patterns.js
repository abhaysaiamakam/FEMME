import { say } from './calendar.js';

/** Find my patterns: what the search of her own records found, in words and in days. The counting is the server's; nothing is judged here. */
const NAMES = { headache: ['headache', 'headaches'], night_sweats: ['night sweats'], hot_flushes: ['hot flush', 'hot flushes'], fatigue: ['tiredness'], bloating: ['bloating'], pelvic_pain: ['pelvic pain'], low_mood: ['low mood'], anxiety: ['anxiety'], irritability: ['irritability'], sleep_disturbance: ['disturbed sleep'], breast_tenderness: ['breast tenderness'], nausea: ['nausea'], acne: ['acne'], heavy_bleeding: ['heavy bleeding'] };
const up = (t) => t.replace(/^./, (c) => c.toUpperCase());
const codeOf = (name) => { const [domain, code = ''] = name.split('.'); return domain === 'migraine-episodes' ? 'migraine' : code.toLowerCase(); };
/** `symptoms.night_sweats` as she would say it: one, or several. */
export const nameOf = (name, several = false) => { const code = codeOf(name), known = NAMES[code] ?? (code === 'migraine' ? ['migraine', 'migraines'] : [code.replace(/_/g, ' ')]); return (several && known[1]) || known[0]; };
export const shift = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 864e5).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const full = (day) => `${say.date(day)} ${day.slice(0, 4)}`;

/** When the second thing came, counted from the first. */
export const nearWords = ({ from, to }, a) => (from === 0 ? `on the same day as ${a}${to === 0 ? '' : to === 1 ? ', or the day after' : `, or up to ${to} days after`}` : `${from === to ? from : `${from} to ${to}`} day${to === 1 ? '' : 's'} after ${a}`);
export function headline(p, within) {
  const a = nameOf(p.first), b = nameOf(p.second, true);
  return { title: `${up(b)} often came with ${a}`, line: `${p.hits} of your ${p.events} ${b} began ${nearWords(within, a)}.` };
}
/** What her cycle alone would give, as a whole number; the server gives it only for a woman with periods. */
export const usualCount = (p) => (typeof p.expected === 'number' ? Math.round(p.expected) : Math.round((p.events * p.windowDays) / p.days));

/** Each beginning of the second thing, with the first thing it came with (the nearest before it), or none. */
export function pairsOf(p, spells, within) {
  const firsts = spells[p.first] ?? [];
  return (spells[p.second] ?? []).map((day) => ({ day, from: [...firsts].reverse().find((a) => gap(a, day) >= within.from && gap(a, day) <= within.to) ?? null }));
}
/** The months searched, newest first: every day she logged, where each thing began, and which two belong together. */
export function monthsOf(p, result) {
  const { window, spells, searchedDays, withinDays } = result, pairs = pairsOf(p, spells, withinDays), months = [];
  for (let m = window.from.slice(0, 7); m <= window.to.slice(0, 7); m = shift(`${m}-28`, 5).slice(0, 7)) {
    const last = Number(shift(`${shift(`${m}-28`, 5).slice(0, 7)}-01`, -1).slice(8)), inside = (d) => d.slice(0, 7) === m, n = (d) => Number(d.slice(8));
    const logged = searchedDays.flatMap(([a, b]) => { const from = a > `${m}-01` ? a : `${m}-01`, to = b < `${m}-${last}` ? b : `${m}-${last}`; return from > to ? [] : [[n(from), n(to)]]; });
    months.push({ key: m, name: say.month(`${m}-01`), short: say.month(`${m}-01`).slice(0, 3), year: m.slice(0, 4), last, logged, first: (spells[p.first] ?? []).filter(inside).map(n), second: pairs.filter((x) => inside(x.day)).map((x) => ({ n: n(x.day), day: x.day, from: x.from, at: x.from ? n(x.day) - gap(x.from, x.day) : null })) });
  }
  return months.reverse();
}
export const adds = (p, result) => pairsOf(p, result.spells, result.withinDays).filter((x) => x.from).length === p.hits && (result.spells[p.second] ?? []).length === p.events;
/** The days of one month in order, each told once. */
export function daysOf(month, p) {
  const a = nameOf(p.first), b = nameOf(p.second), rows = new Map(), put = (n, what) => rows.set(n, [...(rows.get(n) ?? []), what]);
  month.first.forEach((n) => put(n, a)); month.second.forEach((x) => put(x.n, b));
  return [...rows].sort((x, y) => x[0] - y[0]).map(([n, what]) => ({ day: `${month.key}-${String(n).padStart(2, '0')}`, what: up(what.join(' and ')), together: month.second.some((x) => x.from && (x.n === n || x.at === n)) }));
}
export const loggedDays = (ranges) => ranges.reduce((sum, [a, b]) => sum + gap(a, b) + 1, 0);
/** What was tried, in her words. */
export const triedOf = (result) => result.searched.map(([a, b]) => `${up(nameOf(a))}, then ${nameOf(b)}`);

/** Why there was not enough to look at yet, and what would help. Never a fault of hers. */
export const NOT_YET = {
  NOT_YET_DUE: ['FEMME needs a longer history', 'It looks only when about half a year of days is there. With fewer, two things can land together by luck.', 'log'],
  TOO_SHORT: ['FEMME needs a longer history', 'It looks only when about half a year of days is there. With fewer, two things can land together by luck.', 'log'],
  LOGGING_TOO_THIN: ['Too many days are empty', 'A day with nothing written down could have been a good day or a bad one, so FEMME can’t count it. A tap on how you feel is enough for a day.', 'log'],
  CYCLE_CHECK_NOT_POSSIBLE: ['FEMME needs more of your periods', 'It has to tell a pattern apart from your cycle, and too few periods are written down for that.', 'periods'],
  TOO_FEW_CYCLES: ['FEMME needs more cycles to compare', 'It learns your own cycle first, so it doesn’t mistake it for something new. Very long cycles are left out of that, because they are hard to compare.', 'periods'],
  TOO_LARGE: ['There is too much to look through at once', 'Your records are all kept. This search can’t read this many together yet.', ''],
};
export const notYet = (finding) => NOT_YET[finding?.missingInformation?.[0]] ?? NOT_YET.TOO_SHORT;

/** ask, off (not offered here), wait (on, nothing counted), closed (she is not one of those searched), early, none or found. */
export function stateOf({ search, finding, closed }) {
  if (!search.available) return 'off';
  if (!search.on) return 'ask';
  if (closed) return 'closed';
  if (!finding) return 'wait';
  if (finding.outcome !== 'RESULT') return 'early';
  return finding.result.patterns.length ? 'found' : 'none';
}
