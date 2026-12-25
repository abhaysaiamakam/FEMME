/** The migraine space: one attack at a time, how long each lasted, and her months side by side. Only headaches she marked herself. Counts of what she logged; no cause, no warning about medicines, no score. Pure: no calls and no clock. */
import { NAME, stem } from './areas.js';
import { gap, many, monthDays, monthOf, say, turn } from './calendar.js';
import { shift } from './day.js';
import { dayOf } from './log.js';
import { REPLY } from './endo.js';
import { dayWord } from './pcos.js';

export const AREAS = [['LEFT_SIDE', 'Left side'], ['RIGHT_SIDE', 'Right side'], ['BOTH_SIDES', 'Both sides'], ['FRONT', 'Forehead'], ['TEMPLE', 'Temple'], ['AROUND_EYE', 'Around the eye'], ['BACK', 'Back of the head'], ['FACE', 'Face'], ['NECK', 'Neck']];
export const WITH = [['lightSensitivity', 'Light hurts', 'Light hurt'], ['soundSensitivity', 'Sound hurts', 'Sound hurt'], ['nausea', 'Feeling sick', 'Felt sick']];
export const GUESS = [['POOR_SLEEP', 'Too little sleep'], ['STRESS', 'Stress'], ['PERIOD', 'My period'], ['MISSED_MEAL', 'Missed a meal'], ['TIREDNESS', 'Tiredness'], ['CAFFEINE', 'Caffeine'], ['ALCOHOL', 'Alcohol'], ['ANXIETY_OR_LOW_MOOD', 'Feeling anxious or low'], ['LITTLE_EXERCISE', 'Little exercise'], ['OTHER', 'Something else']];
export const SKY = [['HOT', 'Hot'], ['COLD', 'Cold'], ['HUMID', 'Humid'], ['DRY', 'Dry'], ['WINDY', 'Windy'], ['RAINY', 'Rainy'], ['STORMY', 'Stormy'], ['BRIGHT_SUN', 'Bright sun'], ['SUDDEN_CHANGE', 'Sudden change']];
/** From the draft pack (NHS migraine page). Not clinically reviewed; shown to everyone, never triggered by what she wrote. */
export const URGENT = ['It came on suddenly and is extremely painful', 'Trouble speaking or remembering things', 'Lost, blurred or double vision', 'Drowsy, confused, or a seizure', 'Weakness, or one side that won’t move', 'A very high temperature with a stiff neck or a rash', 'A recent head injury'];
export const SOON = ['It has lasted more than 3 days', 'You are pregnant or have just had a baby'];
const WORD = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe', VERY_SEVERE: 'Very severe' }, TALL = { MILD: 3, MODERATE: 5, SEVERE: 8, VERY_SEVERE: 10 };
const kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED', nameIn = (list, k) => list.find(([c]) => c === k)?.[1] ?? '', low = (t) => t[0].toLowerCase() + t.slice(1), and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
export const HOUR = 36e5, LONG = 72 * HOUR; // after three days she is asked when it ended, instead of being shown a running clock

