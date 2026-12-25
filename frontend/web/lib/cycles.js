/** Her cycles side by side, from the server's own calculations. Pure: it says only what those calculations support. */
import { gap, many, readDay, say } from './calendar.js';
import { shift } from './day.js';

export const FIRST = 7, NEEDED = 6; // the server judges a change only from this many
const COUNTED = 'INCLUDED', TALLEST = 120;
const short = (day) => `${Number(day.slice(8))} ${say.short(day).slice(0, 3)}`;
const span = (low, high) => (low === high ? many(low, 'day') : `${low} to ${high} days`);

/**
 * One strand for each period she logged, newest first. `days` is the length to the next period; for the newest one the
 * days so far, or none when her cycles are paused by a pregnancy or a birth. Without the server's calculations the
 * lengths are counted here, and nothing else is claimed.
 */
export function strandsOf(cycles, today, paused) {
  const kept = cycles.filter((c) => c.verification !== 'REJECTED' && c.periodStart <= today && (!c.computed || c.computed.state === COUNTED)).sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  return kept.map((c, i) => {
    const next = kept[i + 1], full = !!next, days = full ? (c.computed?.intervalToNextDays ?? gap(c.periodStart, next.periodStart)) : paused ? null : gap(c.periodStart, today) + 1;
    return { id: c.id, start: c.periodStart, until: full ? shift(next.periodStart, -1) : paused ? c.periodEnd ?? c.periodStart : today, days, now: !full && !paused, last: !full && paused, period: c.computed?.periodLengthDays ?? (c.periodEnd ? gap(c.periodStart, c.periodEnd) + 1 : null), flow: c.bleedingIntensity?.toLowerCase().replace('_', ' ') ?? '', missed: !!c.computed?.intervalSetAside };
  }).reverse().map((row, i, all) => ({ ...row, label: row.now ? 'So far' : short(row.start), year: i > 0 && all[i - 1].start.slice(0, 4) !== row.start.slice(0, 4) ? row.start.slice(0, 4) : '' }));
}

/** Her shortest and longest cycle of the last few, as the server counted them. */
export const rangeOf = (summary) => { const v = summary?.variability?.find((x) => x.label === 'LAST_6'); return v?.intervalCount && v.minimumDays !== null ? { low: v.minimumDays, high: v.maximumDays, count: v.intervalCount } : null; };
const trendOf = (trends, series) => trends?.trends?.find((t) => t.series === series) ?? null;
const about = (n) => many(Math.round(n), 'day');
const moved = (t) => t?.status === 'GENERATED' && (t.direction === 'LENGTHENING' || t.direction === 'SHORTENING') ? (t.direction === 'LENGTHENING' ? 'longer' : 'shorter') : '';

/** The one sentence at the top. "Usually" is only said when the approved rule looked at how much they differ and found it small. */
export function leadOf({ rows, summary, trends, paused, pregnant }) {
  if (!rows.length) return { lead: 'No periods here yet', sub: pregnant ? 'Periods you had before this pregnancy can be added any time.' : 'Add the ones you remember, and FEMME will lay them out here.', first: true };
  if (paused) return { lead: pregnant ? 'Your cycles before this pregnancy' : 'Your cycles before your baby', sub: pregnant ? 'They are kept here. Nothing is counted while you are pregnant.' : 'They are kept here. When a period comes back, log it and your history goes on.' };
  const range = rangeOf(summary), way = trendOf(trends, 'CYCLE_LENGTH'), turn = moved(way), flag = summary?.variabilityFlag?.exceedsThreshold ?? null;
  // a period that began days ago may not be over
  const lasts = rows.filter((r) => !r.now || r.days > 10).map((r) => r.period).filter(Boolean).slice(0, 7), bleed = lasts.length > 1 ? ` Your period lasts ${span(Math.min(...lasts), Math.max(...lasts))}.` : '';
  if (rows.length === 1) return { lead: 'Your first cycle is growing', sub: 'When your next period starts, FEMME will know how long this one was.', first: true };
  if (!range) return { lead: `${rows.length} periods, side by side`, sub: 'Each strand is one cycle, from the first day of a period to the next.' };
  const from = range.count === 1 ? 'your last full cycle' : `your last ${range.count} full cycles`;
  const note = flag && summary.variabilityFlag.observedRangeDays ? `They are up to ${many(summary.variabilityFlag.observedRangeDays, 'day')} apart. A doctor can tell you what that means for you.` : '';
  if (turn) return { lead: `Your cycles are getting ${turn}`, sub: `About ${about(way.earlierMedianDays)} at first, about ${Math.round(way.laterMedianDays)} now.`, note };
  if (flag) return { lead: 'Your cycles change in length', sub: `From ${span(range.low, range.high)}, over ${from}.`, note };
  if (range.count === 1) return { lead: `Your last cycle was ${many(range.low, 'day')}`, sub: `A few more, and FEMME can show what is usual for you.${bleed}` };
  if (flag === false) return { lead: `Your cycles are usually ${span(range.low, range.high)}`, sub: `From ${from}.${bleed}`, usual: true };
  return { lead: `Your last ${range.count} cycles were ${span(range.low, range.high)}`, sub: `Counted from the first day of one period to the next.${bleed}` };
}

