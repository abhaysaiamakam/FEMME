/** Fertility signs over one cycle. Pure: it shows what she logged and the server's own estimate, and never marks a temperature rise, a fertile day or a chance itself. */
import { gap, many, range, say } from './calendar.js';
import { shift } from './day.js';

export const MUCUS = [['DRY', 'Dry', 'Nothing there, or it feels dry'], ['STICKY', 'Sticky', 'Thick, breaks when you pull it'], ['CREAMY', 'Creamy', 'Smooth and white, like lotion'], ['WATERY', 'Watery', 'Clear and wet, runs like water'], ['EGG_WHITE', 'Egg white', 'Clear, slippery, stretches between fingers']];
export const TESTS = [['POSITIVE', 'Positive', 'The test line is as dark as the control line, or darker'], ['NEGATIVE', 'Negative', 'The test line is lighter, or missing'], ['INCONCLUSIVE', 'Not clear', 'You could not decide'], ['INVALID', 'Didn’t work', 'No control line showed']];
export const WAYS = [['ORAL', 'Mouth'], ['VAGINAL', 'Vagina'], ['RECTAL', 'Rectum'], ['WEARABLE', 'Wearable'], ['OTHER', 'Another way']];
export const CERVIX = [['position', 'Cervix, height', [['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High']]], ['firmness', 'Cervix, feel', [['FIRM', 'Firm'], ['SOFT', 'Soft']]], ['openness', 'Cervix, opening', [['CLOSED', 'Closed'], ['OPEN', 'Open']]]];
export const NOTICED = [['OVULATION_PAIN', 'Ovulation pain'], ['LIBIDO_CHANGE', 'Change in sex drive']];
const TYPES = { BASAL_BODY_TEMPERATURE: 'temp', OVULATION_TEST: 'test', CERVICAL_MUCUS: 'mucus', CERVICAL_OBSERVATION: 'cervix', FERTILITY_INDICATOR: 'noticed' };
const LONGEST = 45, USUAL = 28;
const label = (list, code) => list.find(([c]) => c === code)?.[1] ?? '';
const short = (day) => `${Number(day.slice(8))} ${say.short(day).slice(0, 3)}`;

/** Her usual length: the middle of her last six cycles that the server counted, or 28 days to draw on. */
export function usualOf(cycles) {
  const all = cycles.map((c) => c.computed?.intervalToNextDays).filter((n) => n >= 15 && n <= 60).slice(0, 6).sort((a, b) => a - b);
  return all.length ? all[Math.floor(all.length / 2)] : USUAL;
}

/**
 * The stretches of days she can look at, newest first: one for each cycle, or the last four weeks when no cycle is running
 * (pregnant, after a birth, periods stopped, or no period logged). A very long cycle shows its latest days.
 */
export function viewsOf(cycles, today, { paused, pregnant }) {
  const kept = cycles.filter((c) => c.verification !== 'REJECTED' && !c.duplicateOfId && c.periodStart <= today && (!c.computed || c.computed.state === 'INCLUDED')).sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  const usual = usualOf(kept), views = kept.map((c, i) => {
    const next = kept[i - 1]?.periodStart, now = !next && !paused, end = next ? shift(next, -1) : now ? shift(c.periodStart, Math.max(usual, gap(c.periodStart, today) + 1) - 1) : [shift(c.periodStart, usual - 1), today].sort()[0];
    const long = gap(c.periodStart, end) + 1 > LONGEST, from = long ? shift(end, 1 - LONGEST) : c.periodStart;
    return { start: c.periodStart, bleed: c.periodEnd && c.periodEnd >= c.periodStart ? c.periodEnd : c.periodStart, from, to: end, last: now ? today : end, now, title: now ? 'This cycle' : `${short(c.periodStart)} to ${short(end)}`, sub: now ? `since ${short(c.periodStart)}` : `${many(gap(c.periodStart, end) + 1, 'day')}${c.periodStart.slice(0, 4) === today.slice(0, 4) ? '' : `, ${c.periodStart.slice(0, 4)}`}` };
  });
  const recent = { start: null, from: shift(today, 1 - USUAL), to: today, last: today, now: true, title: 'The last 4 weeks', sub: `since ${short(shift(today, 1 - USUAL))}` };
  return pregnant ? (views.length ? views : [recent]) : paused || !views.length ? [recent, ...views] : views;
}

/** What she logged, by day. Each kind is in the order it happened, so the last one is the newest. */
export function daysOf(records) {
  const out = new Map(), when = (r) => r.observedAt ?? r.createdAt ?? '';
  for (const r of [...records].sort((a, b) => when(a).localeCompare(when(b)))) {
    const kind = TYPES[r.type];
    if (!kind || r.verification === 'REJECTED' || (kind === 'noticed' && (r.valueCode !== 'PRESENT' || !r.indicatorCode))) continue;
    if (!out.has(r.observedOn)) out.set(r.observedOn, { temp: [], test: [], mucus: [], cervix: [], noticed: [] });
    out.get(r.observedOn)[kind].push(r);
  }
  return out;
}

export const degrees = (value, from, to) => (from === to ? Number(value) : to === 'FAHRENHEIT' ? Number(value) * 9 / 5 + 32 : (Number(value) - 32) * 5 / 9);
export const unitName = (unit) => (unit === 'FAHRENHEIT' ? '°F' : '°C');
/** A reading she can save, or what is wrong with it. A wrong unit is the usual slip, so it is named. */
export function readTemp(text, unit) {
  const n = Number(String(text).trim().replace(',', '.')), ok = (v) => v >= 34 && v <= 42;
  if (!String(text).trim() || !Number.isFinite(n)) return { error: 'Type the number on your thermometer.' };
  if (ok(degrees(n, unit, 'CELSIUS'))) return { value: Math.round(n * 100) / 100 };
  const other = unit === 'CELSIUS' ? 'FAHRENHEIT' : 'CELSIUS';
  return { error: ok(degrees(n, other, 'CELSIUS')) ? `That looks like ${unitName(other)}. Change the unit, or check the number.` : 'That is outside what a thermometer usually shows. Check the number.' };
}

/** The unit and way of measuring she used last. */
export function habitOf(days) {
  const last = [...days].sort(([a], [b]) => b.localeCompare(a)).map(([, d]) => d.temp.at(-1)).find(Boolean);
  return { unit: last?.temperatureUnit ?? 'CELSIUS', way: last?.measurementMethod ?? 'ORAL', value: last ? Number(last.numericValue) : null };
}

