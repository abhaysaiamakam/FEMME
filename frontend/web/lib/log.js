// The thinking behind Quick log. Pure: no calls and no clock of its own, and nothing is ever filled in for her.
const pad = (n) => String(n).padStart(2, '0');
export const localDay = (value) => { const d = new Date(value); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const back = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - n); return localDay(d); };
export const localTime = (day, time) => new Date(`${day}T${time}:00`);
export const clock = (value) => { const d = new Date(value), h = d.getHours(); return `${h % 12 || 12}:${pad(d.getMinutes())}${h < 12 ? ' am' : ' pm'}`; };

/** The day a record belongs to: her local day for a time, or the day she named. */
export const dayOf = (r) => {
  if (r.day) return r.day;
  const time = r.occurredAt ?? r.startedAt, on = r.occurredOn ?? r.startedOn;
  return time ? localDay(time) : on?.precision === 'DAY' ? on.value.slice(0, 10) : null;
};

/** When it happened, only as exactly as she said it: a time for "now", otherwise just the day. */
export const stamp = (word, day, exact, now) => (exact ? { [`${word}At`]: now.toISOString() } : { [`${word}On`]: { value: day, precision: 'DAY' } });

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUMBER = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const NOT = /\b(no|not|without|never|don['’]?t|didn['’]?t|haven['’]?t|isn['’]?t|stopped|gone)\b[^.,;]{0,24}$/;

/** Finds what she wrote about, using only FEMME's own symptom list and her own medicines. What is not found is not guessed. */
export function readWords(text, { terms, meds = [], today }) {
  const t = text.toLowerCase();
  const said = (words) => words.some((w) => { const m = new RegExp(`(^|[^a-z])${escape(w.toLowerCase())}(?![a-z])`).exec(t); return m && !NOT.test(t.slice(0, m.index + m[1].length)); });
  let found = terms.filter((x) => said([x.display, ...(x.synonyms ?? [])]));
  // "heavy period" is not also "spotting"; "sore breasts" is one thing: the longer name wins over a name inside it
  found = found.filter((x) => !found.some((y) => y !== x && y.display.length > x.display.length && y.display.toLowerCase().includes(x.display.toLowerCase())));
  const glasses = /(\d+|an?|one|two|three|four|five|six|seven|eight)\s+(?:more\s+)?glass(?:es)?(?:\s+of\s+(\w+))?/.exec(t);
  const water = glasses && (!glasses[2] || glasses[2] === 'water') && !NOT.test(t.slice(0, glasses.index)) ? Math.min(NUMBER[glasses[1]] ?? Number(glasses[1]), 12) : 0;
  const took = /\b(took|taken|had|have)\b/.test(t) ? meds.filter((m) => said([m.name])) : [];
  const strength = found.length !== 1 ? null : /very severe|unbearable|worst/.test(t) ? 'VERY_SEVERE' : /\bsevere\b/.test(t) ? 'SEVERE' : /\bmoderate\b/.test(t) ? 'MODERATE' : /\bmild\b|\bslight\b/.test(t) ? 'MILD' : null;
  const when = /\byesterday\b|\blast night\b/.test(t) ? { day: back(today, 1), label: 'Yesterday' } : /\b(since|this) (this )?morning\b|\bearlier\b/.test(t) ? { day: today, label: 'Earlier today' } : null;
  return { found, water, took, strength, when };
}

const DEFAULTS = {
  TRACKING: ['CRAMPS', 'HEADACHE', 'BLOATING', 'LOW_ENERGY', 'ACNE', 'BREAST_TENDERNESS'], PREGNANT: ['NAUSEA', 'FATIGUE', 'HEADACHE', 'PELVIC_PAIN', 'SLEEP_DISTURBANCE', 'HEAVY_BLEEDING'],
  POSTPARTUM: ['FATIGUE', 'LOW_MOOD', 'PELVIC_PAIN', 'BREAST_TENDERNESS', 'ANXIETY', 'FEVER'], MENOPAUSE: ['NIGHT_SWEATS', 'SLEEP_DISTURBANCE', 'LOW_MOOD', 'IRRITABILITY', 'VAGINAL_DRYNESS', 'HEADACHE'],
};
/** The symptoms offered first: the ones she logs most, then the ones her stage starts with. */
export function firstSymptoms(entries, stage, terms, since, max = 6) {
  const count = new Map();
  for (const e of entries) if (e.termCode && (dayOf(e) ?? '') >= since) count.set(e.termCode, (count.get(e.termCode) ?? 0) + 1);
  const hers = [...count].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).map(([code]) => code).slice(0, max - 2);
  const start = DEFAULTS[stage] ?? DEFAULTS[stage === 'PERIMENOPAUSE' ? 'MENOPAUSE' : 'TRACKING'];
  return [...new Set([...hers, ...start])].slice(0, max).map((code) => terms.find((t) => t.code === code)).filter(Boolean);
}

