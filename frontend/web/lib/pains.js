// Timing contractions: one at a time, with what could not be sent yet kept until it is. Nothing here says that she can wait, or that labour has begun.
import { many } from './calendar.js';

const MIN = 60_000, HOUR = 60 * MIN;
/** How long one lasted, or how far apart two began: `52 sec`, `4 min 10 sec`, `1 hr 5 min`. */
export function short(seconds) {
  const s = Math.max(0, Math.round(seconds)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  if (h) return `${h} hr${m % 60 ? ` ${m % 60} min` : ''}`;
  return m ? `${m} min${s % 60 ? ` ${s % 60} sec` : ''}` : `${s} sec`;
}
export const aloud = (seconds) => { const s = Math.max(0, Math.round(seconds)), m = Math.floor(s / 60); return [m ? many(m, 'minute') : '', s % 60 || !m ? many(s % 60, 'second') : ''].filter(Boolean).join(' '); };

/** What is saved and what still waits to be sent, oldest first, each with how long it lasted and how long after the one before it began. */
export function rowsOf(saved, waiting = []) {
  const all = [...saved.map((r) => ({ id: r.id, from: Date.parse(r.startedAt), to: Date.parse(r.endedAt ?? r.startedAt) })), ...waiting.map((w) => ({ id: w.key, from: Date.parse(w.startedAt), to: Date.parse(w.endedAt), waiting: true, bad: w.bad }))].sort((a, b) => a.from - b.from);
  return all.map((r, i) => ({ ...r, lasted: (r.to - r.from) / 1000, apart: i ? (r.from - all[i - 1].from) / 1000 : null }));
}
/** The last hour only: an average over a whole day would hide that they are getting closer. */
export function lately(rows, now) {
  const near = rows.filter((r) => now - r.from <= HOUR), gaps = near.slice(1).map((r) => r.apart), mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
  return { count: near.length, apart: mean(gaps), lasted: mean(near.map((r) => r.lasted)) };
}

export const WINDOW = 30 * MIN;
/** Each one as a hill on the last half hour, ending now: later is further right, and a taller hill lasted longer. */
export function hills(rows, live, now, width = 350, height = 96) {
  const at = (t) => width - ((now - t) / WINDOW) * width;
  return [...rows, ...(live ? [{ id: 'now', from: live, to: now, lasted: (now - live) / 1000, live: true }] : [])].filter((r) => now - r.to < WINDOW).map((r) => {
    const mid = (at(r.from) + at(r.to)) / 2, half = Math.max(9, ((at(r.to) - at(r.from)) / 2) * 1.7), tall = height * Math.min(1, 0.3 + (r.lasted / 90) * 0.7), n = (v) => Math.round(v * 10) / 10;
    return { id: r.id, live: !!r.live, x: n(mid), d: `M${n(mid - half)} ${height}C${n(mid - half * 0.45)} ${height} ${n(mid - half * 0.4)} ${n(height - tall)} ${n(mid)} ${n(height - tall)}S${n(mid + half * 0.45)} ${height} ${n(mid + half)} ${height}Z` };
  });
}
/** She may have put the phone down without stopping it. */
export const forgot = (from, now) => now - from > 5 * MIN;
export const LASTED = [[30, '30 seconds'], [60, '1 minute'], [90, '1 and a half minutes'], [120, '2 minutes']];
export const bodyOf = (from, to) => ({ startedAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString() });

/** What to call about without timing first. The signs are the ones FEMME's pregnancy texts already name. */
export const firstCall = (weeks) => (weeks && weeks < 37
  ? { ask: 'Regular and painful, before 37 weeks?', body: 'If you have regular painful tightenings before 37 weeks, contact your midwife, doctor or maternity unit now. Do not wait until the next appointment, and do not rely on this app.' }
  : { ask: 'Waters broken, bleeding, or less movement?', body: 'If your waters break, you are bleeding, your baby is moving less than usual or you are in severe pain, contact your midwife, doctor or maternity unit now. Do not wait, and do not rely on this app.' });

// ---- the one that is on, and the ones not sent yet: kept for this visit only
const NAME = 'femme-timing';
let held;
const store = () => { try { return globalThis.sessionStorage; } catch { return null; } };
const put = (next) => { held = next; try { if (next && (next.from || next.queue.length)) store()?.setItem(NAME, JSON.stringify(next)); else store()?.removeItem(NAME); } catch { /* it is still kept while the app is open */ } return next; };
export function timing(pregnancyId) {
  if (held === undefined) { try { held = JSON.parse(store()?.getItem(NAME) ?? 'null'); } catch { held = null; } }
  return held && held.pregnancyId === pregnancyId && Array.isArray(held.queue) ? held : { pregnancyId, from: 0, queue: [] };
}
export const begin = (id, now) => put({ ...timing(id), from: now });
export const clear = (id) => put({ ...timing(id), from: 0 });
export const stop = (id, to, key) => { const t = timing(id); return put({ ...t, from: 0, queue: [...t.queue, { ...bodyOf(t.from, to), key }] }); };
export const sent = (id, key) => { const t = timing(id); return put({ ...t, queue: t.queue.filter((w) => w.key !== key) }); };
export const refused = (id, key, why) => { const t = timing(id); return put({ ...t, queue: t.queue.map((w) => (w.key === key ? { ...w, bad: why } : w)) }); };
