// Follow-ups and check-ins, without the screen: what is waiting for her, how it is said, and what she can choose. No clinical rule lives here.
import { say } from './calendar.js';
import { shift } from './day.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], HOUR = 3_600_000;
export const WEEKDAYS = DAYS;
/** An unanswered check-in is asked about for this long; after that the day has moved on. */
const FRESH = 24 * HOUR;
const upper = (text) => text[0].toUpperCase() + text.slice(1);
export const localDay = (value) => { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const clock = (text) => { const [h, m] = text.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const clockOf = (value) => { const d = new Date(value); return clock(`${d.getHours()}:${d.getMinutes()}`); };

// what a check-in is about: its name, its icon, the question, and the part of Quick log that answers it
const ABOUT = {
  WELLBEING: ['How I feel', 'face', 'How are you feeling?', null],
  CYCLE: ['My cycle', 'drop', 'Is there anything to add about your cycle?', 'period'],
  CONDITION: ['My condition', 'today', 'How has it been lately?', 'sym'],
  SYMPTOMS: ['My symptoms', 'pulse', 'Any symptoms to note?', 'sym'],
  MOOD: ['My mood', 'face', 'Would you like to note your mood?', 'mood'],
  SLEEP: ['My sleep', 'moon', 'How did you sleep?', 'sleep'],
  HYDRATION: ['My water', 'cup', 'How much have you had to drink?', 'water'],
  BASAL_TEMPERATURE: ['My temperature', 'flame', 'Have you taken your temperature?', null],
  OVULATION_TEST: ['Ovulation test', 'drop', 'Have you taken your ovulation test?', null],
};
export const aboutOf = (item, conditions = []) => {
  const [name, icon, ask, part] = ABOUT[item.kind === 'TRACKING' ? item.trackingKind : item.kind] ?? ['Check-in', 'face', 'Your check-in is ready', null];
  if (item.kind !== 'CONDITION') return { name, icon, ask, part };
  const mine = conditions.find((c) => c.id === item.conditionId)?.name;
  return mine ? { name: `My ${mine}`, icon, ask: `How has your ${mine} been lately?`, part } : { name, icon, ask, part };
};

/** "Every day, 7:00 pm" or "Mon, Fri, 7:00 pm". */
export const everyOf = ({ daysOfWeek: days, timeOfDay }) => `${days.length ? days.length === 1 ? `${DAYS[days[0] - 1]}s` : days.map((d) => DAYS[d - 1].slice(0, 3)).join(', ') : 'Every day'}, ${clock(timeOfDay)}`;

/** What she can be asked about, for her stage and her own conditions. Nothing about a cycle during pregnancy, after a birth or in menopause. */
export function choicesFor({ stage, conditions }) {
  const cycling = !['PREGNANT', 'POSTPARTUM', 'MENOPAUSE'].includes(stage);
  return [
    { kind: 'WELLBEING' }, ...(cycling ? [{ kind: 'CYCLE' }] : []), { kind: 'TRACKING', trackingKind: 'SYMPTOMS' },
    ...conditions.filter((c) => c.status !== 'RESOLVED').map((c) => ({ kind: 'CONDITION', conditionId: c.id })),
    { kind: 'TRACKING', trackingKind: 'SLEEP' }, { kind: 'TRACKING', trackingKind: 'HYDRATION' },
  ].map((c) => ({ ...c, key: [c.kind, c.trackingKind, c.conditionId].filter(Boolean).join(':'), ...aboutOf(c, conditions) }));
}

/** The check-ins waiting for her now, newest first and one for each schedule; ones she put off wait until their time. */
export function waitingOf(history, now) {
  const seen = new Set(), ready = [], later = [];
  for (const o of [...history].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor))) {
    if (!o.canRespond || seen.has(o.scheduleId)) continue;
    seen.add(o.scheduleId);
    const until = o.deferUntil ? Date.parse(o.deferUntil) : 0;
    if (until > now) later.push(o);
    else if (now - Math.max(until, Date.parse(o.scheduledFor)) < FRESH) ready.push(o);
  }
  return { ready, later };
}

/** The feeling she gave to a check-in today, so coming back shows it instead of asking twice. */
export const answeredToday = (history, today) => history.filter((o) => o.kind === 'WELLBEING' && o.wellbeingCheckInId && o.answeredAt && localDay(o.answeredAt) === today).sort((a, b) => b.answeredAt.localeCompare(a.answeredAt))[0] ?? null;

const whenWord = (value, today) => { const day = localDay(value); return day === today ? 'today' : day === shift(today, 1) ? 'tomorrow' : `on ${say.long(day)}`; };
export const againAt = (value, today) => `FEMME will ask again ${whenWord(value, today)} at ${clockOf(value)}.`;
/** The next check-in to come, in words. */
export function nextOf(schedules, conditions, now, today) {
  const next = schedules.filter((s) => s.enabled).flatMap((s) => s.upcoming.map((u) => ({ s, at: u.scheduledFor }))).filter((x) => Date.parse(x.at) > now).sort((a, b) => a.at.localeCompare(b.at))[0];
  return next ? `Next: ${aboutOf(next.s, conditions).name}, ${whenWord(next.at, today)} at ${clockOf(next.at)}.` : '';
}

/** One hour, three hours, or nine tomorrow morning (the server counts whole hours, 24 at most). */
export function laterChoices(now) {
  const morning = new Date(now); morning.setDate(morning.getDate() + 1); morning.setHours(9, 0, 0, 0);
  const hours = Math.min(24, Math.max(1, Math.round((morning.getTime() - now) / HOUR)));
  return [{ hours: 1, name: 'In 1 hour' }, { hours: 3, name: 'In 3 hours' }, ...(hours > 3 ? [{ hours, name: 'Tomorrow morning' }] : [])];
}

