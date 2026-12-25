// The weeks after a birth, from her own records. Counts and days only: never a word on whether it is normal.
import { gap, many, say } from './calendar.js';
import { shift } from './day.js';

export const sinceOf = (days) => { const w = Math.floor(days / 7), d = days % 7; return [w ? many(w, 'week') : '', d || !w ? many(d, 'day') : ''].filter(Boolean).join(' and '); };
export const WAYS = [['VAGINAL', 'Vaginal birth'], ['ASSISTED_VAGINAL', 'Vaginal, with help'], ['CAESAREAN', 'Caesarean']];
export const birthLine = (b) => [WAYS.find(([k]) => k === b.deliveryMode)?.[1] ?? 'The birth', b.gestationWeeksAtEnd ? `at ${b.gestationWeeksAtEnd} weeks` : '', `on ${say.date(b.endedOn)}`].filter(Boolean).join(' ');

const LEVEL = { SPOTTING: 0.16, LIGHT: 0.36, MEDIUM: 0.66, HEAVY: 1 };
export const FLOW = { SPOTTING: 'Spotting', LIGHT: 'Light', MEDIUM: 'Medium', HEAVY: 'Heavy' };
/** One bar for each day since the birth, at least three weeks and at most twelve; a day with nothing written has none. */
export function flowOf(bleeding, birthDay, today) {
  const last = Math.min(83, gap(birthDay, today)), n = Math.max(21, last + 1), by = new Map(bleeding.map((b) => [b.day, b.intensity]));
  const bars = Array.from({ length: n }, (_, i) => { const day = shift(birthDay, i), level = by.get(day); return { i, day, level: i <= last ? level ?? null : null, tall: LEVEL[level] ?? 0, ahead: i > last }; });
  const logged = bars.filter((b) => b.level), final = logged.at(-1) ?? null;
  return { bars, days: logged.length, last: final, weeks: Array.from({ length: Math.floor((n - 1) / 7) + 1 }, (_, w) => w * 7) };
}
/** Read aloud in place of the drawing: runs of the same level. */
export function flowWords(flow) {
  const runs = [];
  for (const b of flow.bars) { if (!b.level) continue; const r = runs.at(-1); if (r && r.level === b.level && r.to === b.i - 1) r.to = b.i; else runs.push({ level: b.level, from: b.i, to: b.i }); }
  return runs.length ? `Bleeding you wrote down. ${runs.map((r) => `${FLOW[r.level]} on day ${r.from + 1}${r.to > r.from ? ` to ${r.to + 1}` : ''}`).join(', ')}.` : 'No bleeding written down since the birth.';
}
/** What she wrote down since the birth, by name. */
export function noticed(symptoms) {
  const by = new Map();
  for (const s of symptoms) { const e = by.get(s.name) ?? { name: s.name, n: 0, last: '' }; e.n += 1; if ((s.day ?? '') > e.last) e.last = s.day; by.set(s.name, e); }
  return [...by.values()].sort((a, b) => b.n - a.n || (a.last < b.last ? 1 : -1));
}
/** Her last seven days of mood, oldest first: the last one she gave on each day. */
export function moodsOf(checkIns, today) {
  const by = new Map();
  for (const c of [...checkIns].reverse()) if (c.kind === 'MOOD') by.set(c.occurredOn?.value?.slice(0, 10) ?? (c.occurredAt ?? '').slice(0, 10), c.rating);
  return Array.from({ length: 7 }, (_, i) => { const day = shift(today, i - 6); return { day, mood: by.has(day) ? by.get(day) - 1 : null }; });
}
/** Signs named by FEMME's own texts for the weeks after a birth. They always come before anything she can log. */
export const CALL = ['Heavy bleeding, or bleeding that gets heavier again', 'A fever', 'Chest pain or trouble breathing', 'Strong pain in your belly or pelvis', 'A breast that is hard, red, hot or painful', 'Feeling very low or very anxious'];
export const HARM = 'If you have thoughts of harming yourself or your baby, call 112 or go to the nearest hospital now. Do not be alone.';