/** Everything the picture draws, in percent of the days shown. A line joins readings only from one day to the next. */
export function plotOf(view, days, unit, fertile = []) {
  const size = gap(view.from, view.to) + 1, x = (day) => (gap(view.from, day) + 0.5) / size * 100, inside = [...days].filter(([d]) => d >= view.from && d <= view.last).sort(([a], [b]) => a.localeCompare(b));
  const temps = inside.filter(([, d]) => d.temp.length).map(([day, d]) => ({ day, c: degrees(d.temp.at(-1).numericValue, d.temp.at(-1).temperatureUnit, 'CELSIUS') })), all = temps.map((t) => t.c), low = Math.min(...all), high = Math.max(...all), mid = (low + high) / 2, half = Math.max(0.3, (high - low) / 2 + 0.06);
  const points = temps.map((t) => ({ day: t.day, x: x(t.day), y: 62 - (t.c - mid) / half * 30, name: degrees(t.c, 'CELSIUS', unit).toFixed(unit === 'CELSIUS' ? 2 : 1) })), show = (c) => degrees(c, 'CELSIUS', unit).toFixed(unit === 'CELSIUS' ? 2 : 1);
  const window = fertile.filter((d) => d >= view.from && d <= view.to).sort(), a = window[0], b = window.at(-1);
  return {
    size, x, points, line: points.map((p, i) => `${i && gap(points[i - 1].day, p.day) === 1 ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(''), ticks: all.length ? [{ y: 32, name: show(mid + half) }, { y: 92, name: show(mid - half) }] : [],
    tests: inside.filter(([, d]) => d.test.length).map(([day, d]) => ({ day, x: x(day), kind: d.test.some((t) => t.valueCode === 'POSITIVE') ? 'y' : d.test.at(-1).valueCode === 'NEGATIVE' ? 'n' : 'q' })),
    mucus: inside.filter(([, d]) => d.mucus.length).map(([day, d]) => ({ day, x: x(day), level: MUCUS.findIndex(([c]) => c === d.mucus.at(-1).valueCode) + 1, code: d.mucus.at(-1).valueCode, name: label(MUCUS, d.mucus.at(-1).valueCode) })),
    empty: (kind) => range(view.from, view.last).filter((d) => !days.get(d)?.[kind].length).map(x), period: view.start && view.bleed >= view.from ? { left: 0, width: (gap(view.from, view.bleed) + 1) / size * 100 } : null,
    band: a ? { left: x(a) - 50 / size, width: (gap(a, b) + 1) / size * 100, from: a, to: b } : null,
  };
}

/** One day in words, for the rows under the picture. */
export function wordsOf(day, unit) {
  const t = day?.temp.at(-1), names = [...CERVIX.map(([key, , list]) => [key, list]).flatMap(([key, list]) => { const got = day?.cervix.at(-1)?.details?.[key]; return got ? [label(list, got).toLowerCase()] : []; })], cervix = names.length ? `Cervix ${names.join(', ')}` : '';
  return {
    temp: t ? `${degrees(t.numericValue, t.temperatureUnit, unit).toFixed(2)} ${unitName(unit)}, ${label(WAYS, t.measurementMethod).toLowerCase()}` : '',
    test: day?.test.map((r, i) => (i ? label(TESTS, r.valueCode).toLowerCase() : label(TESTS, r.valueCode))).join(', then ') ?? '',
    mucus: label(MUCUS, day?.mucus.at(-1)?.valueCode), more: [cervix, ...NOTICED.filter(([c]) => day?.noticed.some((r) => r.indicatorCode === c)).map(([, n]) => n)].filter(Boolean).join(', '),
  };
}

/** The one sentence at the top, about the newest days. A positive test is said as what it is: a hormone rise, not ovulation. */
export function headOf({ view, days, today, pregnant, any, stopped }) {
  if (pregnant) return any ? { lead: 'Your signs before this pregnancy', sub: 'They are kept here as you logged them. There is nothing to track now.' } : { lead: 'No fertility signs logged', sub: 'There is nothing to track while you are pregnant.' };
  const inside = [...days].filter(([d, v]) => d >= view.from && d <= today && Object.values(v).some((l) => l.length)).sort(([a], [b]) => b.localeCompare(a)), tested = inside.filter(([, d]) => d.test.length), yes = tested.find(([, d]) => d.test.some((t) => t.valueCode === 'POSITIVE'))?.[0];
  if (yes) { const ago = gap(yes, today); return { lead: `Your ovulation test was positive ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `on ${say.date(yes)}`}`, sub: 'That shows a hormone rise. It often comes a day or two before ovulation, but it can’t confirm it.' }; }
  if (!inside.length && stopped) return { lead: 'No fertility signs logged', sub: 'Most women don’t need these after periods stop. You can still add them if they help you.' };
  if (!inside.length) return { lead: 'Start with one sign today', sub: 'Pick whichever is easiest. You never need all of them.' };
  return { lead: `You logged signs on ${many(inside.length, 'day')}${view.start ? ' of this cycle' : ''}`, sub: tested.length ? 'No positive ovulation test so far.' : 'Each day you add makes the picture clearer.' };
}

/** Her own chart in words: only what she logged on the days shown, and the server's estimate. */
export function factsOf(view, days, unit, band) {
  const inside = [...days].filter(([d]) => d >= view.from && d <= view.last).sort(([a], [b]) => a.localeCompare(b)), temps = inside.flatMap(([, d]) => (d.temp.length ? [degrees(d.temp.at(-1).numericValue, d.temp.at(-1).temperatureUnit, unit)] : [])), tested = inside.filter(([, d]) => d.test.length), yes = tested.filter(([, d]) => d.test.some((t) => t.valueCode === 'POSITIVE')).map(([d]) => say.date(d)), wet = inside.filter(([, d]) => ['WATERY', 'EGG_WHITE'].includes(d.mucus.at(-1)?.valueCode)).length;
  const low = Math.min(...temps).toFixed(2), high = Math.max(...temps).toFixed(2), list = yes.length > 1 ? `${yes.slice(0, -1).join(', ')} and ${yes.at(-1)}` : yes[0];
  return [
    !temps.length ? 'No temperature logged yet.' : low === high ? `Your temperature was ${low} ${unitName(unit)}.` : `Your temperature was between ${low} and ${high} ${unitName(unit)}.`,
    yes.length ? `Your ovulation test was positive on ${list}.` : tested.length ? 'No positive ovulation test.' : 'No ovulation test logged yet.',
    wet ? `Your mucus was watery or like egg white on ${many(wet, 'day')}.` : inside.some(([, d]) => d.mucus.length) ? 'No watery or egg white mucus logged.' : 'No cervical mucus logged yet.',
    ...(band ? [`FEMME estimates your fertile days as ${say.date(band.from)} to ${say.date(band.to)}.`] : []),
  ];
}

/** What to change on the server so that her other signs match what she ticked. */
export function planMore(day, want) {
  const had = day?.cervix.at(-1) ?? null, details = Object.fromEntries(Object.entries(want.cervix).filter(([, v]) => v)), some = Object.keys(details).length > 0, same = had && JSON.stringify(Object.entries(had.details ?? {}).sort()) === JSON.stringify(Object.entries(details).sort()), out = [];
  if (some && !had) out.push({ do: 'POST', body: { type: 'CERVICAL_OBSERVATION', details } }); else if (some && !same) out.push({ do: 'PATCH', id: had.id, body: { details } }); else if (!some && had) out.push({ do: 'DELETE', id: had.id });
  for (const [code] of NOTICED) {
    const have = day?.noticed.filter((r) => r.indicatorCode === code) ?? [];
    if (want.noticed.includes(code) && !have.length) out.push({ do: 'POST', body: { type: 'FERTILITY_INDICATOR', indicatorCode: code, valueCode: 'PRESENT' } });
    if (!want.noticed.includes(code)) out.push(...have.map((r) => ({ do: 'DELETE', id: r.id })));
  }
  return out;
}
export const fertileDays = (calendar) => (calendar?.days ?? []).filter((d) => d.estimated.some((e) => e.type === 'FERTILE_WINDOW')).map((d) => d.date);
export const dayNumber = (view, day) => (view.start ? gap(view.start, day) + 1 : null);
export const viewDays = (view) => range(view.from, view.last);
