// Her copy of everything, and leaving for good. The rules (24 hours, seven days, the words to type) are the server's.
import { say } from './calendar.js';
import { dayOf } from './doctor.js';

export const PHRASE = 'DELETE MY ACCOUNT', DAYS = 7;
export const COPIES = [['ALL', 'Everything', 'Every record, your reports and pictures as you added them, chats, permissions and changes'], ['TIMELINE', 'My timeline', 'Your health history in order, for a spreadsheet'], ['MEDICATIONS', 'My medicines', 'Medicines, times and doses']];
export const copyName = (scope) => COPIES.find(([k]) => k === scope)?.[1] ?? 'A copy';
export const size = (n) => (n === null || n === undefined ? '' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const making = (x) => x.status === 'REQUESTED' || x.status === 'RUNNING';
const clock = (iso) => { const d = new Date(iso); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`; };
export function copyWords(x, now = new Date()) {
  if (making(x)) return 'Being put together. You can leave this page.';
  if (x.status === 'READY') { const same = dayOf(x.expiresAt) === dayOf(now.toISOString()); return `${size(x.sizeBytes)}. Here until ${same ? 'today' : say.date(dayOf(x.expiresAt))}, ${clock(x.expiresAt)}`; }
  if (x.status === 'FAILED') return 'This one could not be made. Nothing is lost. Please ask again.';
  return x.status === 'EXPIRED' ? 'Its time is over, so it was deleted.' : 'Deleted';
}
/** Those worth showing: being made, ready, or the newest one if it failed. */
export const shownCopies = (list) => list.filter((x, i) => making(x) || x.status === 'READY' || (i === 0 && x.status === 'FAILED'));

/** The seven days before anything is deleted. `null` when none is running. */
export function leavingOf(row, now = Date.now()) {
  if (!row || ['CANCELLED', 'COMPLETED'].includes(row.status)) return null;
  const left = Math.max(0, new Date(row.effectiveAt).getTime() - now), days = Math.min(DAYS, Math.ceil(left / 864e5));
  return { day: say.long(dayOf(row.effectiveAt)), time: clock(row.effectiveAt), days, gone: DAYS - days, stop: row.cancellable, words: days > 1 ? `${days} days left` : left ? 'Less than a day left' : 'This is happening now' };
}
export const phraseFits = (text) => text.trim().replace(/\s+/g, ' ').toUpperCase() === PHRASE;
