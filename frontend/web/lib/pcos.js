/** The PCOS space: where and when her skin and hair change, her cycles, her medicines and results for it. Counts of what she logged; no score, no cut-off, no cause. Pure: no calls and no clock. */
import { NAME, PART_OF, listed, stem } from './areas.js';
import { gap, many, say } from './calendar.js';
import { shift } from './day.js';
import { tellOf } from './conditions.js';
import { dayOf } from './log.js';

/** What she can look at. `at` is its place on the Skin and hair map of the Symptoms screen. */
export const LENS = [
  { term: 'ACNE', name: 'Spots', one: 'spots', title: 'Acne', at: 0 },
  { term: 'HAIR_GROWTH', name: 'Extra hair', one: 'extra hair', title: 'Unwanted hair growth', at: 1 },
  { term: 'HAIR_LOSS', name: 'Thinning hair', one: 'thinning hair', title: 'Hair loss', at: 2 },
];
export const LABS = ['TESTOSTERONE_TOTAL', 'SHBG', 'DHEA_S', 'AMH', 'FSH', 'LH', 'PROLACTIN', 'HYDROXYPROGESTERONE_17', 'TSH', 'GLUCOSE_FASTING', 'GLUCOSE_RANDOM', 'HBA1C', 'INSULIN_FASTING', 'CHOLESTEROL_TOTAL', 'HDL', 'LDL_CALCULATED', 'LDL_DIRECT', 'TRIGLYCERIDES'];
const low = (t) => t[0].toLowerCase() + t.slice(1), kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED';
export const dayWord = (d, today) => (d === today ? 'today' : d === shift(today, -1) ? 'yesterday' : say.date(d) + (d.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`));

// ---- where
const of = (...stems) => Object.keys(NAME).filter((k) => stems.includes(stem(k)));
/** The PCOS list's twelve areas, as places on the body. FACE is what no nearer word covers. */
const AREA = {
  SCALP: ['Scalp', of('hTop', 'hSide', 'hBack', 'hBase')], FACE: ['Face', of('hFore', 'hTem', 'hBrow', 'hNose', 'hCheek', 'hJaw')], UPPER_LIP: ['Upper lip', of('hLip')], CHIN: ['Chin', of('hChin')], NECK: ['Neck', of('nFront', 'nSide', 'nBack')], CHEST: ['Chest', of('cMid', 'cCol', 'bUI')],
  UPPER_BACK: ['Upper back', of('kTop', 'kBla', 'kUp')], LOWER_BACK: ['Lower back', of('kLow')], UPPER_ABDOMEN: ['Upper tummy', of('tUp', 'tNav')], LOWER_ABDOMEN: ['Lower tummy', of('pLow', 'pPub')], UPPER_ARMS: ['Upper arms', of('aSho', 'aUp')], THIGHS: ['Thighs', of('lThi', 'lInn', 'lHam')],
};
/** Each area's name as it stands alone and as it is said inside a list. */
const SAID = new Map(Object.entries(NAME).flatMap(([k, n]) => [[n.toLowerCase(), k], [listed([n, n]).split(' and ')[0].toLowerCase(), k]]));
/** The exact places in her words for "where", and whether every word was understood. */
export function placesIn(text) {
  if (!text?.trim()) return { keys: [], all: false };
  const whole = SAID.get(text.trim().toLowerCase());
  if (whole) return { keys: [whole], all: true };
  const keys = [];
  let all = true;
  for (const bit of text.split(', ')) {
    const words = bit.trim().toLowerCase(), one = SAID.get(words);
    if (one) { keys.push(one); continue; }
    // "mouth and teeth" is one place, so every "and" is tried
    const cuts = [...words.matchAll(/ and /g)].map((m) => [words.slice(0, m.index), words.slice(m.index + 5)]), good = cuts.find(([a, b]) => SAID.has(a) && SAID.has(b)), half = good ?? cuts.find(([a]) => SAID.has(a));
    if (half) keys.push(...half.map((w) => SAID.get(w)).filter(Boolean));
    if (!good) all = false;
  }
  return { keys: [...new Set(keys)], all };
}
/** Where one entry was: her exact places, and the wider areas kept with it only for what the words leave out. */
function placesOf(entry, areas) {
  const { keys, all } = placesIn(entry.bodyLocation), out = keys.map((k) => ({ id: k, name: NAME[k], keys: [k] }));
  if (!all) for (const a of areas ?? []) if (AREA[a] && !AREA[a][1].some((k) => keys.includes(k))) out.push({ id: a, name: AREA[a][0], keys: AREA[a][1] });
  return out;
}
/** Days she logged one thing between two days, and on how many of them each place. `areas` maps an entry's id to its wider areas. */
export function changesOf(entries, areas, term, since, today) {
  const days = new Set(), at = new Map(), lit = new Map();
  for (const e of entries) {
    const day = dayOf(e);
    if (e.termCode !== term || !kept(e) || !day || day < since || day > today) continue;
    days.add(day);
    for (const p of placesOf(e, areas.get(e.id))) {
      const row = at.get(p.id) ?? { ...p, days: new Set() };
      row.days.add(day); at.set(p.id, row);
      for (const k of p.keys) lit.set(k, (lit.get(k) ?? new Set()).add(day));
    }
  }
  const rows = [...at.values()].map((r) => ({ id: r.id, name: r.name, keys: r.keys, n: r.days.size })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), most = Math.max(1, ...[...lit.values()].map((s) => s.size));
  return { days, rows, count: Object.fromEntries([...lit].map(([k, s]) => [k, s.size])), glow: Object.fromEntries([...lit].map(([k, s]) => [k, 0.3 + (0.65 * s.size) / most])) };
}
export const partOf = (row) => (row ? PART_OF[row.keys[0]] : 'head');
/** The words above the body. */
export function leadOf(lens, found, since, today) {
  const n = found.days.size, from = `since ${say.month(since)}${since.slice(0, 4) === today.slice(0, 4) ? '' : ` ${since.slice(0, 4)}`}`;
  if (!n) return [`No ${lens.one} logged ${from}`, 'Log it when you notice it. It collects here, on the body and in your cycles.'];
  const top = found.rows.filter((r) => r.n === found.rows[0].n);
  return [`${lens.name} on ${many(n, 'day')} ${from}`, !top.length ? 'You did not say where.' : n < 2 ? `Where: ${low(listed(top.map((r) => r.name)))}.` : top.length > 3 ? 'No one place stands out.' : `Most often: ${low(listed(top.map((r) => r.name)))}.`];
}

// ---- when
export const SHOWN = 6;
const STUB = 14; // how long a line is drawn when its length means nothing
/** Her cycles, the newest first. A length the history sets aside is shown but not counted. */
export function cyclesOf(history, today, stage) {
  const list = history.filter((c) => kept(c) && c.periodStart && c.periodStart <= today).sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  return list.map((c, i) => {
    const next = list[i + 1], start = c.periodStart.slice(0, 10), end = c.periodEnd?.slice(0, 10) ?? null, open = !next, paused = open && ['PREGNANT', 'POSTPARTUM'].includes(stage);
    const raw = gap(start, open ? today : next.periodStart.slice(0, 10)) + (open ? 1 : 0), aside = !open && (!!c.computed?.intervalSetAside || c.computed?.intervalToNextDays == null);
    return { id: c.id, start, open, paused, aside, length: open || aside ? null : raw, day: open && !paused ? raw : null, last: open ? today : shift(next.periodStart.slice(0, 10), -1), bleed: end && end >= start ? gap(start, end) + 1 : null, drawn: paused || aside ? Math.min(raw, STUB) : raw };
  }).reverse();
}
export const tagOf = (c, stage) => (c.paused ? (stage === 'PREGNANT' ? 'Last before pregnancy' : 'Last one logged') : c.aside ? 'Not counted' : c.open ? `Day ${c.day} today` : many(c.length, 'day'));
/** The days of a cycle on which something was logged, counted from 1. */
export const daysIn = (c, days) => [...days].filter((d) => d >= c.start && d <= c.last).map((d) => gap(c.start, d) + 1).sort((a, b) => a - b);
/** "8 and 9, 30, 44 to 46" */
export function runs(list) {
  const out = [];
  for (const n of list) { const r = out.at(-1); if (r && r[1] === n - 1) r[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? String(a) : `${a}${b === a + 1 ? ' and ' : ' to '}${b}`)).join(', ');
}
/** A scale that fits the longest line, with four plain marks. */
export function scaleOf(cycles) {
  const most = Math.max(30, ...cycles.map((c) => c.drawn)), step = Math.ceil(most / 30) * 10;
  return { max: step * 3, marks: [1, step, step * 2, step * 3] };
}
export function cycleLead(cycles, stage) {
  const l = cycles.map((c) => c.length).filter(Boolean), a = Math.min(...l), b = Math.max(...l), took = a === b ? `${a} days` : `${a} to ${b} days`;
  if (!cycles.length) return ['Your cycles', 'No periods logged yet. Add the ones you remember, and each cycle becomes a line here.'];
  if (stage === 'PREGNANT') return ['Your cycles before pregnancy', `${l.length > 1 ? `They took ${took}. ` : ''}They stay here for later.`];
  if (l.length < 2) return ['Your cycles', l.length ? `One cycle so far: ${took}. Past dates you remember help too.` : 'Your next period gives the first cycle length. Past dates you remember help too.'];
  return [`Your cycles took ${took}`, 'Each line is one cycle, from one period to the next. Tap one to look closer.'];
}
/** The longest counted cycle, when it is longer than another: a period may be missing there. */
export const mayMiss = (c, cycles) => { const l = cycles.map((x) => x.length).filter(Boolean); return !!c.length && l.length > 1 && c.length === Math.max(...l) && c.length > Math.min(...l); };
/** The first day this page looks at: the start of the oldest line it shows, or three months back. */
export const sinceOf = (cycles, today) => (cycles.length > 1 ? cycles.at(-1).start : shift(today, -91));

// ---- logging the same again
const LEVEL = { MILD: 'A little', MODERATE: 'Some', SEVERE: 'A lot', VERY_SEVERE: 'A lot' };
const onlyFirst = (t) => t[0].toUpperCase() + t.slice(1);
/** Her last entry with a place, and whether there is already one today. */
export function lastOf(entries, term, today) {
  const mine = entries.filter((e) => e.termCode === term && kept(e) && dayOf(e) && dayOf(e) <= today).sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  return { today: mine.some((e) => dayOf(e) === today), last: mine.find((e) => e.bodyLocation) ?? null };
}
export const howWas = (e) => [LEVEL[e.severity], e.description ? onlyFirst(e.description.replace(/^Felt like: /, '')) : ''].filter(Boolean).map((t) => t.replace(/\.?$/, '.')).join(' ');
export const sameBody = (e) => ({ name: e.name, termCode: e.termCode, bodyLocation: e.bodyLocation, ...(e.severity ? { severity: e.severity } : {}), ...(e.description ? { description: e.description } : {}) });

// ---- medicines and results
const clock = (t) => t.replace(/ at (?=\d\d:\d\d)/, ', ').replace(/\b(\d\d):(\d\d)\b/g, (_, h, m) => `${+h % 12 || 12}:${m} ${+h < 12 ? 'am' : 'pm'}`).replace(/, (?=\d+:\d\d [ap]m$)/, (c, at, all) => (/[ap]m$/.test(all.slice(0, at)) ? ' and ' : c));
export const medWords = (m) => [m.strength, clock(m.derivedFrequency?.text ?? m.frequency ?? '')].filter(Boolean).join('. ') || 'No times added';
const doseWords = (d) => [d.taken ? `taken ${many(d.taken, 'time')}` : '', d.skipped ? `skipped ${d.skipped}` : '', d.missed ? `missed ${d.missed}` : ''].filter(Boolean).join(', ');
/** This month's doses of the medicines she linked, or nothing when none was marked. */
export function dosesOf(summary, today) {
  const d = summary?.result?.months?.find((m) => m.month === today.slice(0, 7))?.doses;
  if (!d || !(d.taken + d.skipped + d.missed)) return '';
  return `In ${say.month(today)}: ${doseWords(d)}.`;
}
const labDay = (r) => (r.collectedOn?.value ?? r.collectedAt ?? r.reportedOn?.value ?? r.reportedAt ?? '').slice(0, 10);
export const labName = (r) => r.testDisplay ?? r.testName;
export const labValue = (r) => [r.value != null ? String(Number(r.value)) : r.textValue, r.unit].filter(Boolean).join(' ');
export const labWords = (r, today) => { const d = labDay(r); return [d ? onlyFirst(d.length === 10 ? dayWord(d, today) : d) : 'No date', r.referenceRange ? `Report’s range: ${r.referenceRange}` : 'No range on the report'].join('. '); };
/** The tests the PCOS list names, each with its results, the newest first. */
export function labsOf(results) {
  const by = new Map();
  for (const r of results) if (kept(r) && LABS.includes(r.testCode)) by.set(r.testCode, [...(by.get(r.testCode) ?? []), r]);
  return [...by].map(([code, list]) => ({ code, list: list.sort((a, b) => labDay(b).localeCompare(labDay(a))) })).sort((a, b) => LABS.indexOf(a.code) - LABS.indexOf(b.code));
}

// ---- reading
/** A reviewed text in short paragraphs, every word of it kept. */
export const paragraphs = (body) => body.split(/(?= Speak to your doctor (?:or|about)| This is general | This is demonstration )/).map((t) => t.trim()).filter(Boolean);

// ---- her summary
export const SPANS = [['3', '3 months', 3], ['6', '6 months', 6], ['all', 'Everything', 0]];
export function rangeOf(span, today) {
  const n = SPANS.find(([k]) => k === span)[2];
  if (!n) return '';
  const d = new Date(`${today}T00:00:00Z`), was = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); d.setUTCDate(Math.min(was, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return `?from=${d.toISOString().slice(0, 10)}`;
}
const PART = { conditions: ['Condition', 'record'], symptoms: ['Skin, hair and how you felt', 'entry', 'entries'], periods: ['Periods', 'period'], bleeding: ['Bleeding by day', 'day'], medications: ['Medicines for PCOS', 'medicine'], events: ['Treatments and visits', 'record'], measurements: ['Weight, blood pressure and glucose', 'reading'], laboratory: ['Blood tests', 'result'], 'check-ins': ['Mood and stress', 'check-in'], sleep: ['Sleep', 'night'], activity: ['Activity', 'record'], food: ['Food', 'record'] };
const CODE = { WEIGHT: 'Weight', BLOOD_PRESSURE_SYSTOLIC: 'Blood pressure, upper', BLOOD_PRESSURE_DIASTOLIC: 'Blood pressure, lower', BLOOD_GLUCOSE: 'Blood glucose' };
const plain = (t) => t.replace(/^Menstrual cycle record$/, 'Period started').replace(/\bLOW\b|\b[A-Z][A-Z_]{3,}\b/g, (w) => CODE[w] ?? (['PCOS', 'PMDD', 'SHBG', 'DHEA'].includes(w) ? w : w.toLowerCase()).replace(/_/g, ' ')).replace(/(\d+\.\d*?)0+(?=\D|$)/g, (_, n) => n.replace(/\.$/, '')).split(' · ').join('. ');
const dateWords = (d) => { if (!d?.value) return 'No date'; const v = d.value; return v.length === 4 || d.precision === 'YEAR' ? v.slice(0, 4) : d.precision === 'MONTH' ? say.monthYear(`${v.slice(0, 7)}-01`) : `${say.date(v.slice(0, 10))} ${v.slice(0, 4)}`; };
/** "5.60000 · % · Reference: 4.0 - 5.6" as "5.6 %. Reference: 4.0 - 5.6": the printed range is never touched. */
const labLine = (t) => { const [value, ...rest] = t.split(' · '), n = /^\d+\.\d+$/.test(value) ? String(Number(value)) : value, unit = rest[0] && !/^Reference/.test(rest[0]) ? ` ${rest.shift()}` : ''; return [n + unit, ...rest].join('. '); };
/** What is written every day is counted by kind, not listed: a doctor reads "Good: 70 nights", not seventy lines. */
const COUNTED = { sleep: (i) => plain(i.summary?.split(' · ').slice(1).join(' · ') || 'No quality added'), 'check-ins': (i) => `${i.title}, ${plain(i.summary ?? '')}`, activity: (i) => i.title };
const tally = (items, by, one, more) => { const n = new Map(); for (const i of items) { const k = onlyFirst(by(i)); n.set(k, (n.get(k) ?? 0) + 1); } return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, c]) => [k, many(c, one, more)]); };
/** Each medicine once, with how often its doses were marked. */
function medicineLines(items, meds) {
  const doses = new Map();
  for (const i of items) { const m = /^Dose (taken|skipped|missed): (.+)$/.exec(i.title); if (m) { const d = doses.get(m[2]) ?? { taken: 0, skipped: 0, missed: 0 }; d[m[1]] += 1; doses.set(m[2], d); } }
  const said = (x) => { const until = x.endedOn?.value ? `Until ${dateWords(x.endedOn)}` : ''; return [medWords(x), until].filter(Boolean).join('. '); }, times = (name) => (doses.has(name) ? onlyFirst(doseWords(doses.get(name))) : '');
  const names = [...new Set([...meds.map((x) => x.name), ...doses.keys()])];
  // the same name with two strengths is two medicines; the report counts their doses by name, so those are said once, for all of them
  return names.flatMap((name) => { const own = meds.filter((x) => x.name === name); return own.length > 1 ? [...own.map((x) => [name, said(x)]), ...(doses.has(name) ? [[name, `All strengths together: ${times(name).replace(/^./, (c) => c.toLowerCase())}`, true]] : [])] : [[name, [own.length ? said(own[0]) : '', times(name)].filter(Boolean).join('. ')]]; });
}
/** The report in plain words: each part with its lines, and how many there are. Nothing is left out without saying so. Her PCOS record is always in it, however long ago she was told. */
/** Another space passes its own words: what it is called, its part names, and `more` for what belongs to one entry. */
export function paperOf(report, conditions = [], meds = [], { said = 'PCOS', parts = {}, more: extra } = {}) {
  return report.sections.map((s) => {
    if (s.section === 'conditions' && conditions.length) return { key: s.section, name: 'Condition', n: conditions.length, count: many(conditions.length, 'record'), cut: 0, lines: conditions.map((c) => [said, tellOf(c).replace('You were told', 'Told').replace('Have it now', 'Has it now')]) };
    const [name, one, more] = parts[s.section] ?? PART[s.section] ?? [s.section, 'record'], starts = (i) => i.type !== 'CYCLE_PERIOD_ENDED' && i.type !== 'SYMPTOM_ENDED', items = s.items.filter(starts), all = s.total + s.undated, n = s.section === 'periods' ? items.length : all - (s.items.length - items.length), cut = all - s.items.length;
    if (s.section === 'medications') { const lines = medicineLines(s.items, meds), n = lines.filter((l) => !l[2]).length; return { key: s.section, name, n, count: n ? many(n, one) : 'None', cut, lines: lines.map(([a, b]) => [a, b]) }; }
    if (COUNTED[s.section]) return { key: s.section, name, n, count: n ? many(n, one, more) : 'None', cut, lines: tally(items, COUNTED[s.section], one, more) };
    return { key: s.section, name, n, count: n ? many(n, one, more) : 'None', cut, lines: items.map((i) => { const what = onlyFirst(plain(i.title)), rest = !i.summary ? '' : s.section === 'laboratory' ? labLine(i.summary) : s.section === 'symptoms' ? i.summary.split(' · ').map((x) => onlyFirst(plain(x))).join('. ') : plain(i.summary); const line = rest ? `${what}. ${onlyFirst(rest)}` : what, add = extra?.(i); return [dateWords(i.date), add ? `${line.replace(/\.$/, '')}. ${add}` : line]; }) };
  });
}
