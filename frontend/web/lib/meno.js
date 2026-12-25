/** The perimenopause and menopause space: hot flushes, nights and periods on the same months. Counts of what she logged. It never says which stage she is in, and never better, worse, more or fewer. Pure: no calls and no clock. */
import { gap, many, monthOf, say } from './calendar.js';
import { shift } from './day.js';
import { clock, dayOf } from './log.js';
import { dayWord } from './pcos.js';
import { monthsOf } from './thyroid.js';

export const FLUSH = 'HOT_FLUSHES', STRENGTH = [['MILD', 'Mild'], ['MODERATE', 'Medium'], ['SEVERE', 'Strong']];
/** What she can look at over the months. */
export const LENS = [['flush', 'Hot flushes', [FLUSH]], ['sweat', 'Night sweats', ['NIGHT_SWEATS']], ['sleep', 'Poor sleep', ['SLEEP_DISTURBANCE']], ['low', 'Low mood', ['LOW_MOOD']], ['cross', 'Irritable', ['IRRITABILITY']], ['anxious', 'Anxious', ['ANXIETY']], ['tired', 'Tired', ['FATIGUE', 'LOW_ENERGY']], ['weight', 'Weight change', ['WEIGHT_CHANGE']]];
export const NIGHT = [['NIGHT_SWEATS', 'Night sweats', 'Night sweats'], ['SLEEP_DISTURBANCE', 'Disturbed sleep', 'Slept badly']];
export const DAY = [['LOW_MOOD', 'Low mood', 'Low mood'], ['IRRITABILITY', 'Irritability', 'Irritable'], ['ANXIETY', 'Anxiety', 'Anxious'], ['FATIGUE', 'Fatigue', 'Tired']];
/** Kept to one quiet place, and left out of a summary unless she adds them. */
export const CLOSE = [['VAGINAL_DRYNESS', 'Vaginal dryness', 'Vaginal dryness'], ['URINARY_SYMPTOMS', 'Urinary symptoms', 'Bladder symptoms']];
/** From the draft pack (NHS and NICE pages). Not clinically reviewed; the same for everyone, never set off by what she logs. */
export const SOON = ['Any bleeding from the vagina after 12 months or more without a period', 'More bleeding than before', 'A heartbeat you can feel pounding or fluttering (palpitations)'];
export const KNOW = [['What the two words mean', 'Menopause is when you have not had a period for 12 months. Perimenopause is the time before it, when periods and how you feel can change. FEMME does not work out which one you are in. A doctor can help you with that.'], ['If you use hormonal contraception', 'Then a year without a period does not tell you the same thing. Ask your doctor what it means for you.'], ['Good things to ask about', 'Contraception, keeping your bones healthy, and keeping your muscles strong. These are worth asking your doctor about at this time of life.']];
const kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED', WEEKS = 28;

// ---- hot flushes
export const flushesOf = (entries, today) => entries.filter((e) => e.termCode === FLUSH && kept(e) && dayOf(e) && dayOf(e) <= today).sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')));
export const todays = (flushes, today) => flushes.filter((e) => dayOf(e) === today);
export function leadOf(flushes, today) {
  const n = new Set(flushes.map(dayOf).filter((d) => d > shift(today, -WEEKS))).size, last = flushes[0];
  if (!last) return ['No hot flushes logged yet', 'When one comes, tap once. FEMME keeps the time for you.'];
  const when = `${dayWord(dayOf(last), today)}${last.startedAt ? `, ${clock(last.startedAt)}` : ''}`;
  return [n ? `Hot flushes on ${many(n, 'day')} in the last 4 weeks` : 'No hot flushes logged in the last 4 weeks', `The latest one: ${when}.`];
}
export const PARTS = [['Morning', '5 am to noon', 5, 12], ['Afternoon', 'Noon to 5 pm', 12, 17], ['Evening', '5 pm to 10 pm', 17, 22], ['Night', '10 pm to 5 am', 22, 29]];
/** Flushes with a time, by part of the day. Plain clock hours, the same as the backend's; the ones without a time are only counted. */
export function partsOf(flushes, since) {
  const mine = flushes.filter((e) => dayOf(e) >= since), timed = mine.filter((e) => e.startedAt), hour = (e) => { const h = new Date(e.startedAt).getHours(); return h < 5 ? h + 24 : h; };
  return { rows: PARTS.map(([name, sub, a, b]) => ({ name, sub, n: timed.filter((e) => hour(e) >= a && hour(e) < b).length })), timed: timed.length, untimed: mine.length - timed.length };
}

