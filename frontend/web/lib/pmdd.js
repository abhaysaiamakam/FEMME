/** The PMDD space: her private daily answers, laid on the cycles she recorded. It counts days at each level for one question at a time. No score, no average, no pattern, no cause, and no estimated period. Pure: no calls and no clock. */
import { gap, many, say } from './calendar.js';
import { shift } from './day.js';
import { dayOf } from './log.js';
import { dayWord } from './pcos.js';

export const ASK = [['irritability', 'Irritable or angry', 'Irritable'], ['anxiety', 'Anxious or tense', 'Anxious'], ['lowMood', 'Low or sad', 'Low'], ['dayAffected', 'It got in the way of my day', 'My day'], ['lifeAffected', 'It affected home, work or people', 'Home and people']];
export const LEVELS = [['NONE', 'None'], ['A_LITTLE', 'A little'], ['QUITE_A_LOT', 'Quite a lot'], ['SEVERE', 'Severe']], NOT = 'NOT_SAID';
export const levelOf = (entry, key) => { const v = entry?.[key]; return v && v !== NOT ? v : ''; };
export const wordOf = (level) => LEVELS.find(([k]) => k === level)?.[1] ?? '';
export const heightOf = (level) => ({ NONE: 0, A_LITTLE: 1, QUITE_A_LOT: 2, SEVERE: 3 })[level] ?? -1;
const answered = (e) => ASK.filter(([k]) => levelOf(e, k)).length;
/** What a tap on one answer means: tapping the chosen one takes it back, and with nothing left the day has no entry. */
export function tapOf(entry, key, level) {
  if (levelOf(entry, key) !== level) return { do: entry ? 'change' : 'add', body: { [key]: level } };
  return answered(entry) > 1 ? { do: 'change', body: { [key]: NOT } } : { do: 'remove' };
}
export const doneWords = (e) => { const n = answered(e); return !n ? 'Nothing for this day yet. Answer as many as you like.' : n === ASK.length ? 'All five answered. Tap one again to take it back.' : `${n} of ${ASK.length} answered. The rest can stay empty.`; };

// ---- her cycles
export const SHOWN = 4;
/** The lines on the page. With no period recorded, the last five weeks stand in, and nothing is called a cycle. */
export const linesOf = (cycles, today, every) => (cycles.length ? (every ? cycles : cycles.slice(0, SHOWN)) : [{ id: 'weeks', start: shift(today, -34), last: today, open: true, weeks: true, length: null, day: null, bleed: null }]);
export const sizeOf = (c) => gap(c.start, c.last) + 1;
export const nameOf = (c, today) => (c.weeks ? 'The last five weeks' : `From ${dayWord(c.start, today)}`);
/** The days of one line with an answer to this question. `n` counts from the period before; `left` is how many days before the next recorded period. */
export function marksOf(c, days, key) {
  const out = [], size = sizeOf(c);
  for (let i = 0; i < size; i += 1) { const day = shift(c.start, i), level = levelOf(days.get(day), key); if (level) out.push({ day, n: i + 1, left: c.open || c.aside ? null : size - i, level, h: heightOf(level) }); }
  return out;
}
/** Days at each level for one question, and the days with no answer, which are never counted as none. */
export function countOf(c, marks) {
  const at = LEVELS.map(([k, name]) => [name, marks.filter((m) => m.level === k).length]).reverse();
  return [...at, ['No answer', sizeOf(c) - marks.length]].filter(([, n]) => n).map(([name, n]) => [name, many(n, 'day')]);
}
export const cycleWords = (c, marks, label, today) => `${nameOf(c, today)}. ${label}: ${countOf(c, marks).map(([name, n]) => `${name.toLowerCase()} on ${n}`).join(', ')}.`;
/** A scale that holds the longest line, with marks every ten days. */
export function scaleOf(lines) { const most = Math.max(28, ...lines.map(sizeOf)), step = Math.ceil(most / 40) * 10; return { max: most, marks: Array.from({ length: Math.floor((most - 1) / step) + 1 }, (_, i) => (i ? i * step : 1)) }; }
/** Where a day falls, from her recorded periods only. */
export function placeOf(day, cycles, today) {
  const c = cycles.find((x) => day >= x.start && day <= x.last);
  if (!c || c.paused || c.aside) return cycles.length ? '' : 'Add your periods, and FEMME can show the day of your cycle.';
  const left = c.open ? null : gap(day, c.last) + 1;
  return `Day ${gap(c.start, day) + 1}, counted from ${dayWord(c.start, today)}${left ? `. ${many(left, 'day')} before the next period` : ''}.`;
}
/** Every day of a line she wrote about, the newest first. */
export const daysOf = (c, days) => { const out = []; for (let i = sizeOf(c) - 1; i >= 0; i -= 1) { const day = shift(c.start, i), e = days.get(day); if (e) out.push({ day, n: i + 1, said: saidOf(e) }); } return out; };
export const saidOf = (e) => ASK.filter(([k]) => levelOf(e, k)).map(([k, , short]) => `${short}: ${wordOf(e[k]).toLowerCase()}`).join('. ');

// ---- what else she logged
export const BODY = [['Tired', ['FATIGUE', 'LOW_ENERGY']], ['Slept badly', ['SLEEP_DISTURBANCE']], ['Bloating', ['BLOATING']], ['Sore breasts', ['BREAST_TENDERNESS']], ['Headache', ['HEADACHE']], ['Cramps', ['CRAMPS']]];
export const bodyOf = (entries, since, today) => BODY.map(([name, codes]) => ({ name, n: new Set(entries.filter((e) => codes.includes(e.termCode) && !e.duplicateOfId && e.verification !== 'REJECTED').map(dayOf).filter((d) => d >= since && d <= today)).size })).filter((b) => b.n).sort((a, b) => b.n - a.n);
export const PAPER = { said: 'PMDD', parts: { symptoms: ['Symptoms', 'entry', 'entries'], medications: ['Medicines for PMDD', 'medicine'], 'check-ins': ['Mood, energy and stress', 'check-in'] } };
/** Her daily answers as one more part of the summary, only when she adds them. */
export function dailyPaper(raw) {
  const d = raw?.dailyEntries, items = d?.items ?? [];
  return { key: 'daily', name: 'My daily answers', n: d?.total ?? 0, count: d?.total ? many(d.total, 'day') : 'None', cut: d?.truncated ?? 0, lines: items.map((e) => [`${say.date(e.day)} ${e.day.slice(0, 4)}`, `${e.cycle?.cycleDay ? `Day ${e.cycle.cycleDay} of the cycle. ` : ''}${saidOf(e)}`]) };
}
