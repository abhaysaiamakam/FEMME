/** The endometriosis space: where it hurts, whether that was in a period, what it stopped her doing and what she said after a medicine. Counts of what she logged; no score, no cause, and never proof that a medicine works. Pure: no calls and no clock. */
import { NAME, PART_OF, keysOf, listed, placeName } from './areas.js';
import { gap, many, say } from './calendar.js';
import { dayOf } from './log.js';
import { dayWord, placesIn } from './pcos.js';

export const PAIN = ['PELVIC_PAIN', 'CRAMPS'];
export const LENS = [{ name: 'All pain', lead: 'Pain', none: 'pain' }, { name: 'In your period', lead: 'Pain in your period', none: 'pain in a period', pos: 'DURING' }, { name: 'Other days', lead: 'Pain on other days', none: 'pain on other days', pos: 'OUTSIDE' }];
/** What it stopped her doing, the least first. The words on the button, and the words in a list. */
export const IMPACT = [['NONE', 'Nothing, I managed', 'Nothing'], ['SOME', 'Some things', 'Some things'], ['A_LOT', 'A lot', 'A lot'], ['STOPPED_ME', 'It stopped me', 'Everything']];
export const REPLY = [['HELPED', 'It helped'], ['HELPED_A_LITTLE', 'It helped a little'], ['DID_NOT_HELP', 'It did not help'], ['NOT_SURE', 'Not sure']];
export const PRIVATE = [['duringSex', 'During or after sex', 'with sex'], ['openingBowels', 'When opening your bowels', 'when opening the bowels'], ['passingUrine', 'When passing urine', 'when passing urine']];
const FEEL = { CRAMPING: 'cramping', STABBING: 'stabbing', DULL: 'dull ache', BURNING: 'burning', PRESSURE: 'pressure or heaviness' };
const WORD = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe', VERY_SEVERE: 'Very severe' }, RANK = { MILD: 1, MODERATE: 2, SEVERE: 3, VERY_SEVERE: 4 };
const low = (t) => t[0].toLowerCase() + t.slice(1), up = (t) => t[0].toUpperCase() + t.slice(1), kept = (r) => !r.duplicateOfId && r.verification !== 'REJECTED';

// ---- where a day stands
/** The periods she recorded, as first and last days. */
export const periodsOf = (history) => history.filter((c) => kept(c) && c.periodStart).map((c) => ({ start: c.periodStart.slice(0, 10), end: c.periodEnd?.slice(0, 10) ?? null }));
/** The server's own rule: "outside" is said only between a period that has an end and a later one. Anything else is not known. */
export function positionOf(day, periods) {
  if (periods.some((p) => p.start === day || (p.start < day && p.end && day <= p.end))) return 'DURING';
  const before = periods.filter((p) => p.start < day).sort((a, b) => b.start.localeCompare(a.start))[0];
  return before?.end && periods.some((p) => p.start > day) ? 'OUTSIDE' : 'UNKNOWN';
}

// ---- her pain, day by day
const place = (code) => { const keys = keysOf(code), name = placeName(code); return name ? { id: keys.length === 1 ? keys[0] : code, name, keys } : null; };
const placesIt = (e) => (e.painLocations?.length ? e.painLocations.map(place).filter(Boolean) : placesIn(e.bodyLocation).keys.map((k) => ({ id: k, name: NAME[k], keys: [k] })));
const force = (e) => (e.painScore ?? (RANK[e.severity] ?? 0) / 100); // a number she gave always comes before a word
/** Each day with pelvic pain or cramps, the newest first. Two entries on one day are one day: its strongest, its worst, every place. */
export function painDays(entries, details, periods, since, today) {
  const by = new Map();
  for (const e of entries) { const day = dayOf(e); if (PAIN.includes(e.termCode) && kept(e) && day && day >= since && day <= today) by.set(day, [...(by.get(day) ?? []), e]); }
  return [...by].map(([day, list]) => {
    list.sort((a, b) => force(b) - force(a));
    const top = list[0], told = list.map((e) => details.get(e.id)).filter(Boolean), impact = Math.max(-1, ...told.map((d) => IMPACT.findIndex(([k]) => k === d.dailyImpact))), spots = new Map(list.flatMap(placesIt).map((p) => [p.id, p]));
    return { day, entry: top, score: top.painScore ?? null, strength: strengthOf(top), impact: impact < 0 ? null : impact, places: [...spots.values()], pos: positionOf(day, periods), own: PRIVATE.map(([k]) => k).filter((k) => told.some((d) => d[k])) };
  }).sort((a, b) => b.day.localeCompare(a.day));
}
export const strengthOf = (e) => (e.painScore != null ? `${e.painScore} of 10` : WORD[e.severity] ?? '');
export const strongest = (days) => (days.length ? [...days].sort((a, b) => force(b.entry) - force(a.entry))[0].strength : '');
export const seen = (days, lens) => (LENS[lens].pos ? days.filter((d) => d.pos === LENS[lens].pos) : days);
export const whereWords = (d) => (d.places.length ? listed(d.places.map((p) => p.name)) : 'No place added');

