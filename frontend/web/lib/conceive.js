/** Trying to conceive. Pure: it shows the server's own estimates and what she logged. It never works out a fertile day, a chance or a pregnancy itself. */
import { gap, many, range, say } from './calendar.js';
import { iso, shift } from './day.js';

export const RESULTS = [['POSITIVE', 'Positive', 'Two lines, or it says pregnant'], ['NEGATIVE', 'Negative', 'One line, or it says not pregnant'], ['UNCLEAR', 'Not clear', 'A faint line, or you are not sure'], ['INVALID', 'Didn’t work', 'No control line. Try a new test']];
export const SAID = { POSITIVE: 'Positive saved', NEGATIVE: 'Negative saved. If your period does not come, test again in a few days', UNCLEAR: 'Saved. You can test again in a day or two', INVALID: 'Saved. Try again with a new test' };
export const TIPS = [['Take folic acid', '400 micrograms a day while you try and until week 12 of pregnancy. Some women need a stronger dose, for example with diabetes or epilepsy medicine, so ask your doctor.'], ['Check your medicines', 'Ask a doctor or pharmacist about anything you take, herbal remedies too. Do not stop a prescribed medicine on your own.'], ['Skip alcohol and smoking', 'It is safest to stop both while you are trying. A doctor can help you stop.']];
export const FACTS = [['Why so many days?', 'Sperm can live for several days, and an egg for much less time. So the days before ovulation count too.'], ['Each petal is one day', 'They are all the same size on purpose. FEMME cannot say which day is best for you.'], ['The gold dot', 'You may ovulate around these days. FEMME cannot confirm that you did.'], ['How FEMME works it out', 'From the periods you logged, and from ovulation tests and temperatures if you add them. New entries can move the days.'], ['Don’t want to count days?', 'Having sex every two or three days through your cycle covers them too.']];
export const DOCTOR = [['After a year of trying', 'If you are not pregnant by then, see a doctor.'], ['If you are 36 or older', 'Go sooner. There is no need to wait a year.'], ['If you already have a reason to ask', 'Go early if your periods are irregular or missing, if you have a condition such as PCOS or endometriosis, or if you have had treatment for cancer.'], ['Your partner too', 'It can be either of you, so it helps to go together.']];

