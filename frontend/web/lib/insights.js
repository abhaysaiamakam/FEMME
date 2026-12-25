/**
 * Insights: what the server found across her records, in plain words, and the days behind it. Pure: no calls and no clock.
 * Only the server's own test may say that something keeps coming back. Everything else is a count, put side by side.
 */
import { gap, many, say } from './calendar.js';
import { iso, shift } from './day.js';
import { dayOf } from './log.js';

const KIND = 'cross-condition-relationship', HEAD = 'cycle-headache';
export const NEAR = 7; // days drawn on each side of a period's first day
const AFTER_PREGNANCY = ['PREGNANT', 'POSTPARTUM'];
/** A record the server would read too: not rejected, not set aside as a copy, not waiting for her to confirm it. */
const kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED' && !(r.source === 'AI_EXTRACTED' && r.verification === 'UNVERIFIED');
export const dated = (day, today) => say.date(day) + (day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`);
const monthYear = (month) => `${say.month(`${month}-01`)} ${month.slice(0, 4)}`;
/** A middle of two counts is said as both: "1 or 2 days". */
const usual = (n) => (Number.isInteger(n) ? many(n, 'day') : `${Math.floor(n)} or ${Math.ceil(n)} ${n < 1 ? 'day' : 'days'}`);
const full = (day) => `${say.date(day)} ${day.slice(0, 4)}`;
/** "1 high-stress day", "3 nights under 6 hours". */
const counted = (n, words) => `${n} ${n === 1 ? words.replace(/days/, 'day').replace(/nights/, 'night') : words}`;

// ---- what the server found
/** Her relationship findings by name; an old one stands only until the new count is there. */
export function relationsOf(findings) {
  const out = new Map();
  for (const f of findings ?? []) if (f.analysisKey === KIND && f.result && (!out.has(f.subjectKey) || f.current)) out.set(f.subjectKey, f);
  return out;
}
const part = (finding, type) => finding?.result.analyses.find((a) => a.analysis.type === type) ?? null;
/** The one thing the server tests: whether her headaches come around her period. Both of its checks must say so. */
export function headOf(relations) {
  const finding = relations.get(HEAD);
  if (!finding) return null;
  const again = part(finding, 'recurrence'), luck = part(finding, 'exposure'), count = again?.status === 'DONE' ? again.result : null;
  return {
    finding, count, window: again.analysis.window, needed: again.needed ?? luck?.needed ?? null, least: 2 * again.analysis.halves.minCycles, late: finding.status !== 'CURRENT',
    repeats: !!count?.stated && luck?.result?.verdict === 'MORE_THAN_EXPECTED',
    luck: luck?.status === 'DONE' && luck.sample ? { all: luck.sample.eventDays, near: luck.sample.eventDaysInside, chance: Math.round(luck.result.expected * luck.sample.eventDays) } : null,
  };
}
/** What this screen can say today. `cycles` is how many whole cycles she has recorded. */
export function stateOf({ relations, allowed, stage, cycles }) {
  if (!allowed) return 'off';
  const head = headOf(relations), paused = AFTER_PREGNANCY.includes(stage);
  if (head?.repeats) return 'full';
  if (head?.count) return 'none';
  if (paused) return 'wait';
  if (head?.needed?.kind === 'LOG_AWAY_FROM_WINDOW') return 'days';
  if (stage !== 'MENOPAUSE' && (head ? head.needed?.kind === 'MORE_CYCLES' : cycles < 6)) return 'early';
  return 'little';
}

// ---- the days behind it
/** Days she logged one symptom of the list. */
export const symptomDays = (entries, term) => new Set((entries ?? []).filter((e) => e.termCode === term && kept(e)).map(dayOf).filter(Boolean));
const startsOf = (cycles, today) => [...new Map(cycles.filter((c) => c.verification !== 'REJECTED' && c.periodStart <= today && (!c.computed || c.computed.state === 'INCLUDED')).map((c) => [c.periodStart, c])).values()].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
/**
 * Each period the server's count is about, oldest first: its days have all passed, an earlier period is recorded, and no
 * pregnancy touches it. `days` is every headache near it, counted from its first day.
 */
export function periodsOf({ cycles, days, window, from, to, pregnantSince = null }) {
  const { daysBefore: b, daysAfter: a } = window;
  return startsOf(cycles, to).flatMap((c, i) => {
    const start = c.periodStart, first = shift(start, -b), last = shift(start, a);
    if (i === 0 || first < from || last > to || (pregnantSince && last >= pregnantSince)) return [];
    const near = [...days].map((d) => gap(start, d)).filter((n) => Math.abs(n) <= NEAR).sort((x, y) => x - y).map((n) => ({ n, day: shift(start, n), close: n >= -b && n <= a }));
    return [{ start, bled: c.periodEnd ? gap(start, c.periodEnd) + 1 : null, days: near, hit: near.some((d) => d.close) }];
  });
}
/** The pictures are only drawn when they add up to the server's own count. */
export const agrees = (periods, count) => !!count && periods.length === count.cycles && periods.filter((p) => p.hit).length === count.withEvent;
/** On each day from a week before to a week after, in how many periods. */
export const hillOf = (periods, { daysBefore: b, daysAfter: a }) => Array.from({ length: 2 * NEAR + 1 }, (_, i) => ({ n: i - NEAR, count: periods.filter((p) => p.days.some((d) => d.n === i - NEAR)).length, close: i - NEAR >= -b && i - NEAR <= a }));
export const fromStart = (n) => (n === 0 ? 'The first day' : `${many(Math.abs(n), 'day')} ${n < 0 ? 'before' : 'after'}`);

// ---- side by side, month by month
/** What each thing the server compares is called, and which of her lists holds it. */
const THING = {
  'symptoms.headache': ['Headache days', 'headache days'], 'symptoms.pelvic_pain': ['Pain days', 'pain days'], 'symptoms.heavy_bleeding': ['Heavy-bleeding days', 'heavy-bleeding days'], 'symptoms.hot_flushes': ['Hot-flush days', 'hot-flush days'],
  sleep__lt360: ['Nights under 6 hours', 'nights under 6 hours', 'sleep', 'sleep'], 'sleep.poor': ['Nights you slept badly', 'nights you slept badly', 'sleep', 'sleep'], hydration__lt1000: ['Days with under 1 litre written down', 'days with under 1 litre', 'drink', 'water'],
  'wellbeing-check-ins.stress-high': ['High-stress days', 'high-stress days', 'checks', 'stress'], 'wellbeing-check-ins.mood__lte2': ['Days you felt low', 'days you felt low', 'checks', 'mood'],
  activity: ['Active days', 'active days', 'move', 'activity'], 'medication-doses': ['Days with a dose written down', 'days with a dose', 'doses', 'doses'],
};
export const listsFor = (pair) => [...new Set([pair.first, pair.second].map((k) => THING[k][2]).filter(Boolean))];
const PASSES = {
  sleep__lt360: (r) => r.durationMinutes !== null && r.durationMinutes < 360, 'sleep.poor': (r) => r.quality === 'POOR', 'wellbeing-check-ins.stress-high': (r) => r.kind === 'STRESS' && r.stressLevel === 'HIGH',
  'wellbeing-check-ins.mood__lte2': (r) => r.kind === 'MOOD' && r.rating !== null && r.rating <= 2, activity: () => true, 'medication-doses': () => true,
};
const ML = { mL: 1, L: 1000 };
/** The day a dose belongs to: when it was taken, or when it was due. */
const doseDay = (r) => dayOf({ startedAt: r.takenAt ?? r.scheduledFor });
export function daysOf(key, lists) {
  if (key.startsWith('symptoms.')) return symptomDays(lists.symptoms, key.slice(9).toUpperCase());
  const rows = (lists[THING[key][2]] ?? []).filter(kept);
  if (key !== 'hydration__lt1000') return new Set(rows.filter(PASSES[key]).map(key === 'medication-doses' ? doseDay : dayOf).filter(Boolean));
  // a day is its drinks added up; one drink in a unit that says no amount leaves the day out
  const total = new Map();
  for (const r of rows) { const d = dayOf(r); if (d) total.set(d, (total.get(d) ?? 0) + Number(r.amount) * (ML[r.unitCode] ?? NaN)); }
  return new Set([...total].filter(([, n]) => n < 1000).map(([d]) => d));
}
/** The months in which she wrote down anything of this kind. Without one, a month's 0 means nobody knows. */
function writtenIn(key, lists) {
  const only = { 'wellbeing-check-ins.stress-high': 'STRESS', 'wellbeing-check-ins.mood__lte2': 'MOOD' }[key];
  return new Set((lists[THING[key][2]] ?? []).filter((r) => kept(r) && (!only || r.kind === only)).map(key === 'medication-doses' ? doseDay : dayOf).filter(Boolean).map((d) => d.slice(0, 7)));
}
/** Whole months between two days, as "2026-03". */
export function monthsIn(from, to) {
  const out = [];
  let first = `${from.slice(0, 7)}-01`;
  while (first <= to) {
    const d = new Date(`${first}T00:00:00Z`), next = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    if (first >= from && shift(next, -1) <= to) out.push(first.slice(0, 7));
    first = next;
  }
  return out;
}
/** Two of her records in the same months. The month with the most is named only when it stands alone. */
export function monthsOf(pair, lists) {
  const months = monthsIn(pair.window.from, pair.window.to), count = (key) => { const days = [...daysOf(key, lists)]; return months.map((m) => days.filter((d) => d.startsWith(m)).length); };
  const a = count(pair.first), b = count(pair.second), most = Math.max(...a, 0), known = THING[pair.second][2] ? writtenIn(pair.second, lists) : null, blank = known ? months.filter((m) => !known.has(m)).length : 0, alone = most > 0 && a.filter((n) => n === most).length === 1 ? a.indexOf(most) : -1, [first, one] = THING[pair.first], [second, two] = THING[pair.second];
  const scale = (list, n) => Math.round((76 * n) / Math.max(1, ...list)), row = months.map((m, i) => ({ month: m, a: a[i], b: b[i], ah: scale(a, a[i]), bh: scale(b, b[i]) }));
  return { first, second, months: row, from: months.length ? monthYear(months[0]) : '', to: months.length ? monthYear(months.at(-1)) : '', aloud: row.map((r) => `${monthYear(r.month)}: ${r.a} and ${r.b}`).join('. '), blank: blank ? `Nothing about ${THING[pair.second][3]} was written down in ${blank === months.length ? 'any' : blank} of these months, so a 0 there means nobody knows.` : '', most: alone < 0 || (known && !known.has(months[alone])) ? '' : `${monthYear(months[alone])} had the most ${one}: ${most}, next to ${counted(b[alone], two)}.` };
}

// ---- what goes with what
const COUNTS = 'These are counts of what you logged. FEMME does not call them a pattern.';
const NOT_WORKS = 'It never tells you if a medicine works. Do not stop or change one without your doctor.';
const inCycles = (r) => `In ${r.periods_with_any} of ${r.periods} cycles`;
/** How often something was logged in her cycles. */
function cycleThread(finding, { name = 'Your cycle', how, any }) {
  const r = part(finding, 'frequency')?.result;
  return r?.periods ? { key: finding.subjectKey, name, sub: inCycles(r), kind: 'fact', how, rows: [[any, `${r.periods_with_any} of ${r.periods}`], ...(r.median ? [['In a usual cycle', usual(r.median)]] : []), ['Most in one cycle', many(r.maximum, 'day')]], end: COUNTS } : null;
}
function pairThread(finding, name) {
  const got = part(finding, 'together');
  if (!got || !THING[got.analysis.first] || !THING[got.analysis.second]) return null;
  if (got.status !== 'DONE') return { key: finding.subjectKey, name, sub: 'Too early to compare', kind: 'need', how: 'FEMME puts these side by side month by month, and there are not enough whole months yet.', rows: [['Whole months so far', String(got.periods)], ['Months needed', String(got.analysis.minPairs)]], end: 'It cannot say anything about them yet.' };
  // what she chose stands on top
  const [first, second] = got.analysis.first === 'activity' ? [got.analysis.second, got.analysis.first] : [got.analysis.first, got.analysis.second];
  return { key: finding.subjectKey, name, sub: 'Compared', kind: 'pair', first, second, window: finding.result.window, same: `${got.analysis.first} ${got.result.tau} ${got.result.pairs}` };
}
function periodThread(head) {
  if (!head) return null;
  const n = head.count, base = { key: HEAD, name: 'Your period' };
  if (head.repeats) return { ...base, sub: `In ${n.withEvent} of ${n.cycles} periods`, kind: 'repeats' };
  if (n) return { ...base, sub: `In ${n.withEvent} of ${n.cycles} periods`, kind: 'fact', how: `Headaches from ${many(head.window.daysBefore, 'day')} before to ${many(head.window.daysAfter, 'day')} after the first day of a period.`, rows: [['Periods with one', `${n.withEvent} of ${n.cycles}`], ...(head.luck ? [['Headaches close to day 1', `${head.luck.near} of ${head.luck.all}`]] : [])], end: 'FEMME checked and found no clear difference from other days. That does not rule one out.' };
  const more = head.needed?.kind === 'MORE_CYCLES';
  return { ...base, sub: 'Too early to compare', kind: 'need', how: more ? `FEMME needs ${head.least} cycles to check if headaches keep coming back.` : 'FEMME needs more ordinary days written down, to compare with the days you had a headache.', rows: more ? [['Cycles so far', String(head.least - head.needed.cycles)], ['Cycles needed', String(head.least)]] : head.needed ? [['Ordinary days needed', `${head.needed.daysPerCycle} in each cycle`]] : [], end: 'Fewer could just be luck.' };
}
function medicineThread(finding, today) {
  const got = part(finding, 'before-after'), all = got?.result?.changes ?? [], last = all.at(-1);
  if (!last) return null;
  const days = got.analysis.days, span = days === 90 ? '3 months' : many(days, 'day'), base = { key: finding.subjectKey, name: 'Starting a medicine', how: `FEMME can compare the ${span} before and after you start a medicine.` }, began = ['Medicine started', dated(last.on, today)];
  if (last.before) return { ...base, sub: 'Before and after', kind: 'fact', rows: [began, [`Headache days in the ${span} before`, String(last.before.eventDays)], [`In the ${span} after`, String(last.since.eventDays)]], end: `These are counts. They do not show that the medicine made the difference. ${NOT_WORKS}` };
  const had = Math.max(0, gap(finding.result.window.from, last.on)), since = gap(last.on, today) + 1;
  const why = last.reason === 'NOT_LOGGING_AROUND_CHANGE' ? [['Days written down around it', 'Too few'], 'Too little was logged around that time, so FEMME cannot say.'] : had < days ? [['Days logged before that', String(had)], 'Too little was logged before you started, so FEMME cannot say.'] : [['Days since then', String(since)], 'It is too soon after you started, so FEMME cannot say.'];
  return { ...base, sub: 'Too early to compare', kind: 'need', rows: [began, why[0], ['Days needed', String(days)]], end: `${why[1]} ${NOT_WORKS}` };
}
function lengthsOf(finding) { const a = part(finding, 'cycle-lengths'); return a?.status === 'DONE' && a.result.cycles ? { ...a.result, over: a.analysis.longerThan, under: a.analysis.shorterThan } : null; }
function thyroidThread(finding, labs, today) {
  const tests = (labs ?? []).filter((l) => l.testCode === 'TSH' && l.value !== null && kept(l)).map((l) => ({ l, day: dayOf({ occurredAt: l.collectedAt, occurredOn: l.collectedOn }) })).filter((t) => t.day).sort((a, b) => a.day.localeCompare(b.day)), tired = part(finding, 'over-time')?.result;
  return tests.length ? { key: finding.subjectKey, name: 'Thyroid tests', sub: many(tests.length, 'result'), kind: 'fact', how: 'Your thyroid test, TSH, next to how often you felt tired.', rows: [...tests.slice(-4).map(({ l, day }) => [dated(day, today), `${l.value}${l.unit ? ` ${l.unit}` : ''}`]), ...(tired?.median ? [['Tired, in a usual month', usual(tired.median)]] : [])], end: 'FEMME does not say one explains the other. Your doctor can.' } : null;
}
/** Every topic she can choose, with a thread to each thing the server put beside it. A second name for the same count is left out. */
export function topicsOf({ relations, entries, labs, today }) {
  const at = (key) => relations.get(key), pair = (key, name) => at(key) && pairThread(at(key), name), logged = (term) => { const n = symptomDays(entries, term).size; return n ? many(n, 'day') : ''; };
  const cyc = (key, words) => at(key) && cycleThread(at(key), words), pcos = at('pcos-cycle-lengths') && lengthsOf(at('pcos-cycle-lengths')), lengths = pcos || (at('stress-and-cycle-lengths') && lengthsOf(at('stress-and-cycle-lengths')));
  const all = [
    { key: 'headache', name: 'Headaches', sub: logged('HEADACHE'), threads: [periodThread(headOf(relations)), pair('headache-short-sleep', 'Short nights'), pair('headache-poor-sleep-quality', 'Poor sleep'), pair('headache-low-fluid-intake', 'Little water'), pair('headache-high-stress', 'High stress'), pair('headache-medicine-days', 'Medicine days'), at('headache-around-medicine-start') && medicineThread(at('headache-around-medicine-start'), today)] },
    { key: 'pelvic', name: 'Pelvic pain', sub: logged('PELVIC_PAIN'), threads: [cyc('cycle-pelvic-pain', { how: 'How often pelvic pain was logged in a cycle.', any: 'Cycles with pain' }), pair('heavy-bleeding-and-pelvic-pain', 'Heavy bleeding'), pair('pelvic-pain-and-high-stress', 'High stress'), pair('pelvic-pain-and-activity', 'Activity')] },
    { key: 'low', name: 'Low mood', sub: logged('LOW_MOOD'), threads: [cyc('low-mood-late-luteal', { how: 'How often low mood was logged in a cycle.', any: 'Cycles with low mood' }), pair('low-mood-after-poor-sleep', 'Poor sleep'), pair('activity-and-low-mood', 'Activity')] },
    { key: 'irritable', name: 'Irritability', sub: logged('IRRITABILITY'), threads: [cyc('cycle-irritability', { how: 'How often irritability was logged in a cycle.', any: 'Cycles with any' })] },
    { key: 'tired', name: 'Tiredness', sub: logged('FATIGUE'), threads: [cyc('low-energy-by-cycle-phase', { name: 'Low energy', how: 'Days you said your energy was low, counted in each cycle.', any: 'Cycles with any' }), at('fatigue-and-tsh-history') && thyroidThread(at('fatigue-and-tsh-history'), labs, today)] },
    { key: 'flush', name: 'Hot flushes', sub: logged('HOT_FLUSHES'), threads: [pair('hot-flushes-and-poor-sleep', 'Poor sleep')] },
    { key: 'sleep', name: 'Poor sleep', sub: '', threads: [pair('activity-and-sleep', 'Activity')] },
    { key: 'length', name: 'Cycle length', sub: lengths ? (lengths.shortest === lengths.longest ? many(lengths.shortest, 'day') : `${lengths.shortest} to ${lengths.longest} days`) : '', threads: [
      pcos && { key: 'pcos-cycle-lengths', name: 'PCOS', sub: many(pcos.cycles, 'cycle'), kind: 'fact', how: 'How long your cycles took. You told FEMME you have PCOS.', rows: [['Shortest', many(pcos.shortest, 'day')], ['Longest', many(pcos.longest, 'day')], [`Longer than ${pcos.over} days`, `${pcos.longer} of ${pcos.cycles}`], ...(pcos.shorter ? [[`Shorter than ${pcos.under} days`, `${pcos.shorter} of ${pcos.cycles}`]] : [])], end: COUNTS },
      cyc('stress-and-cycle-lengths', { name: 'High stress', how: 'High-stress days, counted in each cycle.', any: 'Cycles with any' })] },
  ];
  const seen = new Set(), fresh = (t) => { if (!t) return false; if (!t.same) return true; if (seen.has(t.same)) return false; seen.add(t.same); return true; };
  return all.map((t) => ({ ...t, threads: t.threads.filter(fresh) })).filter((t) => t.threads.length);
}
/** What was logged in her cycles, for the screen that has nothing to call a pattern. */
export const loggedOf = (relations) => [[HEAD, 'Headaches'], ['cycle-pelvic-pain', 'Pelvic pain'], ['low-mood-late-luteal', 'Low mood'], ['cycle-irritability', 'Irritability']].map(([key, name]) => [name, part(relations.get(key), 'frequency')?.result]).filter(([, r]) => r?.periods).map(([name, r]) => [name, `${r.periods_with_any} of ${r.periods} cycles`]);
/** The path of one thread, from the topic to its row. */
export const curve = (i, n, row = 68) => { const y = row / 2 + row * i, m = (row * n) / 2; return `M0 ${m}C22 ${m} 16 ${y} 40 ${y}`; };

// ---- in words
export function leadOf(head, stage) {
  const { count: n, window: w } = head, before = AFTER_PREGNANCY.includes(stage), span = `from ${many(w.daysBefore, 'day')} before to ${many(w.daysAfter, 'day')} after the first day`;
  if (head.repeats) return [before ? 'Before pregnancy, headaches came around your period' : 'Headaches come around your period', `In ${n.withEvent} of ${before ? 'those' : 'your'} ${n.cycles} periods, one came ${span}.`];
  return [before ? 'Before pregnancy, no clear pattern around your period' : 'No clear pattern around your period so far', `FEMME checked your headaches over ${n.cycles} periods. ${n.withEvent ? `In ${n.withEvent}, one came ${span}.` : 'None came close to the first day.'} That does not mean nothing is wrong. If something worries you, tell a doctor.`];
}
/** How far she is, when too few cycles are recorded. */
export function wayOf(head, cycles) {
  const need = head?.least ?? 6, have = Math.max(0, Math.min(need, head?.needed?.kind === 'MORE_CYCLES' ? need - head.needed.cycles : cycles));
  return { have, need };
}
export function halvesOf(count) { const { earlier: e, later: l } = count; return `It held in your older cycles (${e.withEvent} of ${e.cycles}) and your newer ones (${l.withEvent} of ${l.cycles}).`; }
/** What a finding rests on, from its evidence. */
export function usedOf(evidence, finding, starts) {
  const { supportingRecords: s, missingInformation: gone } = evidence, whole = finding.result.completeCycles, not = gone.find((g) => g.kind === 'LEFT_OUT' && g.code === 'NOT_THIS_INPUT')?.have ?? 0, out = gone.filter((g) => g.kind === 'LEFT_OUT' && g.code !== 'NOT_THIS_INPUT').reduce((n, g) => n + (g.have ?? 0), 0), n = s.counts?.['symptoms.headache'], since = s.records.filter((r) => r.now !== 'SAME').length;
  return [
    ...(n === undefined ? [] : [['Headaches you logged', String(n)]]), ['Periods', `${whole} full${starts > whole ? `, ${starts - whole} still open` : ''}`],
    ['From', full(finding.result.window.from)], ['To', full(finding.result.window.to)],
    ...(not ? [['Other symptoms, not used', String(not)]] : []), ...(out ? [['Left out, not confirmed', String(out)]] : []), ...(since ? [['Changed since this was counted', String(since)]] : []),
  ];
}
export const NOTS = [['Not the cause', 'They come close together. That does not show why.'], ['Not a diagnosis', 'Only a doctor can tell you what kind of headache it is.'], ['Only what you logged', 'A headache you did not write down is not counted.']];
/** Whether two counts say the same, so "Count again" can say so. */
export const sameCount = (a, b) => { const flat = (m) => JSON.stringify([...m].map(([k, f]) => [k, f.result.analyses.map((x) => [x.status, x.result])]).sort()); return flat(a) === flat(b); };
export { startsOf };