const CHANCE = 'The differences look like chance.', SERIES = { CYCLE_LENGTH: ['Cycle length', 'full cycles'], PERIOD_LENGTH: ['Period length', 'periods'] };
/** What changed over time, one line for each: what was found, in days, and how. */
export function changesOf(trends) {
  if (trends?.analytics?.state !== 'AVAILABLE') return [];
  return (trends.trends ?? []).filter((t) => SERIES[t.series] && t.sampleSize > 0).map((t) => {
    const [name, what] = SERIES[t.series], way = moved(t);
    if (t.status !== 'GENERATED') return { key: t.series, icon: 'wait', a: `${name}: too early to say`, b: `FEMME needs ${NEEDED} ${what}. You have ${t.sampleSize}.`, how: `A change over time can only be told from chance when there are enough ${what} to compare. Each one you log helps.` };
    if (way) return { key: t.series, icon: way === 'longer' ? 'up' : 'down', a: `${name}: getting ${way}`, b: `About ${about(t.earlierMedianDays)} at first, about ${Math.round(t.laterMedianDays)} now`, how: `FEMME put your last ${t.sampleSize} ${what} in order and found a steady ${way === 'longer' ? 'rise' : 'fall'}. It is unlikely to be chance, but it can still change.` };
    const was = Math.round(t.earlierMedianDays), is = Math.round(t.laterMedianDays);
    return { key: t.series, icon: 'same', a: `${name}: no clear change`, b: was === is ? `About ${many(is, 'day')}, then and now` : 'It goes up and down, without a direction', how: `FEMME put your last ${t.sampleSize} ${what} in order and looked for a steady rise or fall. It found none. ${CHANCE}` };
  });
}

