// Every reminder she has, in one day: check-ins, medicines and days to log. Pure: no calls and no clock of its own.
import { aboutOf, clock, everyOf, localDay } from './followups.js';
import { isLive, planOf, planWords } from './meds.js';

const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const back = (t, by) => { const n = (mins(t) - by + 1440) % 1440; return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
/** Whether a time falls in her quiet hours, which may cross midnight. */
export const inQuiet = (t, q) => { if (!q?.enabled || q.start === q.end) return false; const n = mins(t), a = mins(q.start), b = mins(q.end); return a < b ? n >= a && n < b : n >= a || n < b; };
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7;

/** One row for each reminder, by the time it first comes. A medicine with several times is one row. */
export function rowsOf({ schedules, meds, days, conditions, quiet, prefs }, today, now) {
  const wd = weekday(today), out = [];
  for (const s of schedules) {
    const waits = inQuiet(s.timeOfDay, quiet);
    out.push({ key: `ask-${s.id}`, kind: 'ask', id: s.id, name: aboutOf(s, conditions).name, times: [s.timeOfDay], words: everyOf(s), on: s.enabled, today: !s.daysOfWeek.length || s.daysOfWeek.includes(wd), note: s.enabled && waits ? `Waits until your quiet hours end, ${clock(quiet.end)}` : '', item: s });
  }
  for (const m of meds) {
    const p = isLive(m) && planOf(m, now);
    if (!p || p.frequencyType === 'AS_NEEDED' || !p.timesOfDay?.length) continue;
    const set = m.set, lead = set.leadMinutes ?? 0, on = set.enabled && !set.paused && !prefs.pausedAll;
    out.push({ key: `med-${m.id}`, kind: 'med', id: m.id, name: m.name, times: [...p.timesOfDay].sort().map((t) => back(t, lead)), words: `${planWords(m, now)}${lead ? `. Comes ${lead === 60 ? '1 hour' : `${lead} min`} before` : ''}`, on, today: ['EVERY_N_DAYS', 'ONCE'].includes(p.frequencyType) ? (set.upcoming ?? []).some((u) => localDay(u.scheduledFor ?? u) === today) : !p.daysOfWeek?.length || p.daysOfWeek.includes(wd), note: set.enabled && prefs.pausedAll ? 'All medicine reminders are paused' : '', item: m });
  }
  for (const d of days) out.push({ key: `log-${d.id}`, kind: 'log', id: d.id, name: 'Days FEMME still needs', times: [d.timeOfDay], words: `At ${clock(d.timeOfDay)}, on the days a link still needs`, on: true, today: false, note: inQuiet(d.timeOfDay, quiet) ? `Waits until your quiet hours end, ${clock(quiet.end)}` : '', item: d });
  return out.sort((a, b) => a.times[0].localeCompare(b.times[0]) || a.name.localeCompare(b.name));
}

// ---- the day as a ring: noon at the top, midnight at the bottom
const turn = (t) => ((mins(t) - 720 + 1440) % 1440) / 1440 * 2 * Math.PI;
export const spot = (t, r = 112, c = 150) => { const a = turn(t); return [Number((c + r * Math.sin(a)).toFixed(1)), Number((c - r * Math.cos(a)).toFixed(1))]; };
/** The quiet part of the ring as one arc. */
export function arcOf(q, r = 112) {
  if (!q?.enabled || q.start === q.end) return '';
  const [x, y] = spot(q.start, r), [u, v] = spot(q.end, r), span = (mins(q.end) - mins(q.start) + 1440) % 1440;
  return `M${x} ${y}A${r} ${r} 0 ${span > 720 ? 1 : 0} 1 ${u} ${v}`;
}
/** Today's reminders as places on the ring; two at the same time sit side by side. */
export function dotsOf(rows) {
  const seen = new Map();
  return rows.filter((r) => r.on && r.today).flatMap((r) => r.times.map((t) => { const at = Math.floor(mins(t) / 40), n = seen.get(at) ?? 0; seen.set(at, n + 1); const [x, y] = spot(t, 112 - n * 25); return { key: `${r.key}-${t}`, kind: r.kind, x, y }; }));
}
/** What comes next today, or how many there are. */
export function nextUp(rows, hhmm) {
  const all = rows.filter((r) => r.on && r.today).flatMap((r) => r.times.map((t) => ({ t, name: r.name }))).sort((a, b) => a.t.localeCompare(b.t));
  return { total: all.length, next: all.find((x) => x.t > hhmm) ?? null };
}
export const setBody = ({ enabled, leadMinutes, paused, recordMissed, missedAfterHours }, more) => ({ enabled, leadMinutes, paused, recordMissed, missedAfterHours, ...more });