/** Her mood on each of the last seven days: the last one she gave that day, or nothing. */
export function weekOf(checkIns, today) {
  const last = new Map();
  for (const c of checkIns) {
    if (c.kind !== 'MOOD' || !c.rating) continue;
    const day = c.occurredAt ? localDay(c.occurredAt) : c.occurredOn?.value?.slice(0, 10), at = c.occurredAt ?? c.createdAt;
    if (day && (!last.has(day) || last.get(day).at < at)) last.set(day, { at, mood: c.rating - 1 });
  }
  return Array.from({ length: 7 }, (_, i) => { const day = shift(today, i - 6); return { day, name: i === 6 ? 'Today' : say.long(day).slice(0, 3), mood: last.get(day)?.mood ?? null }; });
}

// how much FEMME points out: the server's own presets, in fewer words
export const AMOUNTS = [
  ['QUIET', 'A little', 'A few useful things, only inside the app. No notifications.'],
  ['BALANCED', 'Balanced', 'Useful things in the app, and one notification a week for the more important ones.'],
  ['FULL', 'Everything', 'All FEMME notices, with a notification for each of the more important ones.'],
  ['OFF', 'Nothing', 'FEMME points nothing out by itself.'],
];
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
export function amountOf(settings) {
  if (settings.master !== 'ON') return 'OFF';
  return settings.presets.find((p) => p.master === 'ON' && same(p.kinds, settings.kinds) && same(p.notify, settings.notify) && p.digest === settings.digest)?.key ?? 'MIXED';
}

export const REASONS = [['NOT_USEFUL', 'It isn’t useful'], ['NOT_NOW', 'Not now'], ['ALREADY_KNOW', 'I already know this'], ['TOO_OFTEN', 'This comes too often'], ['NOT_ABOUT_ME', 'This isn’t about me']];

/** The server's words with its dates said the way she reads them. */
export const plain = (text) => text.replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (day) => say.date(day));
export const whyOf = (item) => upper(plain(item.why.replace(/^Why you see this:\s*/, '')));

// what each kind leads to: `log` a part of Quick log, `end` the symptom, `periods` her period days, `calendar`, or a screen still to come
const AI = ['Look at it with FEMME', { soon: 'Talking with FEMME AI' }], SUMMARY = ['Prepare a summary', { soon: 'Preparing a summary' }];
const STEPS = {
  NOTICE_CHANGE: [AI], REVIEW_PATTERN: [AI, SUMMARY], ANALYSIS_READY: [AI], PATTERN_HEADS_UP: [['See my calendar', { calendar: true }], AI],
  FOLLOW_UP_EPISODE: [['It has stopped', { end: true }], ['Still there', { week: true }]], INCOMPLETE_RECORD: [['Add the end day', { periods: true }]],
  MILESTONE_EDUCATION: [['See the articles', { soon: 'Help and learn' }]], PERIODIC_SUMMARY: [SUMMARY], UPCOMING_EXPECTED: [['See my calendar', { calendar: true }]],
  DOCUMENT_REVIEW_PENDING: [['Check it', { soon: 'Checking a report' }]], MEDICATION_LIST_CHECK: [['Look at my list', { meds: true }]], GOAL_PROGRESS: [AI],
  APPOINTMENT_PREP: [['Prepare for it', { soon: 'Preparing for a visit' }], ['See my calendar', { calendar: true }]], MORE_NEEDED: [['Log something', { log: '' }]], ROUTINE_CHANGE: [['Log my sleep', { log: 'sleep' }]],
};
export const stepsOf = (item) => STEPS[item.kind] ?? [AI];

export const SUPPORT = { SYMPTOM: '/health/symptoms', APPOINTMENT: '/health/appointments', MEDICATION: '/health/medications', DOCUMENT: '/health/documents', CYCLE_RECORD: '/health/cycles', EVENT: '/health/events' };
const dayIn = (...values) => { for (const v of values) { const day = typeof v === 'string' ? v : v?.value; if (day) return day.length > 10 ? localDay(day) : day; } return null; };
/** One record behind an item, as a name and a line. */
export function supportOf(type, r) {
  const on = (day, before = '') => (day && day.length === 10 ? `${before}${say.date(day)}` : '');
  if (type === 'SYMPTOM') return { name: [r.termDisplay ?? r.name, r.severity?.toLowerCase().replace('_', ' ')].filter(Boolean).join(', '), text: on(dayIn(r.startedAt, r.startedOn), 'Since ') };
  if (type === 'APPOINTMENT') return { name: r.title || 'Your visit', text: [on(dayIn(r.day)), r.startTime && clock(r.startTime.slice(0, 5))].filter(Boolean).join(', ') };
  if (type === 'CYCLE_RECORD') return { name: 'Your period', text: on(dayIn(r.periodStart, r.periodStartOn, r.startedOn), 'Started on ') };
  if (type === 'MEDICATION') return { name: r.name, text: 'The newest medicine on your list' };
  return { name: r.title || r.name || r.originalFileName || 'Your record', text: on(dayIn(r.occurredAt, r.occurredOn, r.createdAt)) };
}

/** Why FEMME said so little: the latest reasons first, a few of them. */
export const quietReasons = (why) => [...(why?.reasons ?? [])].sort((a, b) => b.lastDay.localeCompare(a.lastDay) || b.times - a.times).slice(0, 5).map((r) => ({ code: r.code, sentence: r.sentence, text: r.times > 1 ? `${r.times} times, last on ${say.date(r.lastDay)}` : `On ${say.date(r.lastDay)}` }));
