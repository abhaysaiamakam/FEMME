/** The adenomyosis space: how heavy each day of a period was and how much it hurt, day beside day. Counts of what she logged. No blood loss, no pads, no "too heavy", no cause. Pure: no calls and no clock. */
import { gap, many, say } from './calendar.js';
import { shift } from './day.js';
import { IMPACT, PRIVATE } from './endo.js';
import { dayOf } from './log.js';
import { dayWord } from './pcos.js';

export const FLOW = [['SPOTTING', 'Spotting'], ['LIGHT', 'Light'], ['MEDIUM', 'Medium'], ['HEAVY', 'Heavy']];
export const flowAt = (k) => FLOW.findIndex(([x]) => x === k);
/** What she can add to a day with one tap; the names the rest of FEMME uses. */
export const ALSO = [['BLOATING', 'Bloating', 'Bloated'], ['FATIGUE', 'Fatigue', 'Tired']];
/** From the draft pack (NHS and NICE pages). Not clinically reviewed; the same for everyone, never set off by what she logs. */
export const SOON = 'Pain in your pelvis or period pain that is severe, or worse than usual, when painkillers have not helped';
export const KNOW = [['What adenomyosis is', 'The lining of the womb grows into the muscle of the womb wall. Painful periods, heavy bleeding, pelvic pain and bloating are common with it.'], ['Heavy periods and a blood test', 'A full blood count is advised for everyone with heavy periods. If you have not had one, you can ask your doctor about it.'], ['Heavy is what is heavy for you', 'FEMME does not measure blood or ask you to count pads. What matters is how your bleeding affects your days, and you can tell your doctor that in your own words.']];
const kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED', up = (t) => t[0].toUpperCase() + t.slice(1);

/** Days she logged this symptom, once each. */
export const daysWith = (entries, codes) => new Set(entries.filter((e) => codes.includes(e.termCode) && kept(e)).map(dayOf).filter(Boolean));
export const mineOn = (entries, code, day) => entries.filter((e) => e.termCode === code && kept(e) && dayOf(e) === day);
/** How heavy a day was: her daily answer, or "heavy bleeding" logged as a symptom when she gave no daily one. */
export const levelOn = (day, flow, heavy) => { const n = flowAt(flow.get(day)?.intensity); return n >= 0 ? n : heavy.has(day) ? 3 : null; };

// ---- her periods, day by day
export const SHOWN = 4, MOST = 7;
/** Each period with its days. It ends on the day she gave, and runs on while the next day has bleeding written down too. */
export function periodsBy(cycles, { flow, heavy, pains, also }) {
  const hurt = new Map(pains.map((p) => [p.day, p]));
  return cycles.map((c) => {
    const size = gap(c.start, c.last) + 1;
    let n = Math.min(c.bleed ?? 1, size);
    while (n < size && levelOn(shift(c.start, n), flow, heavy) !== null) n += 1;
    const days = Array.from({ length: n }, (_, i) => { const day = shift(c.start, i); return { day, n: i + 1, level: levelOn(day, flow, heavy), pain: hurt.get(day) ?? null, also: ALSO.filter(([k]) => also[k]?.has(day)).map(([, , w]) => w) }; });
    return { id: c.id, start: c.start, end: days.at(-1).day, ended: !!c.bleed, open: c.open, days, heavy: days.filter((d) => d.level === 3).length, said: days.filter((d) => d.level !== null).length, hurts: days.filter((d) => d.pain).length };
  });
}
export const widest = (periods) => Math.max(6, ...periods.map((p) => p.days.length));
/** Is she in this period today? Only when today is one of its days. */
const inIt = (p, today) => p.open && p.end === today;
export const tagOf = (p) => (!p.said ? 'Not said how heavy' : p.heavy ? many(p.heavy, 'heavy day') : 'No heavy day');
export function leadOf(periods, today) {
  const p = periods[0];
  if (!p) return ['No periods logged yet', 'Add the ones you remember. Then each day can hold how heavy it was and how much it hurt.'];
  const from = `From ${dayWord(p.start, today)}`, pain = p.hurts ? `Pain on ${p.hurts} of its ${p.days.length} days.` : 'No pain logged in it.';
  if (inIt(p, today)) return [`Day ${p.days.length} of your period`, `${p.heavy ? `${many(p.heavy, 'heavy day')} so far. ` : ''}${p.hurts ? `Pain on ${many(p.hurts, 'day')}.` : 'No pain logged so far.'}`];
  if (!p.said) return ['How heavy was your last period?', `${from}. Say it for each day you remember.`];
  return [p.heavy ? `Your last period had ${many(p.heavy, 'heavy day')}` : 'No heavy day in your last period', `${from}. ${pain}${p.said < p.days.length ? ` ${many(p.days.length - p.said, 'day')} without an answer.` : ''}`];
}
export const painWord = (p) => (p.score !== null ? `Pain ${p.score} of 10` : p.strength ? `${p.strength} pain` : 'Pain');
/** One day in words, for a list and for a screen reader. */
export const dayWords = (d) => up([d.level === null ? 'Not said how heavy' : FLOW[d.level][1].toLowerCase(), d.pain ? painWord(d.pain).toLowerCase() : '', d.pain && d.pain.impact !== null ? `stopped you doing: ${IMPACT[d.pain.impact][2].toLowerCase()}` : '', ...d.also.map((w) => w.toLowerCase())].filter(Boolean).join('. ').replace(/\. (\w)/g, (_, c) => `. ${c.toUpperCase()}`));
/** Where a day falls, only from periods she recorded. */
export function placeOf(day, periods, cycles, today) {
  const p = periods.find((x) => day >= x.start && day <= x.end), c = cycles.find((x) => day >= x.start && day <= x.last);
  if (p) return `Day ${gap(p.start, day) + 1} of the period from ${dayWord(p.start, today)}.`;
  return c && !c.paused ? `Not in a period you logged. The one before began ${dayWord(c.start, today).replace(/^(?=\d)/, 'on ')}.` : '';
}
/** Days outside every period on the page, since the oldest of them. */
export function betweenOf(periods, { flow, heavy, pains }, since, today) {
  const inside = (d) => periods.some((p) => d >= p.start && d <= p.end), out = (d) => d >= since && d <= today && !inside(d), bled = new Set([...flow.keys(), ...heavy].filter(out));
  return { bled: [...bled].sort().reverse(), hurt: pains.filter((p) => out(p.day)).map((p) => p.day) };
}

// ---- her summary
export const PAPER = { said: 'Adenomyosis', parts: { symptoms: ['Pain, bloating and tiredness', 'entry', 'entries'], bleeding: ['How heavy, by day', 'day'], medications: ['Medicines for adenomyosis', 'medicine'], 'check-ins': ['Energy and tiredness', 'check-in'] } };
/** The three private answers, as one more part of the summary, only when she adds them. */
export function privatePaper(raw) {
  const items = (raw?.sections.find((s) => s.section === 'symptoms')?.items ?? []).map((i) => [i, PRIVATE.filter(([k]) => i.painDetail?.[k]).map(([, , w]) => w)]).filter(([, w]) => w.length);
  return { key: 'private', name: 'My private answers', n: items.length, count: items.length ? many(items.length, 'day') : 'None', cut: 0, lines: items.map(([i, w]) => [`${say.date(i.date.value.slice(0, 10))} ${i.date.value.slice(0, 4)}`, `Pain ${w.join(', ')}`]) };
}
