/** What the Notifications screen says and does, worked out from what the server sent. Pure: nothing here talks to the server. */
import { say } from './calendar.js';
import { clock, localDay } from './followups.js';
import { ICON as I } from './icons.js';

export const BELL = 'M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20.500h4', LOCK = 'M6.500 11h11v9h-11zM8.500 11V8a3.500 3.500 0 0 1 7 0v3';
const STAR = 'M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800z';
const DAY = 864e5;
export const SIGN_IN = 'security.new-device';

const short = (text) => clock(text).replace(':00', '');
const at = (value) => { const d = new Date(value); return clock(`${d.getHours()}:${d.getMinutes()}`); };
const dayBefore = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) - n * DAY).toISOString().slice(0, 10);
/** "Today, 7:00 pm", "Yesterday, 2:00 pm", "Wednesday, 7:00 pm", "21 December, 10:00 am". */
export function whenOf(value, today) {
  const day = localDay(value);
  const name = day === today ? 'Today' : day === dayBefore(today, 1) ? 'Yesterday' : day < today && day > dayBefore(today, 7) ? say.long(day).split(/[ ,]/)[0] : say.date(day);
  return `${name}, ${at(value)}`;
}

/** In the app a notification counts once it is due and was not held back: the same rule as the number on the bell. */
export const shown = (n, now) => Date.parse(n.dueAt) <= now && n.deliveries.some((d) => d.channel === 'IN_APP' && d.status !== 'SUPPRESSED');
export const sorted = (list, now) => {
  const all = list.filter((n) => shown(n, now)).sort((a, b) => Date.parse(b.dueAt) - Date.parse(a.dueAt));
  return { fresh: all.filter((n) => !n.dismissedAt), old: all.filter((n) => n.dismissedAt) };
};

/**
 * One notification in FEMME's words. `go` is where its button leads: `follow` Follow-ups, `med` the medicines in Quick log,
 * `docs` a screen still to come, `mine` she says the sign-in was hers. `no` offers "No" beside it.
 */
export function noticeOf(n, today, now) {
  const when = whenOf(n.createdAt, today), late = now - Date.parse(n.dueAt) > DAY;
  const line = (n.message?.lines?.[0] ?? '').replace(/ \([A-Za-z_]+(?:\/[A-Za-z_+\-0-9]+)*\)/, '');
  switch (n.type) {
    case SIGN_IN: return { d: LOCK, a: 'New sign-in. Was this you?', b: `${when}, from a device FEMME hasn’t seen before.`, was: 'New sign-in', go: 'mine', word: 'Yes, it was me', no: true };
    case 'security.staff-access': return { d: LOCK, a: n.message?.title ?? 'FEMME staff accessed your records', b: `${when}. ${n.message?.lines?.[1] ?? ''}`.trim() };
    case 'checkin.due': return late ? { d: I.face, a: 'Your check-in was ready', b: 'That one has passed. The next will come by itself.', go: 'follow', word: 'Open follow-ups' } : { d: I.face, a: 'Your check-in is ready', b: 'One small question. It can wait, too.', was: 'Your check-in was ready', go: 'follow', word: 'Answer' };
    case 'checkin.tracking': return { d: I.cup, a: 'A reminder you set', b: late ? `It was for ${when}.` : 'Something you wanted to keep track of.', go: 'follow', word: 'Open' };
    case 'checkin.inactivity': return { d: BELL, a: 'Still want your reminders?', b: 'Keep, change or pause them. Nothing changes unless you change it.', go: 'follow', word: 'Choose' };
    case 'checkin.document-follow-up': return { d: I.paper, a: 'You asked about a document', b: 'You wanted FEMME to remind you.', go: 'docs', word: 'Open' };
    // the name is there only when she asked for it; the server's words carry it
    case 'reminder.medication.detail': return { d: I.pulse, a: 'A medicine reminder', b: `${line} Reminders can come late.`.trim(), go: 'med', word: 'Open' };
    case 'reminder.medication': return { d: I.pulse, a: 'A medicine reminder', b: `You set it for ${when}. Reminders can come late.`, go: 'med', word: 'Open' };
    case 'proactive.observation': return { d: STAR, a: 'FEMME noticed something', b: 'Open it to see what, and why.', go: 'follow', word: 'See it' };
    case 'proactive.digest': return { d: STAR, a: 'FEMME noticed a few things', b: 'Open it to see what, and why.', go: 'follow', word: 'See them' };
    default: return { d: BELL, a: n.message?.title ?? 'A message from FEMME', b: line };
  }
}