// ---- on the body
export function spotsOf(days) {
  const at = new Map(), lit = new Map();
  for (const d of days) {
    for (const p of d.places) at.set(p.id, { ...p, n: (at.get(p.id)?.n ?? 0) + 1 });
    for (const k of new Set(d.places.flatMap((p) => p.keys))) lit.set(k, (lit.get(k) ?? 0) + 1);
  }
  const most = Math.max(1, ...lit.values());
  return { rows: [...at.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), count: Object.fromEntries(lit), glow: Object.fromEntries([...lit].map(([k, n]) => [k, 0.3 + (0.65 * n) / most])) };
}
export const partFor = (rows) => { const r = rows.find((x) => x.keys.length); return r ? PART_OF[r.keys[0]] : 'tummy'; };
export function leadOf(lens, days, rows, since, today) {
  const L = LENS[lens], from = `since ${say.month(since)}${since.slice(0, 4) === today.slice(0, 4) ? '' : ` ${since.slice(0, 4)}`}`;
  if (!days.length) return [`No ${L.none} logged ${from}`, lens ? 'Days that can’t be placed yet are not counted here.' : 'Log it when it comes. The places, the days and what it stops you doing collect here.'];
  const top = rows.filter((r) => r.n === rows[0].n);
  return [`${L.lead} on ${many(days.length, 'day')} ${from}`, !top.length ? 'You did not say where.' : top.length > 3 ? 'No one place stands out.' : `${days.length < 2 ? 'Where' : 'Most often'}: ${low(listed(top.map((r) => r.name)))}.`];
}

// ---- in her period, or on other days
export const LINES = 4, MOST = 7;
export function whenOf(days, cycles, stage) {
  const n = (p) => days.filter((d) => d.pos === p).length, unknown = days.filter((d) => d.pos === 'UNKNOWN'), open = cycles.find((c) => c.open), waits = open?.bleed && unknown.every((d) => d.day >= open.start), k = many(unknown.length, 'day');
  return {
    during: n('DURING'), outside: n('OUTSIDE'), missing: unknown.length > 0 && !waits,
    title: !cycles.length ? 'In your period, or on other days?' : stage === 'PREGNANT' ? 'Your cycles before pregnancy' : n('OUTSIDE') ? 'It hurts on other days too' : 'Pain and your period',
    wait: !unknown.length ? '' : !waits ? `${k} can’t be placed, because a period or its last day is not written down.` : open.paused ? `${k} after your last period can’t be placed.` : `${k} this cycle can’t be placed until your next period.`,
  };
}
/** The pain days inside one cycle, the first day first. */
export const inCycle = (c, days) => days.filter((d) => d.day >= c.start && d.day <= c.last).map((d) => ({ ...d, n: gap(c.start, d.day) + 1 })).reverse();
export const POS = { DURING: 'In your period', OUTSIDE: 'Not in a period', UNKNOWN: '' };

// ---- what it stopped
export function stopsOf(days) {
  const big = days.filter((d) => d.impact >= 2).length, said = days.filter((d) => d.impact !== null).length;
  return { title: !said ? 'What did it stop you doing?' : big ? `On ${many(big, 'day')} it stopped you doing a lot, or everything` : 'What it stopped you doing', rows: said ? [3, 2, 1, 0].map((k) => ({ k, name: IMPACT[k][2], n: days.filter((d) => d.impact === k).length })) : [], unsaid: days.filter((d) => d.impact === null) };
}

