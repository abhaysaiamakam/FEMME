import { say } from './calendar.js';

/** My daily rhythms: what her phone counted, one number a day, beside her own usual. The comparing is the server's; no number here is good or bad. */
export const OFFERED = ['NIGHT_MINUTES', 'SCREEN_MINUTES', 'PICKUPS', 'APP_CATEGORY_MINUTES'];
const WORDS = { NIGHT_MINUTES: ['Late-night phone use', 'From 11 at night to 5 in the morning'], SCREEN_MINUTES: ['Screen time', 'How long your screen was on'], PICKUPS: ['Phone pickups', 'How often you unlocked your phone'], APP_CATEGORY_MINUTES: ['Time by kind of app', 'Social, films and games, work, other'] };
const KINDS = { SOCIAL: 'Social', ENTERTAINMENT: 'Films, games and music', PRODUCTIVITY: 'Work and maps', COMMUNICATION: 'Messages and calls', HEALTH: 'Health, with FEMME', OTHER: 'Other apps' };
export const titleOf = (s) => WORDS[s.key ?? s.signal]?.[0] ?? s.title;
export const aboutOf = (s) => WORDS[s.key]?.[1] ?? s.keeps.replace(/^./, (c) => c.toUpperCase());
/** Switches she sees: what this app can read, and anything already on. */
export const switchesOf = (signals) => [...OFFERED.map((k) => signals.find((s) => s.key === k)).filter(Boolean), ...signals.filter((s) => s.enabled && !OFFERED.includes(s.key))];

const MINUTES = /MINUTES$/;
export const timeOf = (n) => (n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h`);
const COUNT = { PICKUPS: ['time', 'times'], STEPS: ['step', 'steps'], CHARGING_SESSIONS: ['time', 'times'], NOTIFICATIONS_OPENED: ['time', 'times'], FEMME_USES: ['time', 'times'] };
export const amount = (signal, n) => (MINUTES.test(signal) ? timeOf(n) : signal === 'BATTERY_USED_PERCENT' ? `${n}%` : `${n.toLocaleString('en-IN')} ${(COUNT[signal] ?? ['', ''])[n === 1 ? 0 : 1]}`.trim());
const each = (signal) => (signal === 'NIGHT_MINUTES' ? 'a night' : 'a day');
export const PLACE = { HIGHER: 'More than your usual', LOWER: 'Less than your usual', USUAL: 'About your usual', NOT_ENOUGH_DATA: 'Learning your usual' };
export function lineFor(c) {
  if (c.state === 'NOT_ENOUGH_DATA') return stillNeeds(c);
  return `This week about ${amount(c.signal, c.recent)} ${each(c.signal)}. Your usual is ${amount(c.signal, c.usual)}.`;
}
/** 14 earlier days and 5 of the last seven are what the server asks for. */
export const stillNeeds = (c) => (c.baselineDays < 14 ? `${c.baselineDays} of 14 days so far. After that FEMME can tell what is usual for you.` : `Only ${c.recentDays} of the last 7 days ${c.recentDays === 1 ? 'has' : 'have'} a number. 5 are needed to compare.`);
/** The same, short enough for a list. */
export const soFar = (c) => (c.baselineDays < 14 ? `${c.baselineDays} of 14 days so far` : `${c.recentDays} of the last 7 days`);

export const shift = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 864e5).toISOString().slice(0, 10);
export const LAST = 35;
/** Five weeks up to yesterday. A day without a number is a gap, never a zero. */
export function barsOf(days, signal, today) {
  const mine = new Map(days.filter((d) => d.signal === signal).map((d) => [d.day, d.value])), list = Array.from({ length: LAST }, (_, i) => { const day = shift(today, i - LAST); return { day, value: mine.get(day) ?? null, week: i >= LAST - 7 }; });
  const top = Math.max(1, ...list.map((d) => d.value ?? 0)) * 1.12;
  return { top, list: list.map((d) => ({ ...d, h: d.value === null ? 0 : Math.max(1.5, (d.value / top) * 100) })), counted: list.filter((d) => d.value !== null).length };
}
export const barSaid = (d, signal) => `${say.long(d.day)}: ${d.value === null ? 'no number' : amount(signal, d.value)}`;
/** The last seven days by kind of app: the middle of a week, as an average over the days that have numbers. */
export function kindsOf(days, today) {
  const from = shift(today, -7), mine = days.filter((d) => d.signal === 'APP_CATEGORY_MINUTES' && d.day >= from && d.day < today), n = new Set(mine.map((d) => d.day)).size, sum = {};
  for (const d of mine) sum[d.category] = (sum[d.category] ?? 0) + d.value;
  const rows = Object.entries(sum).map(([k, v]) => ({ key: k, name: KINDS[k] ?? 'Other apps', value: Math.round(v / n) })).filter((r) => r.value).sort((a, b) => b.value - a.value), most = Math.max(1, ...rows.map((r) => r.value));
  return { days: n, rows: rows.map((r) => ({ ...r, w: Math.max(2, (r.value / most) * 100) })) };
}
/** The one to show first: what differs from her usual, then late nights, then the rest. */
export const firstOf = (changes) => changes.find((c) => c.asks && (c.state === 'HIGHER' || c.state === 'LOWER')) ?? OFFERED.map((k) => changes.find((c) => c.signal === k)).find(Boolean) ?? changes[0] ?? null;

/** What she wrote herself in the last 30 days, beside the 30 before. Days, never a target. */
export function wroteOf(logs) {
  const rows = [['sleep', 'Sleep'], ['activity', 'Movement'], ['drinks', 'Water and drinks'], ['food', 'Food'], ['checkIns', 'Mood and energy']];
  return rows.map(([key, name]) => ({ key, name, ...logs[key] })).filter((r) => r.recordedDays || r.previousRecordedDays).map((r) => ({ key: r.key, name: r.name, days: r.recordedDays, before: r.previousRecordedDays, more: r.key === 'sleep' && r.averageMinutes ? `about ${timeOf(r.averageMinutes)} a night` : '' }));
}
/** Days from the phone that may be sent: only signals she switched on, only days that are over, and none that is already the same. */
export function toSend(found, signals, kept, today) {
  const on = new Set(signals.filter((s) => s.enabled).map((s) => s.key)), have = new Map(kept.map((d) => [`${d.day} ${d.signal} ${d.category ?? ''}`, d.value]));
  return found.filter((d) => on.has(d.signal) && d.day < today && have.get(`${d.day} ${d.signal} ${d.category ?? ''}`) !== d.value).slice(-500);
}