const short = (d) => `${Number(d.slice(8))} ${say.date(d).split(' ')[1].slice(0, 3)}`;
/** "20 to 26 Dec", or both months when they differ. */
export const spanOf = (a, b) => (a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} to ${short(b)}` : `${short(a)} to ${short(b)}`);

/** Her counted periods, newest first. */
const counted = (cycles) => (cycles ?? []).filter((c) => c.verification !== 'REJECTED' && !c.duplicateOfId).sort((a, b) => b.periodStart.localeCompare(a.periodStart));
export const lastPeriod = (cycles, today) => counted(cycles).find((c) => c.periodStart <= today) ?? null;

/** The server's estimated days for the cycle she is in. */
export function estimatesOf(calendar, from) {
  const days = (calendar?.days ?? []).filter((d) => !from || d.date >= from), of = (type) => days.filter((d) => d.estimated?.some((e) => e.type === type)).map((d) => d.date).sort();
  const next = of('NEXT_PERIOD'), before = (list) => (next.length ? list.filter((d) => d <= next.at(-1)) : list);
  return { fertile: before(of('FERTILE_WINDOW')), ovulation: before(of('OVULATION')), next };
}

/** Which screen she sees: START, PAUSED, POSITIVE, BEFORE, DURING, WAIT, LATE or NONE. */
export function whereOf({ trying, tests, cycles, est, today }) {
  const newest = [...(trying ?? [])].sort((a, b) => b.startedOn.localeCompare(a.startedOn))[0], open = (trying ?? []).find((t) => !t.endedOn);
  if (!open) return newest?.ending === 'PAUSED' ? 'PAUSED' : 'START';
  const period = lastPeriod(cycles, today)?.periodStart ?? '', test = [...(tests ?? [])].filter((t) => ['POSITIVE', 'NEGATIVE'].includes(t.result)).sort((a, b) => b.day.localeCompare(a.day))[0];
  // a period after the test, or months of nothing, means the positive result is no longer about now
  if (test?.result === 'POSITIVE' && test.day >= period && gap(test.day, today) <= 60) return 'POSITIVE';
  const { fertile, next } = est;
  if (fertile.length && today < fertile[0]) return 'BEFORE';
  if (fertile.length && today <= fertile.at(-1)) return 'DURING';
  if (next.length) return today > next.at(-1) ? 'LATE' : 'WAIT';
  return 'NONE';
}

/** The words at the top. */
export function headOf({ where, est, today, paused, test, cycles, denied }) {
  const { fertile, next } = est, day = (d) => (d === today ? 'today' : d === shift(today, 1) ? 'tomorrow' : gap(today, d) < 7 ? say.long(d).split(' ')[0] : say.date(d));
  if (where === 'START') return ['Planning a pregnancy?', 'FEMME can show your fertile days, keep your tests together and help you get ready.'];
  if (where === 'PAUSED') return [`You paused on ${say.date(paused)}`, 'There is nothing you need to do here. What you logged is kept.'];
  if (where === 'POSITIVE') return ['Your test was positive', `${test === today ? '' : `You logged it on ${say.date(test)}. `}However you feel about it is fine. The next step is to tell your doctor or midwife.`];
  if (where === 'BEFORE') return [`Your fertile days may start ${gap(today, fertile[0]) === 1 ? 'tomorrow' : `on ${day(fertile[0])}`}`, 'Nothing special to do yet. An ovulation test around then can make the estimate better.'];
  if (where === 'DURING') return ['These may be your fertile days', today === fertile.at(-1) ? 'If you want to try, today may still count.' : `If you want to try, any day from now to ${day(fertile.at(-1))} may count.`];
  if (where === 'WAIT') return [today >= next[0] ? 'Your period may start about now' : gap(today, next[0]) <= 3 ? 'Your period may start in the next few days' : `Your period may start around ${say.date(next[0])}`, `If it has not come by ${say.date(shift(next.at(-1), 1))}, you could take a pregnancy test. Testing earlier can miss an early pregnancy.`];
  if (where === 'LATE') return ['Your period is later than estimated', 'That can happen for many reasons. You could take a pregnancy test now.'];
  const n = counted(cycles).length;
  return ['FEMME can’t estimate your fertile days yet', denied ? 'Estimates are off. They need your permission for cycle predictions.' : n < 4 ? `It needs a few more periods to go on. You have logged ${n ? many(n, 'period') : 'none'} so far. An ovulation test can help too.` : 'Your periods don’t give it enough to go on, and a guess could mislead you. An ovulation test or your cervical mucus can show more.'];
}

/** The petals: one for each estimated day, all the same size. */
export function petalsOf({ where, est, today }) {
  const red = ['WAIT', 'LATE'].includes(where), days = ['BEFORE', 'DURING'].includes(where) ? est.fertile : red ? est.next : [];
  if (!days.length) return null;
  const list = range(days[0], days.at(-1)).slice(0, 14);
  return { red, days: list.map((d) => ({ day: d, now: d === today, gone: d < today, egg: !red && est.ovulation.includes(d), week: d === today ? 'Today' : say.long(d).slice(0, 3), date: Number(d.slice(8)), says: `${d === today ? 'Today, ' : ''}${say.long(d)}${!red && est.ovulation.includes(d) ? ', you may ovulate around this day' : ''}` })) };
}

/** Period, fertile days, next period: where she is in this cycle. */
export function pathOf({ where, est, cycles, today }) {
  const p = lastPeriod(cycles, today), at = { BEFORE: 0, DURING: 1, WAIT: 2, LATE: 2 }[where];
  if (!p || at === undefined) return [];
  return [['Period', p.periodEnd ? spanOf(p.periodStart, p.periodEnd) : `from ${short(p.periodStart)}`], ...(est.fertile.length ? [['Fertile days', spanOf(est.fertile[0], est.fertile.at(-1))]] : []), ...(est.next.length ? [['Next period', spanOf(est.next[0], est.next.at(-1))]] : [])]
    .map(([name, when], i, all) => ({ name, when, on: name === ['Period', 'Fertile days', 'Next period'][at] || (at === 1 && all.length === 1) }));
}

/** The line under "Pregnancy test". */
export function testLine({ tests, where, est, today, cycles }) {
  const from = lastPeriod(cycles, today)?.periodStart ?? shift(today, -40), t = [...(tests ?? [])].sort((a, b) => b.day.localeCompare(a.day))[0];
  if (t && t.day >= from) return { has: t.day === today, text: `${RESULTS.find(([c]) => c === t.result)[1]}, ${t.day === today ? 'today' : t.day === shift(today, -1) ? 'yesterday' : say.date(t.day)}` };
  return { has: false, text: where === 'WAIT' ? `Best from ${say.date(shift(est.next.at(-1), 1))}` : 'Not logged' };
}

/** A day she typed, or what is wrong with it. */
export function readDay(text, today, back = 365 * 10) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text)) || iso(Date.parse(text)) !== text) return { error: 'Choose a day.' };
  if (text > today) return { error: 'That day is in the future. Choose today or an earlier day.' };
  return gap(text, today) > back ? { error: 'That is too long ago. Check the year.' } : { day: text };
}
