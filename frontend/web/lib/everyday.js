// Turns her own sleep, drink, food and activity records into what the Everyday screen shows. Pure: no calls and no clock of its own.
// Nothing is judged: no targets, no scores, no calories, and a day without records is only a day without records.
import { many, range, say } from './calendar.js';
import { shift } from './day.js';
import { back, clock, localDay } from './log.js';

export const GROUPS = [['GRAINS', 'Grains', '#f0c777'], ['PULSES', 'Pulses', '#d5823a'], ['VEGETABLES', 'Vegetables', '#7c9f55'], ['FRUIT', 'Fruit', '#e4605c'], ['DAIRY', 'Milk and dairy', '#fffaf0'], ['EGGS', 'Eggs', '#ffdc62'], ['MEAT', 'Meat', '#a4503d'], ['FISH', 'Fish', '#7aaeb5'], ['NUTS_AND_SEEDS', 'Nuts and seeds', '#ab7646'], ['OTHER', 'Something else', '#c9a9b6']];
export const DRINKS = [['WATER', 'Water', '#8fc6d6'], ['TEA', 'Tea', '#c98246'], ['COFFEE', 'Coffee', '#6d4029'], ['MILK_DRINK', 'Milk drink', '#fff3df'], ['JUICE', 'Juice', '#f5a13c'], ['SOFT_DRINK', 'Soft drink', '#b1545c'], ['OTHER', 'Other', '#d9b3c4']];
export const SIZES = [['cup', 'Cup', 150], ['glass', 'Glass', 250], ['bottle', 'Bottle', 500]];
export const MEALS = [['BREAKFAST', 'Breakfast'], ['LUNCH', 'Lunch'], ['SNACK', 'Snack'], ['DINNER', 'Dinner'], ['OTHER', 'Other']];
export const ACTS = [['WALKING', 'Walking'], ['YOGA', 'Yoga'], ['HOUSEHOLD_OR_WORK', 'Housework'], ['DANCING', 'Dancing'], ['STRENGTH', 'Strength'], ['RUNNING', 'Running'], ['CYCLING', 'Cycling'], ['SWIMMING', 'Swimming'], ['SPORT', 'Sport'], ['OTHER', 'Other']];
export const FEEL = [['LIGHT', 'Light'], ['MODERATE', 'Moderate'], ['VIGOROUS', 'Hard']];
export const REST = [['POOR', 'Poor'], ['FAIR', 'Fair'], ['GOOD', 'Good']];
export const LENSES = [['sleep', 'Sleep'], ['drink', 'Drinks'], ['food', 'Food'], ['move', 'Activity']];
/** The food groups she can pick for a meal. "Something else" stays only where it was already chosen. */
export const PICK = GROUPS.slice(0, 9);
const nameIn = (list, code) => list.find(([k]) => k === code)?.[1];
const upper = (t) => t[0].toUpperCase() + t.slice(1);
export const comma = (n) => n.toLocaleString('en-IN');
/** 6 h 30 min, 45 min. */
export const hm = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