/** Dishes she has written more than once for this meal; an empty list when there are none. */
export function usualFoods(entries, meal) {
  const count = new Map();
  for (const e of entries) if (e.mealType === meal && e.description && e.description.length <= 30) { const k = e.description.toLowerCase(), c = count.get(k) ?? { label: e.description, n: 0 }; c.n += 1; count.set(k, c); }
  return [...count.values()].filter((c) => c.n > 1).sort((a, b) => b.n - a.n).slice(0, 5).map((c) => c.label);
}

// the sleep strip runs from 8 pm to noon in quarter hours
export const quarter = (value) => { const d = new Date(value); return Math.round((((d.getHours() * 60 + d.getMinutes() - 1200) % 1440) + 1440) % 1440 / 15); };
export const nightTime = (day, q) => { const d = new Date(`${back(day, 1)}T20:00:00`); d.setMinutes(d.getMinutes() + q * 15); return d; };
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** Her usual night, from at least three nights she logged. */
export function usualSleep(entries) {
  const nights = entries.filter((e) => e.startedAt && e.endedAt).map((e) => [quarter(e.startedAt), quarter(e.endedAt)]).filter(([a, b]) => a < b && b <= 64).slice(0, 14);
  return nights.length < 3 ? null : [middle(nights.map((n) => n[0])), middle(nights.map((n) => n[1]))];
}
export const nightOf = (entries, day) => entries.find((e) => e.endedAt && e.startedAt && localDay(e.endedAt) === day && new Date(e.endedAt).getHours() <= 14) ?? null;

/** Is this plan for a medicine due on this day? */
export const due = (s, day) => {
  const start = localDay(s.startsAt), week = ((new Date(`${day}T12:00:00`).getDay() + 6) % 7) + 1;
  if (!s.isActive || day < start || (s.endsAt && day > localDay(s.endsAt))) return false;
  const gone = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 864e5);
  if (s.frequencyType === 'ONCE') return gone === 0;
  if (s.frequencyType === 'WEEKLY' || s.frequencyType === 'SELECTED_DAYS') return s.daysOfWeek?.length ? s.daysOfWeek.includes(week) : gone % 7 === 0;
  if (s.frequencyType === 'EVERY_N_DAYS') return !!s.intervalDays && gone % s.intervalDays === 0;
  return s.frequencyType === 'DAILY';
};
/** One line for each time a medicine is due on a day, and one open line for a medicine without times. */
export function doseLines(med, day, now) {
  const slots = (med.schedules ?? []).filter((s) => due(s, day)).flatMap((s) => (s.timesOfDay ?? []).map((time) => ({ scheduleId: s.id, at: localTime(day, time) }))).filter((x) => x.at >= new Date(med.schedules.find((s) => s.id === x.scheduleId).startsAt)).sort((a, b) => a.at - b.at);
  const mine = (med.doses ?? []).filter((d) => localDay(d.takenAt ?? d.scheduledFor ?? d.recordedAt) === day || (d.scheduledFor && localDay(d.scheduledFor) === day));
  const loose = mine.filter((d) => !d.scheduledFor), lines = slots.map((x) => ({ med, ...x, later: x.at > now, dose: mine.find((d) => d.scheduledFor && +new Date(d.scheduledFor) === +x.at) ?? null }));
  for (const l of lines) if (!l.dose && loose.length) l.dose = loose.shift();
  if (lines.length) return lines;
  const rest = (med.schedules ?? []).some((s) => s.isActive && s.frequencyType !== 'AS_NEEDED' && !(s.endsAt && localDay(s.endsAt) < day));
  return [...loose.map((dose) => ({ med, dose })), ...(rest ? (loose.length ? [] : [{ med, dose: null, off: true }]) : [{ med, dose: null, again: loose.length > 0 }])];
}

/** A bleeding day never starts a period by itself, so she is asked when it is not already part of one. */
export function periodQuestion(cycles, day, intensity) {
  const last = [...cycles].filter((c) => c.periodStart <= day).sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0];
  if (cycles.some((c) => c.periodStart > day && c.periodStart <= back(day, -10))) return null; // a later period is already recorded, so this is left alone
  const gone = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const open = last && !last.periodEnd && gone(last.periodStart, day) < 10;
  // while one is running: asked on a light day, or offered when nothing was bled that day
  if (open) return day > last.periodStart && [null, undefined, 'SPOTTING', 'LIGHT'].includes(intensity) ? { ask: intensity ? 'end' : 'over', cycle: last } : null;
  if (!intensity || intensity === 'SPOTTING') return null;
  if (last?.periodEnd) return day <= last.periodEnd ? null : gone(last.periodEnd, day) <= 2 && gone(last.periodStart, day) < 10 ? { ask: 'longer', cycle: last } : { ask: 'start' };
  return { ask: 'start' };
}
export const cycleDay = (cycles, day) => { const s = cycles.map((c) => c.periodStart).filter((x) => x <= day).sort().at(-1); return s ? Math.round((Date.parse(day) - Date.parse(s)) / 864e5) + 1 : null; };