// ---- what she said after a medicine
/** Every dose by its id, with the medicine it belongs to. */
export const dosesBy = (meds) => new Map(meds.flatMap((m) => (m.doses ?? []).map((d) => [d.id, { id: d.id, name: m.name, day: dayOf({ startedAt: d.takenAt ?? d.scheduledFor }), taken: d.status === 'TAKEN', need: !d.scheduledFor && !d.scheduleId }])));
/** Her answers one by one, the newest first. They are never added up: that could read as proof that a medicine works. */
export function answersOf(entries, details, doses) {
  return entries.filter((e) => PAIN.includes(e.termCode) && kept(e)).flatMap((e) => (details.get(e.id)?.medicines ?? []).map((m) => ({ id: m.doseLogId, detail: details.get(e.id).id, response: m.response, day: doses.get(m.doseLogId)?.day ?? dayOf(e), name: doses.get(m.doseLogId)?.name ?? 'A medicine', said: REPLY.find(([k]) => k === m.response)?.[1] ?? 'You did not say' }))).filter((a) => a.day).sort((a, b) => b.day.localeCompare(a.day));
}
/** The newest dose taken when needed on a day with pain, within a week, that she has not spoken about. */
export function askAbout(days, answers, doses, today) {
  const told = new Set(answers.map((a) => a.id));
  for (const d of days) { if (gap(d.day, today) > 7) break; const dose = [...doses.values()].find((x) => x.taken && x.need && x.day === d.day && !told.has(x.id)); if (dose) return { ...dose, entry: d.entry }; }
  return null;
}

// ---- what else
const OTHER = [['Tiredness', ['FATIGUE']], ['Upset tummy', ['DIGESTIVE_UPSET']], ['Bladder symptoms', ['URINARY_SYMPTOMS']], ['Low or anxious mood', ['LOW_MOOD', 'ANXIETY']]];
export const othersOf = (entries, since, today) => OTHER.map(([name, codes]) => ({ name, n: new Set(entries.filter((e) => codes.includes(e.termCode) && kept(e) && dayOf(e) >= since && dayOf(e) <= today).map(dayOf)).size })).filter((o) => o.n);

// ---- logging the same again
export function lastPain(entries, today) {
  const mine = entries.filter((e) => PAIN.includes(e.termCode) && kept(e) && dayOf(e) && dayOf(e) <= today).sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || force(b) - force(a));
  return { today: mine.find((e) => dayOf(e) === today) ?? null, last: mine.find((e) => e.painLocations?.length || e.bodyLocation) ?? null };
}
export const sameBody = (e) => ({ name: e.name, termCode: e.termCode, ...(e.painLocations?.length ? { painLocations: e.painLocations } : {}), ...(e.bodyLocation ? { bodyLocation: e.bodyLocation } : {}), ...(e.painScore != null ? { painScore: e.painScore } : {}), ...(e.severity ? { severity: e.severity } : {}) });
export const lastWords = (e) => up(low(listed(placesIt(e).map((p) => p.name)) || e.bodyLocation || 'no place added'));

// ---- her summary
/** What belongs to one pain in the doctor's summary. The three private answers are in it only when she adds them. */
export function painMore(item, own, doses) {
  const d = item.painDetail, out = [{ DURING: 'In a period', OUTSIDE: 'Not in a period' }[item.period]];
  if (d) {
    out.push(d.feels?.length ? `Felt like ${d.feels.map((f) => FEEL[f] ?? low(f)).join(', ')}` : '', d.dailyImpact ? `Stopped her doing: ${low(IMPACT.find(([k]) => k === d.dailyImpact)[2])}` : '');
    for (const m of d.medicines ?? []) if (m.response) out.push(`After ${doses.get(m.doseLogId)?.name ?? 'a medicine'} she said: ${low(REPLY.find(([k]) => k === m.response)[1])}`);
    if (own) { const yes = PRIVATE.filter(([k]) => d[k]).map(([, , w]) => w); if (yes.length) out.push(`Pain ${yes.join(', ')}`); }
  }
  return out.filter(Boolean).join('. ');
}
export const PAPER = { said: 'Endometriosis', parts: { symptoms: ['Pain and how you felt', 'entry', 'entries'], medications: ['Medicines for endometriosis', 'medicine'], 'check-ins': ['Mood and tiredness', 'check-in'] } };
export const spanWords = (c, today) => `${up(dayWord(c.start, today))}${c.open ? '' : ` to ${dayWord(c.last, today)}`}`;