// ---- the twelve months
export const seriesOf = (entries, today) => LENS.map(([key, name, codes]) => ({ key, name, months: monthsOf(entries, codes, today) })).map((f) => ({ ...f, n: f.months.reduce((a, m) => a + m.n, 0) }));
/** Each period she recorded in these months, with the days since the one before it. A gap the history sets aside is not given a number. */
export function startsOf(cycles, first, today) {
  return [...cycles].reverse().map((c, i, all) => ({ id: c.id, day: c.start, gap: i && all[i - 1].length ? all[i - 1].length : null })).filter((p) => p.day >= first && p.day <= today);
}
export function lastPeriod(cycles, today) {
  const c = cycles[0];
  return c ? [`Your last period began ${dayWord(c.start, today).replace(/^(?=\d)/, 'on ')}`, c.start === today ? '' : `${many(gap(c.start, today), 'day')} ago, from what you logged.`] : ['No periods logged', 'If you have them, add the ones you remember. If you do not, there is nothing to do here.'];
}
/** One month, from her own records. The private ones are never named here. */
export function monthOne(first, { series, starts, flushes, cycles, summary, today }) {
  const inside = (d) => monthOf(d) === first, rows = [];
  for (const p of starts) if (inside(p.day)) rows.push([`Period began ${dayWord(p.day, today).replace(/^(?=\d)/, 'on ')}`, p.gap ? `${many(p.gap, 'day')} after the one before` : '']);
  for (const f of series) { const n = f.months.find((m) => m.first === first)?.n; if (n) rows.push([f.name, many(n, 'day')]); }
  const parts = partsOf(flushes.filter((e) => inside(dayOf(e))), first).rows.filter((p) => p.n);
  if (parts.length) rows.push(['Hot flushes by time', parts.map((p) => `${p.name.toLowerCase()} ${p.n}`).join(', ')]);
  for (const w of summary?.result?.months?.find((m) => m.month === first.slice(0, 7))?.weight ?? []) rows.push(['Weight', w.lowest === w.highest ? `${w.lowest} ${w.unit}` : `${w.lowest} to ${w.highest} ${w.unit}`]);
  return rows;
}

// ---- one day, one tap
export const onDay = (entries, codes, today) => new Map(codes.map(([k]) => [k, entries.filter((e) => e.termCode === k && kept(e) && dayOf(e) === today)]));
export const daysWith = (entries, code, since, today) => new Set(entries.filter((e) => e.termCode === code && kept(e)).map(dayOf).filter((d) => d >= since && d <= today)).size;

// ---- her summary
export const PAPER = { said: 'Perimenopause or menopause', parts: { symptoms: ['How you felt', 'entry', 'entries'], medications: ['Medicines for this', 'medicine'], measurements: ['Weight', 'reading'], 'check-ins': ['Mood and energy', 'check-in'] } };
/** An entry she keeps close: known by its record, or by its name when the record is not at hand. */
const isClose = (i, ids) => !!ids?.has(i.provenance?.sourceId) || CLOSE.some(([, title]) => i.title?.replace(/^Symptom ended: /, '') === title), starts = (i) => i.type !== 'SYMPTOM_ENDED';
/** The report without what she keeps close, and those same entries as one part of their own. */
export function openPart(raw, ids) { return { ...raw, sections: raw.sections.map((s) => { if (s.section !== 'symptoms') return s; const own = s.items.filter((i) => isClose(i, ids)), dated = own.filter((i) => i.date?.value).length; return { ...s, items: s.items.filter((i) => !isClose(i, ids)), total: s.total - dated, undated: s.undated - (own.length - dated) }; }) }; }
export function closePart(raw, ids) {
  const items = (raw?.sections.find((s) => s.section === 'symptoms')?.items ?? []).filter((i) => isClose(i, ids) && starts(i));
  return { key: 'close', name: 'Vaginal and bladder symptoms', n: items.length, count: items.length ? many(items.length, 'entry', 'entries') : 'None', cut: 0, lines: items.map((i) => [i.date?.value ? (i.date.value.length >= 10 ? `${say.date(i.date.value.slice(0, 10))} ${i.date.value.slice(0, 4)}` : i.date.value) : 'No date', i.title]) };
}
