// Counting her baby’s movements: one count at a time, kept while she looks elsewhere in FEMME. Nothing here says a count is normal, low or high.
import { many } from './calendar.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const start = (pregnancyId, now) => ({ pregnancyId, from: now, at: [now] });
export const tap = (count, now) => ({ ...count, at: [...count.at, now] });
/** Taking back the only movement ends the count. */
export const takeBack = (count) => (count.at.length > 1 ? { ...count, at: count.at.slice(0, -1) } : null);
/** Where each movement falls on a ring of one hour; a second hour goes round again, a little further in. */
export function ringOf(count, now, size = 320) {
  const spot = (ms, r) => { const a = ((ms % HOUR) / HOUR) * 2 * Math.PI - Math.PI / 2; return { x: size / 2 + Math.cos(a) * r, y: size / 2 + Math.sin(a) * r }; };
  const R = (ms) => size * 0.462 - Math.min(2, Math.floor(ms / HOUR)) * size * 0.047;
  return { dots: count.at.map((t) => spot(t - count.from, R(t - count.from))), hand: spot(now - count.from, R(now - count.from)), part: ((now - count.from) % HOUR) / HOUR, hours: Math.floor((now - count.from) / HOUR) };
}
export function lasted(ms) {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'less than a minute' : m < 60 ? many(m, 'minute') : `${many(Math.floor(m / 60), 'hour')}${m % 60 ? ` ${many(m % 60, 'minute')}` : ''}`;
}
export const running = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, '0'); return s < 3600 ? `${Math.floor(s / 60)}:${p(s % 60)}` : `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
/** She may have put the phone away: then the last movement can be the end. A record can never be longer than a day. */
export const leftLong = (count, now) => now - count.at.at(-1) >= 10 * 60_000;
export const tooLong = (count, now) => now - count.from > DAY;
export const endOf = (count, now, atLast) => (atLast || tooLong(count, now) ? count.at.at(-1) : now);
export const bodyOf = (count, end, { worried, note }) => ({ startedAt: new Date(count.from).toISOString(), endedAt: new Date(end).toISOString(), movements: count.at.length, ...(worried ? { worried: true } : {}), ...(note?.trim() ? { note: note.trim() } : {}) });
/** The same entry again, for Undo. */
export const backOf = (s) => ({ startedAt: s.startedAt, endedAt: s.endedAt, movements: s.movements, ...(s.worried ? { worried: true } : {}), ...(s.note ? { note: s.note } : {}) });
const localDay = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
export const daysOfCounts = (list) => { const out = []; for (const s of list) { const day = localDay(s.startedAt); if (out.at(-1)?.day !== day) out.push({ day, list: [] }); out.at(-1).list.push(s); } return out; };
export const saidOf = (s) => (s.movements || !s.worried ? many(s.movements, 'movement') : 'You were worried');
export const spanOf = (s) => lasted(Date.parse(s.endedAt) - Date.parse(s.startedAt));
/** What the server says when it has no approved words, kept here so the urgent path is never silent without a connection. */
export const URGENT = { title: 'Worried about your baby’s movements', body: 'If you are worried about your baby’s movements, contact your midwife, doctor or maternity unit now. Do not wait until the next appointment and do not rely on this app.' };

// ---- one count, kept for this visit only
const NAME = 'femme-counting';
let held;
const store = () => { try { return globalThis.sessionStorage; } catch { return null; } };
export function counting(pregnancyId) {
  if (held === undefined) { try { held = JSON.parse(store()?.getItem(NAME) ?? 'null'); } catch { held = null; } }
  return held && held.pregnancyId === pregnancyId && Array.isArray(held.at) && held.at.length ? held : null;
}
export function keep(count) { held = count; try { if (count) store()?.setItem(NAME, JSON.stringify(count)); else store()?.removeItem(NAME); } catch { /* it is still kept while the app is open */ } }