// ---- when FEMME may reach her
const hours = (text) => { const [h, m] = text.split(':').map(Number); return h + m / 60; };
const pct = (h) => `${(h / 24 * 100).toFixed(2)}%`;
export const quietWords = (q) => (q.enabled ? `Quiet from ${short(q.start)} to ${short(q.end)}` : 'Quiet hours are off');
/** The dark parts of a day drawn from midnight to midnight; quiet hours that cross midnight are two of them. */
export function bandsOf(q) {
  const a = hours(q.start), b = hours(q.end);
  return (!q.enabled || a === b ? [] : a > b ? [[0, b], [a, 24]] : [[a, b]]).filter(([x, y]) => y > x).map(([x, y]) => ({ left: pct(x), width: pct(y - x) }));
}
/** What arrived today, as places on that day. */
export const marksOf = (list, today, now) => [...new Set(list.filter((n) => shown(n, now) && localDay(n.dueAt) === today).map((n) => { const d = new Date(n.dueAt); return pct(d.getHours() + d.getMinutes() / 60); }))];
export const AMOUNTS = [[1, 'One'], [3, 'Three'], [5, 'Five'], [10, 'Ten']];
export const amountsWith = (now) => (AMOUNTS.some(([n]) => n === now) ? AMOUNTS : [...AMOUNTS, [now, String(now)]].sort((a, b) => a[0] - b[0]));

export const KINDS = [
  ['REMINDERS', 'Reminders', 'Check-ins, medicines and things you asked for'],
  ['HEALTH_INSIGHTS', 'What FEMME notices', 'Only if you turned that on'],
  ['PRODUCT_UPDATES', 'News about FEMME', 'New features. Rare.'],
];
export const CHOICES = [['ON', 'On', ''], ['DAY', 'Quiet until tomorrow', 'They start again by themselves'], ['WEEK', 'Quiet for a week', 'They start again by themselves'], ['OFF', 'Off', 'Until you turn them on']];

const channel = (prefs, category, name) => !!prefs?.find((p) => p.category === category && p.channel === name)?.enabled;
/** How one kind stands: `is` one of the choices, or `LATER` when a pause of another length is running. */
export function kindOf(category, settings, prefs, now) {
  const control = settings.categories.find((c) => c.category === category), inApp = channel(prefs, category, 'IN_APP'), mail = channel(prefs, category, 'EMAIL');
  const until = control?.snoozedUntil && Date.parse(control.snoozedUntil) > now ? control.snoozedUntil : null;
  if (control?.paused || (!inApp && !mail)) return { is: 'OFF', mail, inApp, words: 'Off' };
  if (!until) return { is: 'ON', mail, inApp, words: mail ? 'On, also by email' : 'On' };
  const today = localDay(now), day = localDay(until), left = Math.round((Date.parse(day) - Date.parse(today)) / DAY);
  return { is: left <= 1 ? 'DAY' : left === 7 ? 'WEEK' : 'LATER', mail, inApp, words: left <= 1 ? 'Quiet until tomorrow' : `Quiet until ${say.date(day)}` };
}
/** A pause ends in the morning, not at midnight. */
export function pauseUntil(choice, now) { const d = new Date(now); d.setDate(d.getDate() + (choice === 'WEEK' ? 7 : 1)); d.setHours(8, 0, 0, 0); return d.toISOString(); }
export const controlFor = (choice, now) => (choice === 'OFF' ? { paused: true, snoozedUntil: null } : { paused: false, snoozedUntil: choice === 'ON' ? null : pauseUntil(choice, now) });

/** Quiet hours follow the time zone kept with her account. True when this phone's clock says something else. */
export function otherClock(timeZone, now) {
  if (!timeZone) return false;
  try {
    const read = (zone) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(now);
    return read(timeZone) !== read(undefined);
  } catch { return false; }
}