// ---- days and times
const dayIn = (on) => (on?.precision === 'DAY' ? on.value.slice(0, 10) : null);
/** The day a record is shown on. Sleep belongs to the day she woke up. A month or an unknown day is on no day. */
export function dayOf(kind, r) {
  if (kind === 'sleep') { if (r.endedAt) return localDay(r.endedAt); if (dayIn(r.endedOn)) return dayIn(r.endedOn); if (r.startedAt) return localDay(+new Date(r.startedAt) + (r.durationMinutes ?? 0) * 6e4); return dayIn(r.startedOn); }
  return kind === 'move' ? (r.startedAt ? localDay(r.startedAt) : dayIn(r.startedOn)) : r.occurredAt ? localDay(r.occurredAt) : dayIn(r.occurredOn);
}
export const timeOf = (kind, r) => (kind === 'sleep' || kind === 'move' ? r.startedAt : r.occurredAt) ?? null;
/** Minutes from the start of a day; last night is below zero. */
export const minuteOf = (day, value) => { const d = new Date(value); return Math.round((Date.parse(`${localDay(d)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 6e4) + d.getHours() * 60 + d.getMinutes(); };
const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (value) => { const d = new Date(value); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fromMinute = (m) => { const n = ((m % 1440) + 1440) % 1440; return `${pad(Math.floor(n / 60))}:${pad(n % 60)}`; };
const toMinute = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const instant = (day, t) => new Date(`${day}T${t}:00`);
/** From two clock times to one sleep that ended on this day: falling asleep is the last such time before waking. */
export function sleepAt(day, a, b) {
  const y = toMinute(b), x = toMinute(a) < y ? toMinute(a) : toMinute(a) - 1440, start = instant(x < 0 ? back(day, 1) : day, a), end = instant(day, b);
  return { start, end, a: x, b: y, minutes: Math.round((end - start) / 6e4) };
}
export const slept = (r) => r.durationMinutes ?? (r.startedAt && r.endedAt ? Math.round((new Date(r.endedAt) - new Date(r.startedAt)) / 6e4) : 0);
export const overlaps = (list, start, end, id) => list.some((r) => r.id !== id && r.startedAt && r.endedAt && new Date(r.startedAt) < end && new Date(r.endedAt) > start);

const PER = { mL: 1, L: 1000, 'fl oz': 29.5735295625 };
/** How much a drink was in millilitres, or null for a unit this screen does not know. */
export const mlOf = (r) => (PER[r.unit] ? Number(r.amount) * PER[r.unit] : null);
const round = (n) => Math.round(n);

// ---- her records by day
export function byDay({ sleep = [], drink = [], food = [], move = [] }) {
  const out = new Map(), put = (kind, list) => list.forEach((r) => { const day = dayOf(kind, r); if (!day) return; if (!out.has(day)) out.set(day, { sleep: [], drink: [], food: [], move: [] }); out.get(day)[kind].push(r); });
  put('sleep', sleep); put('drink', drink); put('food', food); put('move', move);
  // the order of the day: by time, and one without a time after those with one, as written down
  for (const e of out.values()) for (const kind of Object.keys(e)) e[kind].sort((a, b) => (timeOf(kind, a) ? 0 : 1) - (timeOf(kind, b) ? 0 : 1) || String(timeOf(kind, a) ?? a.createdAt).localeCompare(String(timeOf(kind, b) ?? b.createdAt)));
  return out;
}
const NONE = { sleep: [], drink: [], food: [], move: [] };
export const entryOf = (book, day) => book.get(day) ?? NONE;
/** Records come newest first, a page at a time: enough once one that has a day is from before the first day wanted. */
export const enough = (kind, rows, cursor, from) => { if (!cursor) return true; const last = [...rows].reverse().map((r) => dayOf(kind, r)).find(Boolean); return !!last && last < from; };

const sum = (list, fn) => list.reduce((n, r) => n + (fn(r) ?? 0), 0);
/** What one day adds up to. */
export function totals(e) {
  const codes = new Set(e.food.flatMap((f) => f.categories ?? []));
  return { slept: sum(e.sleep, slept), ml: round(sum(e.drink, mlOf)), odd: e.drink.filter((d) => mlOf(d) === null).length, moved: sum(e.move, (m) => m.durationMinutes), steps: sum(e.move, (m) => m.steps), groups: GROUPS.filter(([k]) => codes.has(k)) };
}

/** The first line of a day, from what she logged. */
export function dayLead(e, isToday) {
  const t = totals(e), bits = [t.slept && `slept ${hm(t.slept)}`, t.moved ? `moved for ${hm(t.moved)}` : t.steps && `walked ${comma(t.steps)} steps`].filter(Boolean);
  if (bits.length) return `You ${bits.join(' and ')}`;
  if (e.sleep.length || e.drink.length || e.food.length || e.move.length) return isToday ? 'Your day so far' : 'What you logged';
  return isToday ? 'Your day starts here' : 'Nothing logged on this day';
}

// ---- the strip of sky: 9 pm the night before to midnight, 27 hours
const FROM = -180, SPAN = 1620;
export const across = (m) => (Math.min(SPAN, Math.max(0, m - FROM)) / SPAN) * 100;
/** Where the day's records sit on the strip. Only those with a time are placed; things close together share one mark with a count. */
export function skyOf(day, e, nowMinute) {
  const naps = e.sleep.filter((s) => s.startedAt && (s.endedAt || s.durationMinutes)).map((s) => { const a = minuteOf(day, s.startedAt), b = s.endedAt ? minuteOf(day, s.endedAt) : a + s.durationMinutes, x = across(a), w = across(b) - x; return { id: s.id, x, w, text: w > 14 ? hm(slept(s)).replace(/ min$/, '') : '', icon: w > 5 }; }).filter((n) => n.w > 0);
  const marks = [];
  for (const [kind, list] of [['drink', e.drink], ['food', e.food], ['move', e.move]]) {
    const row = [];
    for (const r of list) { const at = timeOf(kind, r); if (!at) continue; const x = across(minuteOf(day, at)), last = row.at(-1); if (last && x - last.from < 8) { last.n += 1; last.x = (last.from + x) / 2; } else row.push({ kind, id: r.id, from: x, x, n: 1 }); }
    marks.push(...row);
  }
  const t = nowMinute === null ? -1 : (nowMinute - 360) / 810, sun = t < 0 || t > 1 ? null : { x: 33.3 + 50 * t, y: (1 - t) ** 2 * 40 - 16 * t * (1 - t) + t * t * 40 };
  return { naps, marks: marks.map((m) => ({ ...m, x: Math.min(96, Math.max(4, m.x)) })), sun, now: nowMinute === null ? null : across(nowMinute) };
}
/** The strip in words. */
export function skyWords(e) {
  const timed = e.sleep.filter((s) => s.startedAt && s.endedAt), t = totals(e);
  return ['From 9 pm the night before to midnight.', timed.length ? `Asleep ${timed.map((s) => `${clock(s.startedAt)} to ${clock(s.endedAt)}`).join(', ')}.` : t.slept ? `${hm(t.slept)} of sleep.` : 'No sleep logged.', `${many(e.drink.length, 'drink')}, ${many(e.food.length, 'meal')}, ${t.moved ? `${hm(t.moved)} of activity` : e.move.length ? many(e.move.length, 'activity', 'activities') : 'no activity'}.`].join(' ');
}

// ---- one record in words
export const sleepWords = (r) => (r.startedAt && r.endedAt ? `${clock(r.startedAt)} to ${clock(r.endedAt)}` : slept(r) ? `${hm(slept(r))} of sleep` : 'Sleep');
export const drinkName = (r) => r.drink || nameIn(DRINKS, r.termCode) || 'Drink';
export const amountOf = (r) => (r.unit === 'mL' ? `${comma(Number(r.amount))} ml` : `${Number(r.amount)} ${r.unit}`);
export const colorOf = (r) => DRINKS.find(([k]) => k === r.termCode)?.[2] ?? DRINKS.at(-1)[2];
export const vesselOf = (ml) => (ml === null || (ml > 200 && ml <= 350) ? 'glass' : ml <= 200 ? 'cup' : 'bottle');
/** Her own word for it. */
export const actName = (r) => r.name || nameIn(ACTS, r.termCode) || 'Activity';
export const moveWords = (r) => [[actName(r), r.durationMinutes ? hm(r.durationMinutes) : r.steps ? `${comma(r.steps)} steps` : ''].filter(Boolean).join(', '), [nameIn(FEEL, r.effort), r.startedAt && clock(r.startedAt), r.durationMinutes && r.steps && `${comma(r.steps)} steps`].filter(Boolean).join(', ')];
export function drinkLine(e) {
  const t = totals(e), all = t.odd === e.drink.length ? '' : `, ${comma(t.ml)} ml${t.odd ? ' where you gave an amount in ml' : ' in all'}`;
  return `${many(e.drink.length, 'drink')}${all}. Tap one to change it.`;
}
/** Her night: the longest sleep that ended by two in the afternoon. */
export const nightOf = (list) => [...list].filter((s) => !s.endedAt || new Date(s.endedAt).getHours() < 14).sort((a, b) => slept(b) - slept(a))[0] ?? null;
/** The meal of this hour, only as the first choice on the sheet. */
export const mealAt = (h) => (h < 11 ? 'BREAKFAST' : h < 16 ? 'LUNCH' : h < 19 ? 'SNACK' : 'DINNER');

// ---- seven days to look back on
export const weekOf = (today, n) => range(shift(today, -7 * n - 6), shift(today, -7 * n));
export const weeksAgo = (today, day) => Math.max(0, Math.floor((Date.parse(today) - Date.parse(day)) / 864e5 / 7));
const litres = (ml) => `${(ml / 1000).toFixed(2).replace(/0$/, '')} L`;
const axisTime = (m) => { const h = (((m / 60) % 24) + 24) % 24; return `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`; };
const short = (m) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}` : ''}`;

export function weekView({ book, days, lens }) {
  const rows = days.map((day) => ({ day, e: entryOf(book, day), t: totals(entryOf(book, day)) })), d = (x) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(Date.parse(`${x}T00:00:00Z`));
  const base = (r, bars, label, said) => ({ day: r.day, name: d(r.day), date: Number(r.day.slice(8)), has: r.e[lens].length > 0, bars, label, said: `${say.long(r.day)}, ${said || 'nothing logged'}` });
  if (lens === 'food') {
    const used = GROUPS.filter(([k]) => rows.some((r) => r.t.groups.some(([g]) => g === k)));
    return { cols: rows.map((r) => base(r, [], '', '')), axis: [], grid: used.map(([k, name, color]) => ({ key: k, name, color, on: rows.map((r) => r.t.groups.some(([g]) => g === k)) })), plain: rows.map((r) => r.e.food.length > 0) };
  }
  if (lens === 'sleep') {
    const spans = rows.map((r) => r.e.sleep.filter((s) => s.startedAt && s.endedAt).map((s) => [minuteOf(r.day, s.startedAt), minuteOf(r.day, s.endedAt)])), all = spans.flat();
    const lo = Math.min(-180, ...all.map(([a]) => Math.floor(a / 180) * 180)), hi = Math.max(540, ...all.map(([, b]) => Math.ceil(b / 180) * 180)), y = (m) => ((m - lo) / (hi - lo)) * 100, step = hi - lo > 1080 ? 360 : 180;
    return { grid: null, axis: Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => ({ y: y(lo + i * step), name: axisTime(lo + i * step) })), cols: rows.map((r, i) => { const bars = spans[i].map(([a, b]) => ({ y: y(a), h: y(b) - y(a) })), end = Math.max(0, ...bars.map((b) => b.y + b.h)); return { ...base(r, bars, r.t.slept ? short(r.t.slept) : '', r.t.slept ? hm(r.t.slept) : r.e.sleep.length ? 'sleep logged without a length' : ''), at: bars.length ? (end > 88 ? { y: Math.min(...bars.map((b) => b.y)), up: true } : { y: end, up: false }) : { y: 50, up: false } }; }) };
  }
  const value = (r) => (lens === 'drink' ? r.t.ml : r.t.moved), unit = lens === 'drink' ? 1000 : 30, most = Math.max(2 * unit, Math.ceil(Math.max(...rows.map(value)) / unit) * unit), top = most / unit % 2 ? most + unit : most;
  const word = (v) => (lens === 'drink' ? (v ? `${v / 1000} L` : '0') : top > 240 ? (v ? `${Number((v / 60).toFixed(1))} h` : '0') : `${v}`);
  return { grid: null, axis: [0, 0.5, 1].map((n) => ({ y: n * 100, name: word(top * (1 - n)) })), cols: rows.map((r) => {
    const v = value(r), h = (v / top) * 100, steps = lens === 'move' && !v && r.t.steps, text = v ? (lens === 'drink' ? litres(v) : v >= 60 ? short(v) : `${v}`) : steps ? 'steps' : r.e[lens].length ? '✓' : '';
    return { ...base(r, v ? [{ y: 100 - h, h }] : [], text, v ? (lens === 'drink' ? `${comma(v)} ml` : hm(v)) : steps ? `${comma(r.t.steps)} steps` : r.e[lens].length ? 'logged, with no amount' : ''), at: { y: 100 - h, up: true } };
  }) };
}
/** What the week shows in two lines. It counts and adds up her own records and says nothing about what they mean. */
export function weekHead({ book, days, lens }) {
  const all = days.map((d) => entryOf(book, d)), got = all.filter((e) => e[lens].length), n = got.length, of = `${n} of 7 days`;
  if (!n) return [{ sleep: 'No sleep logged these days', drink: 'No drinks logged these days', food: 'No food logged these days', move: 'No activity logged these days' }[lens], 'Nothing is missing. You only see what you logged.'];
  if (lens === 'food') return [`Food on ${of}`, got.some((e) => totals(e).groups.length) ? 'Each dot is a food group you chose on that day.' : 'Choose what was in a meal and it shows here as a dot.'];
  if (lens === 'drink') { const ml = got.map((e) => totals(e)).reduce((a, t) => a + t.ml, 0); return [`Drinks on ${of}`, ml ? 'Everything you drank, in litres.' : 'No amounts in ml to draw.']; }
  if (lens === 'move') { const m = got.reduce((a, e) => a + totals(e).moved, 0); return [`Active on ${of}`, m ? `${hm(m)} in all. Each bar is ${Math.max(...got.map((e) => totals(e).moved)) >= 60 ? 'time' : 'minutes'}.` : 'You logged no minutes these days.']; }
  const timed = got.filter((e) => totals(e).slept), more = got.some((e) => e.sleep.length > 1), sub = got.some((e) => e.sleep.some((s) => s.startedAt && s.endedAt)) ? ' Each bar runs from when you fell asleep to when you woke.' : '';
  if (timed.length < 3) return [`Sleep on ${of}`, sub.trim() || 'You logged no times to draw.'];
  return [`${hm(round(timed.reduce((a, e) => a + totals(e).slept, 0) / timed.length))} a ${more ? 'day' : 'night'}, on average`, `Of the ${timed.length} ${more ? 'days' : 'nights'} you logged.${sub}`];
}
/** One day of the week in four lines. */
export function dayLines(e) {
  const t = totals(e), night = e.sleep.length === 1 ? nameIn(REST, e.sleep[0].quality)?.toLowerCase() : e.sleep.length ? `in ${e.sleep.length} stretches` : '', names = t.groups.map(([, n]) => n.toLowerCase());
  return [
    ['moon', e.sleep.length ? upper([t.slept ? hm(t.slept) : 'sleep logged', night].filter(Boolean).join(', ')) : 'No sleep logged'],
    ['cup', e.drink.length ? (t.ml ? `${comma(t.ml)} ml to drink` : many(e.drink.length, 'drink')) : 'No drinks logged'],
    ['bowl', e.food.length ? `${many(e.food.length, 'meal')}${names.length ? `: ${names.join(', ')}` : ''}` : 'No food logged'],
    ['walk', e.move.length ? (t.moved ? `${hm(t.moved)} of activity` : t.steps ? `${comma(t.steps)} steps` : 'Activity logged') : 'No activity logged'],
  ];
}
