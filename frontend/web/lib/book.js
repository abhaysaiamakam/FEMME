// Her pregnancy book: her words, photographs and moments, by week. Only she sees it.
import { say } from './calendar.js';

const DAY = 86_400_000, gap = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const month = (day) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${day}T00:00:00Z`));
/** `from` is the day her weeks are counted from; without it the book goes by month. */
export const weekIn = (day, from) => (from && day >= from ? Math.floor(gap(from, day) / 7) : null);
export const placeIn = (day, from) => { const w = weekIn(day, from); return w === null ? month(day) : `Week ${w}`; };

/** Everything in one list, newest first; on one day a moment leads, then pictures, then words. */
const RANK = { moment: 0, photo: 1, words: 2 };
export function pagesOf({ dates = [], words = [], photos = [], moments = [] }, from, only = '') {
  const text = new Map(words.map((w) => [w.id, w]));
  const all = [...dates.flatMap((d) => (text.has(d.id) ? [{ kind: 'words', id: d.id, day: d.date, it: text.get(d.id) }] : [])), ...photos.map((p) => ({ kind: 'photo', id: p.id, day: p.day, it: p })), ...moments.map((m) => ({ kind: 'moment', id: m.id, day: m.day, it: m }))].filter((x) => !only || x.kind === only);
  all.sort((a, b) => (a.day === b.day ? RANK[a.kind] - RANK[b.kind] || (a.id < b.id ? -1 : 1) : a.day < b.day ? 1 : -1));
  const out = [];
  for (const x of all) { const name = placeIn(x.day, from); if (out.at(-1)?.name !== name) out.push({ name, list: [] }); out.at(-1).list.push(x); }
  return out;
}
/** The first and the latest picture, when they are from different weeks: the same woman, some weeks apart. */
export function thenNow(photos, from) {
  if (photos.length < 2) return null;
  const s = [...photos].sort((a, b) => (a.day === b.day ? (a.createdAt < b.createdAt ? -1 : 1) : a.day < b.day ? -1 : 1)), a = s[0], b = s.at(-1);
  return gap(a.day, b.day) < 7 ? null : [a, b].map((p) => ({ ...p, name: placeIn(p.day, from) }));
}
export const MOMENTS = ['First scan', 'Heard the heartbeat', 'Told my family', 'Felt the first kicks', 'Baby shower', 'Chose a name'];
export const STARTS = ['What surprised me this week: ', 'Something I want to tell my baby: ', 'Who looked after me today: '];
/** Her words on a day: today carries the time, another day only the date. */
export const whenOf = (day, today) => (day === today ? { occurredAt: new Date().toISOString() } : { occurredOn: { value: day, precision: 'DAY' } });
/** The same entry again, for Undo. */
export const againOf = (w, day) => ({ content: w.content, ...(w.occurredAt ? { occurredAt: w.occurredAt } : { occurredOn: { value: day, precision: 'DAY' } }) });
export const altOf = (p, from) => `${p.caption || 'Your picture'}, ${placeIn(p.day, from).toLowerCase()}, ${say.date(p.day)}`;
export const LONG = 2000;
/** How large a picture is kept: the long side at most this many points. */
export const fit = (w, h) => { const k = Math.min(1, LONG / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };
