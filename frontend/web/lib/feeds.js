// Her feeding log. Her own record of what she gave: nothing here says a feed was enough, too much or too little.
import { many } from './calendar.js';
import { shift } from './day.js';
import { hour } from './visits.js';

const MIN = 60_000, two = (n) => String(n).padStart(2, '0');
export const SIDES = { LEFT: 'Left', RIGHT: 'Right', BOTH: 'Both sides' };
export const MILK = { EXPRESSED_MILK: 'Expressed milk', FORMULA: 'Formula' };
export const UNITS = { ML: 'ml', FL_OZ: 'fl oz' };
export const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const localTime = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const nameOf = (f) => (f.kind === 'BREAST' ? (f.side ? (f.side === 'BOTH' ? 'Both sides' : `${SIDES[f.side]} side`) : 'Breast') : MILK[f.kind]);
export const amountOf = (f) => (f.kind === 'BREAST' ? (f.durationMinutes ? `${f.durationMinutes} min` : '') : `${f.amount} ${UNITS[f.amountUnit] ?? ''}`.trim());
/** When it began, in this place; a feed without a time has none. */
export const startOf = (f) => (f.startTime ? +new Date(`${f.day}T${f.startTime}:00`) : null);
const order = (a, b) => (a.day === b.day ? (b.startTime ?? '').localeCompare(a.startTime ?? '') : a.day < b.day ? 1 : -1);
export const newest = (list) => [...list].sort(order);
/** The last one with a time that is not still to come. */
export const lastOf = (list, now) => newest(list).find((f) => f.startTime && startOf(f) <= now) ?? null;
export const lastSide = (list, now) => newest(list).find((f) => f.kind === 'BREAST' && f.side && f.side !== 'BOTH' && (startOf(f) ?? 0) <= now)?.side ?? null;
export function ago(ms) { const m = Math.max(0, Math.floor(ms / MIN)), h = Math.floor(m / 60); return m < 1 ? 'just now' : h >= 48 ? `${many(Math.floor(h / 24), 'day')} ago` : h ? `${h} hr${m % 60 ? ` ${m % 60} min` : ''} ago` : `${m} min ago`; }
/** Seven days, newest first, each feed at its place in the day. */
export const weekOf = (list, end) => Array.from({ length: 7 }, (_, i) => { const day = shift(end, -i), feeds = newest(list.filter((f) => f.day === day)); return { day, feeds, marks: feeds.filter((f) => f.startTime).map((f) => ({ id: f.id, x: (Number(f.startTime.slice(0, 2)) * 60 + Number(f.startTime.slice(3, 5))) / 14.4, shape: f.kind === 'BREAST' ? { LEFT: 'l', RIGHT: 'r' }[f.side] ?? 'b' : 'm', concern: f.concern })) }; });
/** A day added up by kind. Units are never mixed. */
export function sumOf(feeds) {
  const minutes = feeds.reduce((n, f) => n + (f.kind === 'BREAST' ? f.durationMinutes ?? 0 : 0), 0), milk = new Map();
  for (const f of feeds) if (f.kind !== 'BREAST') { const k = `${f.kind}|${f.amountUnit}`; milk.set(k, Math.round(((milk.get(k) ?? 0) + f.amount) * 10) / 10); }
  return [feeds.length ? many(feeds.length, 'feed') : 'No feeds written down', minutes ? `${minutes} min at the breast` : '', ...[...milk].map(([k, n]) => { const [kind, unit] = k.split('|'); return `${n} ${UNITS[unit]} ${MILK[kind].toLowerCase()}`; })].filter(Boolean).join(', ');
}
/** Her own last amounts, offered again; FEMME suggests none itself. */
export const hers = (list, unit) => [...new Set(newest(list).filter((f) => f.kind !== 'BREAST' && f.amountUnit === unit).map((f) => f.amount))].slice(0, 4);

// ---- the one that is on, kept on this device until it is saved
const NAME = 'femme-feeding';
const store = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };
let held;
const put = (next) => { held = next; try { if (next) store()?.setItem(NAME, JSON.stringify(next)); else store()?.removeItem(NAME); } catch { /* it is still kept while the app is open */ } return next; };
export function feeding(id) { if (held === undefined) { try { held = JSON.parse(store()?.getItem(NAME) ?? 'null'); } catch { held = null; } } return held && held.id === id && Array.isArray(held.parts) && held.parts.length ? held : null; }
export const begin = (id, side, now) => put({ id, parts: [{ side, from: now }] });
/** The other side, from now on. */
export const swap = (id, now) => { const f = feeding(id), p = f.parts.at(-1); return put({ ...f, parts: [...f.parts.slice(0, -1), { ...p, to: now }, { side: p.side === 'LEFT' ? 'RIGHT' : 'LEFT', from: now }] }); };
export const clear = () => put(null);
export const sideTime = (f, side, now) => f.parts.filter((p) => p.side === side).reduce((n, p) => n + (p.to ?? now) - p.from, 0);
/** What it becomes when she finishes: whole minutes, at least one, never more than the server takes. */
export function doneOf(f, now) { const from = f.parts[0].from, sides = new Set(f.parts.map((p) => p.side)); return { kind: 'BREAST', side: sides.size > 1 ? 'BOTH' : [...sides][0], minutes: String(Math.min(240, Math.max(1, Math.round((now - from) / MIN)))), day: localDay(from), time: localTime(from) }; }
export const long = (f, now) => now - f.parts[0].from > 90 * MIN;

export const formOf = (f) => ({ kind: f.kind, side: f.side ?? '', minutes: String(f.durationMinutes ?? ''), amount: String(f.amount ?? ''), unit: f.amountUnit ?? 'ML', day: f.day, time: f.startTime ?? '', concern: f.concern, note: f.note ?? '' });
export function wrongWith(f, today) {
  const m = Number(f.minutes), a = Number(f.amount);
  if (f.kind === 'BREAST' && f.minutes !== '' && !(Number.isInteger(m) && m >= 1 && m <= 240)) return 'Minutes go from 1 to 240.';
  if (f.kind !== 'BREAST' && !(a >= 0.1 && a <= 2000)) return 'Write how much it was.';
  if (!f.day) return 'Choose the day.';
  return f.day > today ? 'That day is still to come. Check the date.' : '';
}
export const bodyOf = (f) => ({ kind: f.kind, day: f.day, ...(f.time ? { startTime: f.time } : {}), ...(f.kind === 'BREAST' ? { ...(f.side ? { side: f.side } : {}), ...(f.minutes ? { durationMinutes: Number(f.minutes) } : {}) } : { amount: Math.round(Number(f.amount) * 10) / 10, amountUnit: f.unit }), ...(f.concern ? { concern: true } : {}), ...(f.note?.trim() ? { note: f.note.trim() } : {}) });
export const aloud = (f) => [nameOf(f), amountOf(f), hour(f.startTime)].filter(Boolean).join(', ');
