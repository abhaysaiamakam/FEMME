// Turns her own records into what Today shows. Pure: no calls, no clock, and nothing is ever made up to fill a gap.
import { ICON as I } from './icons.js';

const DAY = 864e5;
export const at = (day) => Date.parse(`${day}T00:00:00Z`);
export const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const shift = (day, n) => iso(at(day) + n * DAY);
const gap = (from, to) => Math.round((at(to) - at(from)) / DAY);
const show = (day, options) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(at(day)).replace(',', '');
const long = (day) => show(day, { weekday: 'long', day: 'numeric', month: 'long' });
const mid = (day) => show(day, { weekday: 'short', day: 'numeric', month: 'long' });
const short = (day) => show(day, { day: 'numeric', month: 'short' });
const span = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} and ${show(b, { day: 'numeric', month: 'long' })}` : `${show(a, { day: 'numeric', month: 'long' })} and ${show(b, { day: 'numeric', month: 'long' })}`).replace(/ (?=\w+$)/, '\u00a0');
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const hm = (minutes) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const upper = (text) => text[0].toUpperCase() + text.slice(1);

/** Everything a button on Today can lead to. */
export const ACTIONS = {
  'log-symptom': ['Log a symptom', 'Symptom', I.pulse], 'log-period': ['Log period', 'Period', I.drop], 'log-mood': ['Log mood', 'Mood', I.face], 'log-medication': ['Log medicine', 'Medicine', I.pillc],
  'log-sleep': ['Log sleep', 'Sleep', I.moon], 'log-pain': ['Log pain', 'Pain', I.pulse], 'log-food': ['Log food', 'Food', I.bowl], 'log-water': ['Log water', 'Water', I.cup], 'log-measurement': ['Log a reading', 'Reading', I.kick],
  'ask-ai': ['Ask FEMME', 'Ask FEMME', I.chat], 'speak-to-ai': ['Speak to FEMME', 'Speak', I.chat], 'upload-document': ['Add a report', 'Report', I.paper], 'add-lab': ['Add a lab result', 'Lab result', I.paper],
  movements: ['Count movements', 'Movements', I.kick], feed: ['Log a feed', 'Feed', I.bottle], flush: ['Log a hot flush', 'Hot flush', I.flame],
};
const TILES = ['log-symptom', 'log-period', 'log-pain', 'log-medication', 'log-sleep', 'log-mood', 'log-water', 'log-food', 'upload-document'];
const PHASE = { MENSTRUAL: 'You are in your period.', FOLLICULAR: 'You might be in your follicular phase.', OVULATORY: 'You might be near ovulation.', LUTEAL: 'You might be in your luteal phase.' };
const TRIMESTER = ['', 'First', 'Second', 'Third'];
const FLOW = { SPOTTING: 'spotting', LIGHT: 'light flow', MEDIUM: 'medium flow', HEAVY: 'heavy flow', VERY_HEAVY: 'very heavy flow' };

/** What she recorded on one calendar day, in a few plain words. */
function logged(entry) {
  const said = new Set();
  for (const r of entry?.recorded ?? []) {
    if (r.labelCode === 'RECORDED_SYMPTOM') said.add((r.termDisplay || 'symptom').toLowerCase());
    if (r.labelCode === 'RECORDED_CHECK_IN') said.add((r.checkInKind || 'check-in').toLowerCase());
    if (r.labelCode === 'RECORDED_OBSERVATION') said.add('cycle sign');
  }
  const all = [...said];
  return all.length > 2 ? `${all[0]} and ${all.length - 1} more` : all.join(' and ');
}
const bled = (entry) => (entry?.recorded ?? []).find((r) => r.labelCode === 'RECORDED_BLEEDING');
const recordedPeriod = (entry) => (entry?.recorded ?? []).some((r) => r.labelCode === 'RECORDED_PERIOD');
/** A period day: recorded as one, or bleeding in the first days after a start whose end is not recorded yet. Later bleeding, or spotting, is only bleeding. */
const inPeriod = (entry, n) => recordedPeriod(entry) || (n < 10 && !!bled(entry) && bled(entry).intensity !== 'SPOTTING');
const line = (day, rest) => (rest ? `${mid(day)}: ${rest}` : mid(day));

function cycleHero({ today, card, days, phase }) {
  const T = today.date, first = card.firstEstimate;
  const start = [...days.values()].filter((d) => d.date <= T && d.cycleDay?.periodStart).at(-1)?.cycleDay.periodStart;
  if (!start) return null;
  const band = [...days.values()].filter((d) => d.date > start && d.estimated.some((e) => e.type === 'NEXT_PERIOD')).map((d) => d.date);
  const on = card.nextPeriod?.estimatedOn;
  const window = card.nextPeriod ? { from: band[0] ?? on, to: band.at(-1) ?? on } : first?.window ?? null;
  const now = gap(start, T), far = Math.max(window ? gap(start, window.to) : 27, now);
  const cut = Math.max(0, Math.min(far - 44, now - 22)), last = Math.min(far, cut + 44); // a very long gap, or a wide estimate, shows only the days around today
  const fresh = !card.nextPeriod;
  const petals = Array.from({ length: last - cut + 1 }, (_, i) => {
    const n = i + cut, day = shift(start, n), entry = days.get(day), period = inPeriod(entry, n), maybe = !!window && day >= window.from && day <= window.to && n > now, notes = logged(entry);
    const flow = FLOW[bled(entry)?.intensity];
    return {
      k: n === now ? 'now' : period ? 'period' : maybe ? 'maybe' : n < now ? (fresh && !notes ? 'next' : 'past') : fresh ? 'bud' : 'next',
      open: n <= now ? 1 : maybe ? 0.88 : fresh ? 0.66 : 0.74, len: n > now && fresh && !maybe ? 0.62 : 1,
      top: `Day ${n + 1}${n === now ? ', today' : ''}`,
      sub: line(day, [period ? `period${flow ? `, ${flow}` : ''}` : flow ? (flow === 'spotting' ? flow : `bleeding, ${flow}`) : '', notes, maybe ? 'period may start' : ''].filter(Boolean).join(', ') || (n < now ? 'nothing logged' : '')),
    };
  });
  const bleeding = inPeriod(days.get(T), now);
  const guess = PHASE[days.get(T)?.phase?.label] ?? PHASE[phase?.today] ?? '';
  const basis = card.nextPeriod ? 'This is an estimate from what you logged, not a promise.' : window ? 'This is a guess from what you told FEMME, so please do not rely on it.' : '';
  let title = `You are on day ${now + 1} of your cycle`, sub = [guess, basis].filter(Boolean).join(' ');
  if (window && window.to < T) { title = 'Your period has not been logged yet'; sub = `It was estimated for around ${span(window.from, window.to)}. Log it when it starts, and FEMME will work out the next one.`; }
  else if (bleeding) { sub = window ? `Your next one may start between ${span(window.from, window.to)}. ${basis}` : first?.message ?? ''; title = `Day ${now + 1} of your period`; }
  else if (window && window.from <= T) title = 'Your period may start any day now';
  else if (window && card.nextPeriod) title = window.from === window.to ? `Your period may start around ${show(window.from, { day: 'numeric', month: 'long' })}` : `Your period may start between ${span(window.from, window.to)}`;
  else if (window) sub = `Your period may start between ${span(window.from, window.to)}. ${basis}`;
  else sub = first?.message ?? sub;
  return { petals, at: now - cut, unit: 'day', title, sub, alt: `A lotus with one petal for each day of this cycle. Day ${now + 1} is today.`, main: ['log-symptom', 'log-period'], order: ['mood', 'noticed', 'list'] };
}

function pregnancyHero({ card }) {
  const age = card.gestationalAge;
  if (!age || !card.estimatedDueDate) return null;
  const start = shift(card.estimatedDueDate, -280), now = age.weeks, total = Math.max(40, now + 1);
  const petals = Array.from({ length: total }, (_, i) => ({ k: i === now ? 'now' : i < now ? 'past' : 'bud', open: i <= now ? 1 : 0.74 - (i - now) * 0.012, len: i > now ? 0.74 - (i - now) * 0.01 : 1, top: `Week ${i + 1}${i === now ? ', this week' : ''}`, sub: `${short(shift(start, i * 7))} to ${short(shift(start, i * 7 + 6))}` }));
  return {
    petals, at: now, unit: 'week', title: age.days ? `${many(age.weeks, 'week')} and ${many(age.days, 'day')}` : many(age.weeks, 'week'),
    sub: `${TRIMESTER[card.trimester] ? `${TRIMESTER[card.trimester]} trimester. ` : ''}Your estimated due date is ${show(card.estimatedDueDate, { day: 'numeric', month: 'long', year: 'numeric' })}.`.replace(/(\d+) (\w+) (\d+)/, '$1\u00a0$2\u00a0$3'),
    alt: `A lotus with one petal for each week of pregnancy. ${now + 1} are open.`, main: now >= 20 ? ['movements', 'log-symptom'] : ['log-symptom', 'log-medication'], baby: true, order: ['list', 'mood', 'noticed'],
  };
}

/** The night an entry belongs to: one that began after midnight counts for the evening before. */
function nightOf(entry) {
  if (!entry.startedAt) return entry.startedOn?.precision === 'DAY' ? entry.startedOn.value : null;
  const began = new Date(entry.startedAt), local = new Date(began.getTime() - began.getTimezoneOffset() * 6e4);
  return shift(iso(local.getTime()), began.getHours() < 12 ? -1 : 0);
}

function nightsHero({ today, birth, sleep }) {
  const T = today.date, minutes = new Map();
  for (const entry of sleep ?? []) { const night = nightOf(entry); if (night && entry.durationMinutes) minutes.set(night, (minutes.get(night) ?? 0) + entry.durationMinutes); }
  const petals = Array.from({ length: 14 }, (_, i) => {
    const night = shift(T, i - 14), slept = minutes.get(night);
    return { k: i === 13 ? 'now' : slept ? 'past' : 'bud', open: slept ? 0.92 : 0.66, len: slept ? Math.min(1.05, 0.5 + slept / 660) : 0.6, top: slept ? `${hm(slept)} of sleep` : 'No sleep logged', sub: i === 13 ? 'Last night' : `Night before ${mid(shift(night, 1))}` };
  });
  const weeks = birth ? Math.floor(birth.daysSince / 7) : 0, rest = birth ? birth.daysSince % 7 : 0, slept = minutes.get(shift(T, -1));
  const since = birth ? `It is ${[weeks ? many(weeks, 'week') : '', rest || !weeks ? many(rest, 'day') : ''].filter(Boolean).join(' and ')} since the birth.` : '';
  return {
    petals, at: 13, unit: 'night', title: slept ? `${hm(slept).replace(/ /g, '\u00a0')} of sleep logged last night` : 'How did you sleep last night?', sub: [slept ? '' : 'Log it when you have a moment.', since].filter(Boolean).join(' '),
    alt: 'A lotus with one petal for each of the last 14 nights. Longer petals are longer sleep.', main: birth?.outcome === 'LIVE_BIRTH' ? ['feed', 'log-sleep'] : ['log-sleep', 'log-symptom'], order: ['mood', 'noticed', 'list'], moodTitle: 'And how are you, yourself?',
  };
}

function flushHero({ today, days }) {
  const T = today.date, counts = Array.from({ length: 28 }, (_, i) => (days.get(shift(T, i - 27))?.recorded ?? []).filter((r) => r.termCode === 'HOT_FLUSHES').length);
  const total = (from, to) => counts.slice(from, to).reduce((a, b) => a + b, 0), week = total(21, 28);
  const petals = counts.map((n, i) => ({ k: i === 27 ? 'now' : ['next', 'past', 'maybe', 'period'][Math.min(n, 3)], open: 0.8 + Math.min(n, 3) * 0.06, len: 0.84 + Math.min(n, 3) * 0.06, top: n ? many(n, 'hot flush', 'hot flushes') : 'No hot flushes logged', sub: i === 27 ? 'Today' : mid(shift(T, i - 27)) }));
  return { petals, at: 27, unit: 'day', title: week ? `${many(week, 'hot flush', 'hot flushes')} logged in 7 days` : 'No hot flushes logged in 7 days', sub: total(0, 28) ? `You logged ${total(14, 21)} in the 7 days before that.` : 'Tap here when one comes. After some weeks you can see how they change.', alt: 'A lotus with one petal for each of the last 28 days. Deeper petals had more hot flushes.', main: ['flush', 'log-sleep'], order: ['noticed', 'mood', 'list'], any: total(0, 28) > 0 };
}

/** For a woman whose stage has no picture of its own yet: the last two weeks of what she logged. */
function plainHero({ today, days, hint }) {
  const T = today.date;
  let active = 0;
  const petals = Array.from({ length: 14 }, (_, i) => {
    const day = shift(T, i - 13), entry = days.get(day), n = entry?.recorded.length ?? 0, period = recordedPeriod(entry), text = [period ? 'period' : bled(entry) ? 'bleeding' : '', logged(entry)].filter(Boolean).join(', ');
    if (n) active += 1;
    return { k: i === 13 ? 'now' : period ? 'period' : n ? 'past' : 'bud', open: n ? 1 : 0.66, len: n ? 1 : 0.68, top: i === 13 ? 'Today' : mid(day), sub: text ? upper(text) : 'Nothing logged' };
  });
  return { petals, at: 13, unit: 'day', title: active ? `You logged on ${active} of the last 14 days` : 'Your lotus opens as you log', sub: hint || (active ? 'Counting symptoms, moods, periods and cycle signs.' : 'One small thing a day is enough.'), alt: 'A lotus with one petal for each of the last 14 days. Open petals are days you logged something.', main: null, order: ['mood', 'noticed', 'list'] };
}

const STAGE_REASON = {
  TRACKING: ['Your cycle comes first', 'You told FEMME you are tracking your cycle.'], CONCEIVING: ['Your cycle comes first', 'You told FEMME you are trying to conceive.'],
  PREGNANT: ['Your pregnancy comes first', 'You confirmed this stage yourself. FEMME shows no period estimates now.'], POSTPARTUM: ['You come first', 'You confirmed this stage yourself. FEMME shows no period estimates now.'],
  MOTHERHOOD: ['You come first', 'You told FEMME you are in motherhood.'], PREGNANCY_ENDED: ['A quiet Today', 'FEMME keeps pregnancy and cycle estimates out of view.'],
  PERIMENOPAUSE: ['Your changes come first', 'You told FEMME you are in perimenopause.'], MENOPAUSE: ['Your changes come first', 'You told FEMME you are in menopause. FEMME shows no period estimates now.'],
};

function reasonsFor({ today, experience }) {
  const out = [], journeys = (experience?.journeys ?? []).map((j) => j.title);
  if (STAGE_REASON[today.stage]) out.push(STAGE_REASON[today.stage]);
  if (journeys.length) out.push(['What you chose is kept close', `${journeys.join('. ')}.`]);
  if (experience) out.push(experience.quickActions?.origin === 'DEFAULT' ? ['The buttons are the starting ones', 'You have not changed your quick actions.'] : ['The buttons are the ones you chose', 'You set your own quick actions.']);
  if (experience?.coldStart) out.push(['It changes with you', 'What you choose and confirm decides what comes first.']);
  out.push(['Nothing is hidden', 'Everything you logged stays in your records.']);
  return out;
}

function rowsFor({ today, card, experience }) {
  const rows = [], T = today.date;
  for (const visit of (card('coming-up')?.visits ?? []).slice(0, 2)) {
    const n = gap(T, visit.day);
    rows.push({ d: I.visit, a: `Your visit is ${n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`, b: long(visit.day), go: 'Prepare', visit: visit.id });
  }
  const review = card('to-review');
  if (review) rows.push({ d: I.paper, a: `${many(review.documents, 'report')} to check`, b: 'Confirm the values first', go: 'Check', docs: true });
  const steps = card('steps');
  if (steps) rows.push({ d: I.steps, a: `${steps.steps.toLocaleString('en-IN')} steps ${steps.day === shift(T, -1) ? 'yesterday' : `on ${short(steps.day)}`}`, b: 'Add them to your activity?', go: 'Add', steps: steps.day });
  let title = 'Coming up';
  const needed = card('cycle')?.firstEstimate?.periodDatesStillNeeded ?? 0;
  if (!rows.length && (needed || experience?.coldStart)) title = 'Good first steps';
  if (needed) rows.push({ d: I.drop, a: `${many(needed, needed === 4 ? 'period date' : 'more period date')} needed`, b: 'Then FEMME can use your own history', go: 'Add', periods: true });
  if (experience?.coldStart && !review) rows.push({ d: I.paper, a: 'Have a medical report?', b: 'Upload a PDF or a photo', go: 'Upload', docs: true });
  return { rows, title };
}

/** `data`: today (required), calendar, phase, overview, sleep, experience — any of the others may be null when it could not be read. */
export function buildDay(data) {
  const { today, calendar, phase, overview, sleep, experience } = data;
  const card = (key) => today.cards.find((c) => c.key === key)?.data ?? null;
  const days = new Map((calendar?.days ?? []).map((d) => [d.date, d]));
  const cycle = card('cycle'), pregnancy = card('pregnancy'), stage = today.stage;
  let hero = null;
  if (pregnancy) hero = pregnancyHero({ card: pregnancy });
  if (!hero && stage === 'POSTPARTUM') hero = nightsHero({ today, birth: overview?.birth, sleep });
  if (!hero && ['PERIMENOPAUSE', 'MENOPAUSE'].includes(stage)) { const flush = flushHero({ today, days }); if (flush.any || stage === 'MENOPAUSE' || !cycle) hero = flush; }
  if (!hero && cycle) hero = cycleHero({ today, card: cycle, days, phase });
  if (!hero) hero = plainHero({ today, days, hint: pregnancy ? 'Add your due date to see your weeks here.' : cycle?.firstEstimate?.message });
  // her own quick actions win over the ones this stage starts with
  const own = today.quickActions.filter((key) => ACTIONS[key]);
  const chosen = experience && experience.quickActions?.origin !== 'DEFAULT';
  const [go, go2] = chosen || !hero.main ? own : hero.main;
  const lead = [...new Set([...(hero.main ?? []), ...(chosen ? own : [])])].filter((key) => key.startsWith('log-') || !key.includes('-'));
  const tiles = [...new Set([...lead, ...TILES])].filter((key) => !(stage === 'PREGNANT' && key === 'log-period')).slice(0, 9);
  const { rows, title: listTitle } = rowsFor({ today, card, experience });
  const items = card('noticed')?.items ?? [];
  return { ...hero, date: long(today.date), go, go2, own: chosen ? own : [], tiles, rows, listTitle, note: items[0] ?? null, reasons: reasonsFor({ today, experience }), birthId: overview?.birth?.pregnancyId ?? null, feeding: overview?.birth?.outcome === 'LIVE_BIRTH', missing: today.unavailable.length > 0, layout: experience?.layout ?? null };
}