const REPEAT = { RECURRING_SHORT_CYCLES: ['Shorter cycles keep coming back', 'cycles clearly shorter than your own usual', 'short cycles'], RECURRING_LONG_CYCLES: ['Longer cycles keep coming back', 'cycles clearly longer than your own usual', 'long cycles'], RECURRING_SPOTTING_TIMING: ['Spotting', 'spotting around the same days of your cycle', 'spotting'] };
const join = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list.at(-1)}` : list[0]);
/** Whether anything keeps coming back. `ask` when she has not allowed FEMME to look, `waiting` while the server works. */
export function repeatsOf(patterns) {
  if (!patterns) return { rows: [], ask: false, waiting: false };
  const all = patterns.patterns ?? [], on = all.filter((p) => p.state === 'AVAILABLE'), rows = [];
  for (const p of on.filter((x) => x.present)) {
    const [name, looked] = REPEAT[p.kind], days = p.cycleDayFrom === p.cycleDayTo ? `day ${p.cycleDayFrom}` : `days ${p.cycleDayFrom} to ${p.cycleDayTo}`;
    rows.push({ key: p.kind, icon: 'loop', a: p.kind === 'RECURRING_SPOTTING_TIMING' ? `Spotting around ${days}` : name, b: `In ${p.occurrences} of your last ${p.cyclesConsidered} cycles`, how: `FEMME looked for ${looked}, and it came back again and again.${p.usualRangeLowDays !== null && p.usualRangeHighDays !== null ? ` Your own usual is about ${span(Math.round(p.usualRangeLowDays), Math.round(p.usualRangeHighDays))}.` : ''}` });
  }
  const none = on.filter((p) => !p.present), short = all.filter((p) => p.state === 'WITHHELD');
  if (none.length) rows.push({ key: 'none', icon: 'loop', a: rows.length ? 'Nothing else keeps coming back' : 'Nothing keeps coming back', b: `No repeated ${join(none.map((p) => REPEAT[p.kind][2]))}`, how: `FEMME looked for ${join(none.map((p) => REPEAT[p.kind][1]))}, and did not find it often enough to call it a pattern.${short.length ? ` It needs more cycles before it can look for ${join(short.map((p) => REPEAT[p.kind][2]))}.` : ''}` });
  else if (short.length && short.length === all.length) rows.push({ key: 'few', icon: 'wait', a: 'What repeats: too early to say', b: 'FEMME needs more cycles to look', how: `FEMME looks for ${join(short.map((p) => REPEAT[p.kind][1]))}. With only a few cycles it could easily be wrong, so it waits.` });
  return { rows, ask: !patterns.consentGranted && all.some((p) => p.state === 'CONSENT_REQUIRED'), waiting: patterns.consentGranted && all.some((p) => p.state === 'WAITING' || p.state === 'RECALCULATING') };
}

/** The calendar is asked for in pieces the server accepts, oldest day first. */
export function piecesOf(from, to) { const out = []; for (let a = from; a <= to; a = shift(a, 366)) { const b = shift(a, 365); out.push([a, b < to ? b : to]); } return out; }
/** Every symptom she logged on these strands, with the cycle days it was on. Spotting and low moods count as well. */
export function overlaysOf(rows, days) {
  const all = new Map(), put = (key, name, id, n) => { const had = all.get(key) ?? { key, name, on: new Map() }; const list = had.on.get(id) ?? []; if (!list.includes(n)) list.push(n); had.on.set(id, list); all.set(key, had); };
  for (const entry of days) {
    const row = rows.find((r) => entry.date >= r.start && entry.date <= r.until);
    if (!row) continue;
    const info = readDay(entry), n = gap(row.start, entry.date) + 1;
    for (const s of info.symptoms.values()) put(s.key, s.name, row.id, n);
    if (info.flow === 0) put('SPOTTING', 'Spotting', row.id, n);
    if (info.mood === 0) put('LOW_MOOD_FACE', 'Feeling low', row.id, n);
  }
  const total = (o) => [...o.on.values()].reduce((sum, list) => sum + list.length, 0);
  for (const o of all.values()) for (const list of o.on.values()) list.sort((a, b) => a - b);
  return [...all.values()].sort((a, b) => b.on.size - a.on.size || total(b) - total(a) || a.name.localeCompare(b.name));
}
export const daysWords = (list) => (list.length === 1 ? `day ${list[0]}` : `days ${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/** How many days the picture is wide, and which days are named under it. A very long gap is cut, never squeezed. */
export function scaleOf(rows, range) {
  const longest = Math.max(30, range?.high ?? 0, ...rows.map((r) => r.days ?? r.period ?? 0)), max = Math.min(TALLEST, Math.ceil(longest * 1.06) + 1), step = max > 80 ? 30 : max > 50 ? 20 : 10;
  return { max, marks: Array.from({ length: Math.floor((max - 1) / step) }, (_, i) => (i + 1) * step) };
}
/** How one cycle sits beside the others. */
export function besideOf(row, range, usual) {
  if (row.now) return 'This is the cycle you are in now.';
  if (row.last) return 'This was the last period before.';
  if (row.missed) return 'This is about twice as long as the others. A period may be missing here, so FEMME leaves this gap out.';
  if (!range || range.count < 2) return '';
  const words = `${usual ? 'your usual' : 'your last few,'} ${span(range.low, range.high)}`;
  return row.days > range.high ? `Longer than ${words}.` : row.days < range.low ? `Shorter than ${words}.` : usual ? `Inside ${words}.` : `Like ${words}.`;
}
/** What all of this rests on. */
export function basisOf(summary, cycles) {
  const q = summary?.dataQuality, own = cycles.filter((c) => c.verification === 'UNVERIFIED').length, out = q?.excluded_record_count ?? 0, gaps = q?.set_aside_interval_count ?? 0;
  return [
    [`${many(cycles.length, 'period')} in your records`, own === cycles.length ? 'You entered them yourself. No clinic has confirmed them.' : `${cycles.length - own} confirmed, ${own} as you entered them.`],
    ...(out ? [[`${many(out, 'entry', 'entries')} left out`, 'Logged twice, or with dates that don’t fit.']] : []),
    ...(gaps ? [[`${many(gaps, 'gap')} left out`, 'It looked like a period that was never logged.']] : []),
    ['No clear change does not mean no change', 'With few cycles, a small change can hide.'],
  ];
}
