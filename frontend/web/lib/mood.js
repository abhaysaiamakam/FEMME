// Turns her own mood, energy and stress records and her journal pages into what the Mood and journal screen shows. Pure: no calls and no clock.
// A rating is shown as she gave it. It is never scored, averaged or judged.
import { many, monthDays, say, turn } from './calendar.js';
import { iso } from './day.js';

export const STRESS = [['LOW', 'Low'], ['MODERATE', 'Moderate'], ['HIGH', 'High']];
export const KINDS = [['MOOD', 'Mood'], ['ENERGY', 'Energy'], ['STRESS', 'Stress']];
export const ASKS = ['What went well?', 'What felt hard?', 'What do I need tomorrow?'];
export const LONGEST = 10000;
/** The background behind her face, by mood, in the day and at night. */
export const WALL = [['#cbb8ce', '#4a3352'], ['#e6cbc6', '#573a40'], ['#ffdfc4', '#6b4030'], ['#ffc7b8', '#7a3a34'], ['#ffdf96', '#76551f']];
const TONE = { ENERGY: ['#fff0d0', '#ffe0a0', '#ffd07a', '#ffb950', '#f59a2b'], STRESS: ['#ffe0a0', '#ffb07a', '#d9566a'] };
export const FACTS = [
  ['Your journal is only for you', 'It can’t be shared with anyone, FEMME AI never reads it, and it is not used for insights.'],
  ['Your mood, energy and stress', 'A doctor sees them only if you choose to share them. FEMME AI and insights use them only if you turn that on.'],
  ['The few words on a mood', 'They go with your mood if you share it. FEMME AI and insights never read them.'],
  ['You are in charge', 'You can change or remove anything here, whenever you like.'],
];

const localDay = (value) => { const d = new Date(value); return iso(d.getTime() - d.getTimezoneOffset() * 6e4); };
export const dayOf = (r) => (r.occurredAt ? localDay(r.occurredAt) : r.occurredOn?.value?.slice(0, 10) ?? localDay(r.createdAt));
// one saved for a whole day has no time of its own, so when it was written down decides the order
const order = (r) => String(r.occurredAt ?? r.createdAt);
const newest = (a, b) => order(b).localeCompare(order(a)) || String(b.createdAt).localeCompare(String(a.createdAt));

/** Her records by day: every mood of the day, newest first, the newest energy and stress, and her pages in the order she wrote them. */
export function byDay(checkIns = [], pages = []) {
  const out = new Map(), on = (day) => { if (!out.has(day)) out.set(day, { moods: [], energy: null, stress: null, pages: [] }); return out.get(day); };
  for (const r of [...checkIns].sort(newest)) {
    if (r.kind === 'MOOD' && r.rating) on(dayOf(r)).moods.push(r);
    else if (r.kind === 'ENERGY' && r.rating) on(dayOf(r)).energy ??= r;
    else if (r.kind === 'STRESS' && r.stressLevel) on(dayOf(r)).stress ??= r;
  }
  for (const p of [...pages].sort((a, b) => newest(b, a))) on(dayOf(p)).pages.push(p);
  return out;
}

/** 1 to 5 for mood and energy, 1 to 3 for stress, 0 when nothing was logged. */
export const valueOf = (entry, kind) => (!entry ? 0 : kind === 'MOOD' ? entry.moods[0]?.rating ?? 0 : kind === 'ENERGY' ? entry.energy?.rating ?? 0 : STRESS.findIndex(([k]) => k === entry.stress?.stressLevel) + 1);
export const wordOf = (kind, v, moods) => (!v ? 'nothing logged' : kind === 'MOOD' ? moods[v - 1].label : kind === 'ENERGY' ? `Energy ${v} of 5` : `${STRESS[v - 1][1]} stress`);

const clock = (value) => new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
/** The other moods of the same day, in her words and times. */
export function earlier(entry, moods, fresh) {
  const rest = (entry?.moods ?? []).slice(fresh ? 0 : 1).reverse();
  return rest.length ? `Earlier: ${rest.map((r) => `${moods[r.rating - 1].label.toLowerCase()}${r.occurredAt ? ` at ${clock(r.occurredAt)}` : ''}`).join(', ')}.` : '';
}

/** One month as a picture: a dot for each day she logged, a line only between days next to each other, and her period behind. */
export function monthView({ book, month, today, kind, cycles = [], moods }) {
  const all = monthDays(month), n = all.length, rows = kind === 'STRESS' ? 3 : 5, x = (i) => ((i + 0.5) / n) * 100, y = (v) => (1 - (v - 0.5) / rows) * 100;
  const values = all.map((day) => (day > today ? 0 : valueOf(book.get(day), kind))), dots = [], path = [];
  values.forEach((v, i) => {
    if (!v) return;
    dots.push({ day: all[i], v, x: x(i), y: y(v), tone: kind === 'MOOD' ? moods[v - 1].bg : TONE[kind][v - 1] });
    path.push(`${values[i - 1] ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`);
  });
  const last = all.at(-1), spans = cycles.filter((c) => c.periodStart <= last && (c.periodEnd ?? c.periodStart) >= month).map((c) => { const a = Math.max(0, all.indexOf(c.periodStart)), end = all.indexOf(c.periodEnd ?? c.periodStart), b = end < 0 ? n - 1 : end; return { left: (a / n) * 100, width: ((b - a + 1) / n) * 100 }; });
  const counts = moods.map((_, i) => all.filter((day) => day <= today && valueOf(book.get(day), 'MOOD') === i + 1).length);
  return { days: all.filter((d) => d <= today), dots, path: path.join(''), spans, counts, rows, ticks: [1, 8, 15, 22, 29].filter((d) => d <= n).map((d) => ({ d, x: x(d - 1) })) };
}

/** What the month shows in one line. It counts her own days and says nothing about what they mean. */
export function monthHead({ view, kind, month, today, moods }) {
  const n = view.dots.length, now = month.slice(0, 7) === today.slice(0, 7), name = say.month(month), when = now ? `${name} so far` : name, thing = { MOOD: 'mood', ENERGY: 'energy', STRESS: 'stress' }[kind];
  if (!n) return [`No ${thing} logged in ${name}`, now ? 'Log how you feel on any day, and you can look back on it here.' : 'Nothing is missing. You only see what you logged.'];
  const sub = `${many(n, 'day')} logged in ${when}.`;
  if (kind !== 'MOOD') return [`Your ${thing}, day by day`, sub];
  const best = Math.max(...view.counts), top = view.counts.flatMap((c, i) => (c === best ? [moods[i].label.toLowerCase()] : []));
  if (n < 3 || top.length > 2) return ['Your moods, day by day', sub];
  return top.length === 1 ? [`You logged ${top[0]} most often`, `${best} of the ${n} days you logged in ${when}.`] : [`You logged ${top[0]} and ${top[1]} most often`, `${many(best, 'day')} each, of the ${n} you logged in ${when}.`];
}

/** Her pages of one month, newest first, each with that day's face when she logged one. */
export const pagesOf = (book, month) => monthDays(month).reverse().flatMap((day) => [...(book.get(day)?.pages ?? [])].reverse().map((p) => ({ id: p.id, day, text: p.content, mood: valueOf(book.get(day), 'MOOD') - 1 })));

/** Records are read newest first, a page at a time; there is enough once the oldest one read is from before the month. */
export const enough = (rows, cursor, month) => !cursor || (rows.length > 0 && dayOf(rows.at(-1)) < month);
export const before = (month) => turn(month, -1);