// ---- one attack
/** What the page needs of each attack, the newest first. A time is used only when she gave one. */
export function attacksOf(episodes, now) {
  return episodes.filter((e) => e.headache && kept(e.headache)).map((e) => {
    const h = e.headache, start = h.startedAt ? Date.parse(h.startedAt) : null, end = h.endedAt ? Date.parse(h.endedAt) : null, over = end !== null || !!h.endedOn;
    return { id: e.id, day: dayOf(h), start, end, over, going: start !== null && !over && now >= start && now - start <= LONG, ms: start !== null && end !== null && end > start ? end - start : null, score: h.painScore ?? null, tall: h.painScore ?? TALL[h.severity] ?? null, strength: h.painScore != null ? `${h.painScore} of 10` : WORD[h.severity] ?? '', areas: e.headAreas ?? [], keys: keysOf(e), e, h };
  }).filter((a) => a.day).sort((a, b) => b.day.localeCompare(a.day) || (b.start ?? 0) - (a.start ?? 0));
}
/** "40 minutes", "3 h 20 min", "1 day 4 h": short enough to read with a headache. */
export function longWords(ms) {
  const m = Math.max(0, Math.round(ms / 6e4)), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (m < 60) return many(m, 'minute');
  if (d) return `${many(d, 'day')}${h % 24 ? ` ${h % 24} h` : ''}`;
  return m % 60 ? `${h} h ${m % 60} min` : many(h, 'hour');
}
export const clockOf = (ms) => { const d = new Date(ms), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
export const pad = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` }; };
export const lineOf = (a) => [a.strength, a.going ? 'Not over yet' : a.ms ? `Lasted ${longWords(a.ms)}` : ''].filter(Boolean).join('. ') || 'Nothing added yet';
/** What is wrong with the times she gave, or nothing. */
export function wrongTimes(start, end, now) {
  if (!Number.isFinite(start)) return 'Choose the day and time it started.';
  if (start > now) return 'It can’t start in the future.';
  if (end === null) return '';
  if (!Number.isFinite(end)) return 'Choose the day and the time it stopped, or leave both empty.';
  return end > now ? 'It can’t end in the future.' : end <= start ? 'It has to end after it started.' : '';
}

// ---- where, on the head
const SIDE = { LEFT_SIDE: 'L', RIGHT_SIDE: 'R' }, HEAD = { FRONT: ['hFore'], TEMPLE: ['hTem'], AROUND_EYE: ['hEye'], BACK: ['hBack', 'hBase'], FACE: ['hCheek', 'hJaw'], NECK: ['nSide', 'nBack', 'nFront'] }, ALL = Object.keys(NAME);
const CODES = Object.keys(HEAD);
/** The parts of the 3D head for one attack. "Left side" with "Temple" is the left temple, not both. */
export function keysOf(e) {
  const areas = e.headAreas ?? [], sides = [...new Set(areas.flatMap((a) => (a === 'BOTH_SIDES' ? ['L', 'R'] : SIDE[a] ?? [])))], exact = areas.filter((a) => CODES.includes(a));
  if (!exact.length) return sides.flatMap((s) => [`hSide${s}`, `hTem${s}`]);
  return exact.flatMap((a) => ALL.filter((k) => HEAD[a].includes(stem(k)) && (stem(k) === k || !sides.length || sides.includes(k.slice(-1)))));
}
export function headOf(list) {
  const lit = new Map(), rows = new Map();
  for (const a of list) { for (const k of new Set(a.keys)) lit.set(k, (lit.get(k) ?? 0) + 1); for (const c of a.areas) rows.set(c, (rows.get(c) ?? 0) + 1); }
  const most = Math.max(1, ...lit.values());
  return { rows: [...rows].map(([c, n]) => ({ id: c, name: nameIn(AREAS, c), n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), count: Object.fromEntries(lit), glow: Object.fromEntries([...lit].map(([k, n]) => [k, 0.3 + (0.65 * n) / most])) };
}
export const placeWords = (a) => and(a.areas.map((c, i) => (i ? low(nameIn(AREAS, c)) : nameIn(AREAS, c))));

// ---- months
export const ROWS = 4, MOST = 12;
export const sinceOf = (today, months) => turn(monthOf(today), 1 - months);
/** One line for each month, the newest first: her attacks by day, and her period days beside them. Nothing counts one against the other. */
export function monthsOf(attacks, periods, today, months) {
  return Array.from({ length: months }, (_, i) => {
    const first = turn(monthOf(today), -i), days = monthDays(first), last = days.at(-1), by = new Map();
    for (const a of attacks) if (a.day >= first && a.day <= last) by.set(a.day, [...(by.get(a.day) ?? []), a]);
    return { first, length: days.length, until: today < last ? gap(first, today) + 1 : days.length, days: [...by].map(([day, list]) => ({ n: gap(first, day) + 1, day, list, tall: Math.max(0, ...list.map((a) => a.tall ?? 0)) || null })).sort((a, b) => a.n - b.n), runs: periods.filter((p) => p.start <= last && (p.end ?? p.start) >= first && p.start <= today).map((p) => { const from = p.start < first ? 1 : gap(first, p.start) + 1, to = (p.end ?? p.start) > last ? days.length : gap(first, p.end ?? p.start) + 1; return [from, to]; }) };
  });
}
export const daysIn = (attacks, since, today) => new Set(attacks.filter((a) => a.day >= since && a.day <= today).map((a) => a.day)).size;
export function leadOf(attacks, since, today) {
  const n = daysIn(attacks, since, today), from = `since ${say.month(since)}${since.slice(0, 4) === today.slice(0, 4) ? '' : ` ${since.slice(0, 4)}`}`, here = daysIn(attacks, monthOf(today), today);
  if (!attacks.length) return ['No migraines logged yet', 'When one starts, tap once. FEMME keeps the time, so you can put the phone down.'];
  return [n ? `Migraine on ${many(n, 'day')} ${from}` : `No migraines logged ${from}`, here ? `${many(here, 'day')} so far this month.` : 'None logged this month.'];
}

// ---- what came with it, and what she thinks
export const withOf = (attacks) => WITH.map(([k, , name]) => ({ k, name, n: attacks.filter((a) => a.e[k] === true).length })).filter((w) => w.n);
/** Her own guesses, in the order she chose them most. They are never called a cause. */
export const guessesOf = (attacks) => GUESS.map(([k, name]) => ({ k, name, n: attacks.filter((a) => a.e.triggers?.includes(k)).length })).filter((g) => g.n).sort((a, b) => b.n - a.n);

// ---- medicines
export const answersOf = (attacks, doses) => attacks.flatMap((a) => a.e.medicines.map((m) => ({ id: m.id, dose: m.doseLogId, revision: m.revision, attack: a, response: m.response, day: doses.get(m.doseLogId)?.day ?? a.day, name: doses.get(m.doseLogId)?.name ?? 'A medicine', said: REPLY.find(([k]) => k === m.response)?.[1] ?? 'You did not say yet' })));
/** Tablets she can say she took: the ones she takes when needed come first. */
export const tabletsOf = (meds) => meds.filter((m) => m.status === 'ACTIVE').map((m) => ({ id: m.id, name: m.name, strength: m.strength ?? '', need: (m.derivedFrequency?.schedules ?? []).some((s) => s.frequencyType === 'AS_NEEDED') })).sort((a, b) => b.need - a.need || a.name.localeCompare(b.name)).slice(0, 8);

// ---- around one attack
const SLEPT = { POOR: 'poor', FAIR: 'fair', GOOD: 'good' };
/** Her own records of that day and the night before, side by side with the attack. Shown, never counted against it. */
export function aroundOf(items, day, periods) {
  const on = (type) => items.filter((i) => i.type === type && i.date?.precision === 'DAY' && i.date.value === day), out = [];
  // a night is kept under the day it began
  const night = items.find((i) => i.type === 'SLEEP' && i.date?.value?.slice(0, 10) === shift(day, -1)), mins = /(\d+) min/.exec(night?.summary ?? '')?.[1], good = SLEPT[/· ([A-Z_]+)/.exec(night?.summary ?? '')?.[1]];
  if (night) out.push(['Sleep the night before', [mins ? longWords(mins * 6e4) : '', good ?? ''].filter(Boolean).join(', ') || 'Logged']);
  const stress = on('CHECK_IN').find((i) => i.title === 'Stress');
  if (stress) out.push(['Stress that day', (WORD[stress.summary] ?? stress.summary).replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase())]);
  const ml = on('HYDRATION').reduce((n, i) => n + Number(/([\d.]+) mL/.exec(i.summary ?? '')?.[1] ?? 0), 0);
  if (ml) out.push(['Drinks logged', ml >= 1000 ? `${Number((ml / 1000).toFixed(1))} litres` : `${Math.round(ml)} mL`]);
  const food = on('FOOD').length;
  if (food) out.push(['Meals logged', String(food)]);
  const p = periods.find((x) => x.start <= day && day <= (x.end ?? x.start));
  if (p) out.push(['Your period', `Day ${gap(p.start, day) + 1}`]);
  return out;
}

// ---- headaches she has not marked
/** Headaches written in the log that are not in her migraines. FEMME never decides which ones are. */
export function unmarkedOf(entries, episodes, since, today) {
  const mine = new Set(episodes.map((e) => e.symptomEntryId));
  return entries.filter((e) => e.termCode === 'HEADACHE' && kept(e) && !mine.has(e.id) && dayOf(e) >= since && dayOf(e) <= today).sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
}
export const plainLine = (e) => (e.painScore != null ? `${e.painScore} of 10` : WORD[e.severity] ?? 'No strength added');

// ---- her summary
/** What belongs to one attack in the doctor's summary. */
export function attackMore(item, by, doses) {
  const m = item.migraineEpisode, a = by.get(item.provenance.sourceId);
  if (!m) return 'Not marked as a migraine';
  const out = [a?.ms ? `Lasted ${longWords(a.ms)}` : '', m.headAreas.length ? `Where: ${m.headAreas.map((c) => low(nameIn(AREAS, c))).join(', ')}` : ''], came = WITH.filter(([k]) => m[k]).map(([, , n]) => low(n));
  if (came.length) out.push(`With it: ${came.join(', ')}`);
  if (m.possibleTriggers.length) out.push(`She thinks these may have played a part: ${m.possibleTriggers.map((c) => low(nameIn(GUESS, c))).join(', ')}`);
  if (m.weather.length) out.push(`Weather: ${m.weather.map((c) => low(nameIn(SKY, c))).join(', ')}`);
  for (const d of m.medicines) out.push(`Took ${doses.get(d.doseLogId)?.name ?? 'a medicine'}${d.response ? `; she said: ${low(REPLY.find(([k]) => k === d.response)[1])}` : ''}`);
  return out.filter(Boolean).join('. ');
}
export const PAPER = { said: 'Migraine', parts: { symptoms: ['Migraines and headaches', 'entry', 'entries'], medications: ['Medicines for migraine', 'medicine'], 'check-ins': ['Stress', 'check-in'], hydration: ['Drinks', 'record'] } };
export const whenWords = (a, today) => `${dayWord(a.day, today).replace(/^./, (x) => x.toUpperCase())}${a.start ? `, ${clockOf(a.start)}` : ''}`;
