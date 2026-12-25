/** The body map: what each map asks, what a tap becomes in her record, and her places counted over time. Pure: no calls and no clock of its own; nothing is filled in for her and no cause is ever named. */
import { CODE, NAME, PART_OF, brief, keysOf, placeName, stem } from './areas.js';
import { gap, many, say } from './calendar.js';
import { shift } from './day.js';
import { dayOf } from './log.js';

const pain = ['Cramping', 'Stabbing', 'Dull ache', 'Burning', 'Pressure or heaviness'];
export const MOST = 10; // places in one entry, as the record allows
/**
 * One body, a different map for each condition. A kind is [name, what it can be like, and what it is in her record]: a term of
 * the symptom list, or null for a plain name. `hurts` kinds take a number and keep exact places; the others say how much.
 */
const kind = (name, feels, more = {}) => ({ name, feels, term: null, hurts: false, ...more });
const PAIN = kind('Pain', pain, { hurts: true });
export const MAPS = {
  any: { t: 'Symptoms', ask: 'Where does it hurt?', kinds: [PAIN] },
  head: { t: 'Headache', about: 'Temples, eyes, back of the head', ask: 'Where is the headache?', part: 'head', kinds: [kind('Headache', ['Throbbing', 'Pressing', 'Stabbing', 'Tight', 'Dull ache'], { hurts: true, term: 'HEADACHE' })], also: ['Anything with it?', ['Light hurts', 'Sound hurts', 'Nausea']], module: 'migraine' },
  endo: { t: 'Pelvic pain', about: 'Tummy, groin, back and inside', ask: 'Where is the pain?', part: 'tummy', inside: ['VAGINA', 'BLADDER', 'RECTUM'], kinds: [kind('Pelvic pain', pain, { hurts: true, term: 'PELVIC_PAIN' })], also: ['Does it hurt more with any of these?', ['Sex', 'Opening bowels', 'Passing urine']], jump: ['tummy', 'back', 'legL', 'legR'], module: 'endometriosis' },
  adeno: { t: 'Cramps and heaviness', about: 'Lower tummy, deep in the pelvis, back', ask: 'Where do you feel it?', part: 'tummy', inside: ['PELVIS', 'VAGINA'], kinds: [kind('Cramps', pain, { hurts: true, term: 'CRAMPS' }), kind('Bloating', null, { term: 'BLOATING' })], jump: ['tummy', 'back', 'legL', 'legR'], module: 'adenomyosis' },
  pcos: { t: 'Skin and hair', about: 'Spots, extra hair, thinning hair', ask: 'Where do you see it?', part: 'head', kinds: [kind('Spots', ['Sore', 'Under the skin', 'Leaves marks'], { term: 'ACNE' }), kind('Extra hair', ['Fine', 'Dark and thick'], { term: 'HAIR_GROWTH' }), kind('Thinning hair', ['Wider parting', 'More on the brush'], { term: 'HAIR_LOSS' })], jump: ['head', 'chest', 'tummy', 'back', 'armL', 'armR', 'legL', 'legR'], module: 'pcos' },
  thyroid: { t: 'Neck and thyroid', about: 'Neck, dry skin, hair, weak muscles', ask: 'What have you noticed?', part: 'head', cam: { at: [0, 5.55, 0.4], zoom: 5.2, rot: 0, tilt: -0.12 }, kinds: [kind('Swelling or lump', ['Hard to swallow', 'Feels tight', 'Hoarse voice']), kind('Dry skin', null), kind('Thinning hair', null, { term: 'HAIR_LOSS' }), kind('Weak muscles', null)], jump: ['head', 'armL', 'armR', 'legL', 'legR'], module: 'thyroid' },
  meno: { t: 'Hot flush', about: 'Where the heat is, and sore joints', ask: 'Where do you feel the heat?', part: '', cam: { at: [0, 4.6, 0.3], zoom: 2, rot: 0.2, tilt: 0 }, heat: true, kinds: [kind('Hot flush', ['Sweating', 'Heart beating fast', 'Chills after'], { term: 'HOT_FLUSHES' }), kind('Joint pain', ['Stiff', 'Aching'], { hurts: true, named: true })], also: ['How long did it last?', ['Under 1 minute', '1 to 5 minutes', 'Longer']], jump: ['head', 'chest', 'back', 'armL', 'armR', 'legL', 'legR'], module: 'menopause' },
  pmdd: { t: 'Before my period', about: 'Breasts, tummy, head and joints', ask: 'Where do you feel it?', part: 'chest', kinds: [kind('Soreness', ['Tender', 'Swollen', 'Heavy'], { hurts: true }), kind('Bloating', null, { term: 'BLOATING' }), kind('Headache', null, { hurts: true, term: 'HEADACHE' }), kind('Joint pain', null, { hurts: true, named: true })], jump: ['chest', 'tummy', 'head', 'back', 'armL', 'armR', 'legL', 'legR'], module: 'pmdd' },
  preg: { t: 'Pregnancy symptoms', about: 'Pain, swelling and itching', ask: 'Where do you feel it?', bump: 1, kinds: [PAIN, kind('Swelling', ['Came on slowly', 'Came on suddenly']), kind('Itching', ['With a rash', 'No rash'])], jump: ['tummy', 'back', 'head', 'armL', 'armR', 'legL', 'legR'] },
  post: { t: 'After the birth', about: 'Stitches, scar, tummy and breasts', ask: 'Where are you sore?', bump: 0.35, inside: ['STITCHES', 'CAESAREAN_SCAR', 'VAGINA', 'RECTUM'], kinds: [kind('Soreness', ['Tender', 'Burning', 'Pulling', 'Throbbing'], { hurts: true }), kind('Swelling', null)], jump: ['tummy', 'chest', 'back', 'legL', 'legR'] },
};
export const AMOUNT = [['MILD', 'A little', 'Warm'], ['MODERATE', 'Some', 'Hot'], ['SEVERE', 'A lot', 'Very hot']];
export const ORDER = ['head', 'chest', 'tummy', 'back', 'armL', 'armR', 'legL', 'legR'];
export const SHORT = { head: 'Head and neck', chest: 'Chest and breasts', tummy: 'Tummy and pelvis', back: 'Back', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };
/** Several places at once, for the ways people often describe them. */
export const QUICK = {
  heat: [['Face and neck', ['hCheekL', 'hCheekR', 'hFore', 'nFront']], ['Chest and upwards', ['hCheekL', 'hCheekR', 'hFore', 'nFront', 'cColL', 'cColR', 'cMid']], ['Back', ['kUp', 'kBlaL', 'kBlaR', 'kMid']], ['Hands', ['aPalL', 'aPalR']]],
  head: [['Left side', ['hTemL', 'hSideL', 'hForeL']], ['Right side', ['hTemR', 'hSideR', 'hForeR']], ['Behind the eyes', ['hEyeL', 'hEyeR']], ['Like a tight band', ['hFore', 'hForeL', 'hForeR', 'hTemL', 'hTemR', 'hSideL', 'hSideR', 'hBack']]],
  tummy: [['Whole lower tummy', ['pLow', 'pLowL', 'pLowR']], ['Whole tummy', ['tUp', 'tUpL', 'tUpR', 'tNav', 'tMidL', 'tMidR', 'pLow', 'pLowL', 'pLowR']]],
  chest: [['Both breasts', ['bCenL', 'bUOL', 'bUIL', 'bLOL', 'bLIL', 'bCenR', 'bUOR', 'bUIR', 'bLOR', 'bLIR']]], back: [['Whole lower back', ['kLow', 'kLowL', 'kLowR']]],
};
/** Things with no one place, named as the symptom list names them. */
const plain = (display, code = null) => ({ code, display });
const FEEL = { nausea: plain('Nausea', 'NAUSEA'), tired: plain('Fatigue', 'FATIGUE'), bloat: plain('Bloating', 'BLOATING'), low: plain('Low mood', 'LOW_MOOD'), dizzy: plain('Dizziness'), flush: plain('Hot flushes', 'HOT_FLUSHES'), sweat: plain('Night sweats', 'NIGHT_SWEATS'), sleep: plain('Disturbed sleep', 'SLEEP_DISTURBANCE'), burn: plain('Heartburn'), fever: plain('Fever', 'FEVER'), breath: plain('Breathlessness', 'BREATHLESSNESS') };
export const otherFor = (stage) => ({ PREGNANT: ['tired', 'nausea', 'burn', 'dizzy', 'bloat', 'breath'], POSTPARTUM: ['tired', 'low', 'fever', 'sleep', 'dizzy', 'breath'] }[stage] ?? ['tired', 'nausea', 'bloat', 'low', 'dizzy', 'flush']).map((k) => FEEL[k]);

/** Her maps: the ones for the conditions she follows and her stage come first, and none is hidden. */
export function mapsFor(stage, modules) {
  const first = { PERIMENOPAUSE: ['meno'], MENOPAUSE: ['meno'] }[stage] ?? [], hers = Object.keys(MAPS).filter((k) => MAPS[k].module && modules.includes(MAPS[k].module));
  const mine = [...new Set([...hers, ...first])], rest = ['head', 'endo', 'pcos', 'adeno', 'thyroid', 'pmdd', 'meno'].filter((k) => !mine.includes(k));
  return { mine, rest };
}
export const rootOf = (stage) => ({ PREGNANT: 'preg', POSTPARTUM: 'post' }[stage] ?? 'any');

const HEADS = ['hTop', 'hFore', 'hTem', 'hEye', 'hBrow', 'hSide', 'hBack', 'hBase'], BREAST = ['bCen', 'bUO', 'bUI', 'bLO', 'bLI', 'cPit'];
/** The plain name of a pain in one area. Only four have a term of their own in the symptom list; the rest keep their everyday name. */
function painAt(key) {
  const s = stem(key);
  if (HEADS.includes(s)) return ['Headache', 'HEADACHE'];
  if (s === 'hEar') return ['Ear pain', null];
  if (s[0] === 'n') return ['Neck pain', null];
  if (s[0] === 'h') return ['Face or jaw pain', null];
  if (s === 'cMid') return ['Chest pain', 'CHEST_PAIN'];
  if (BREAST.includes(s)) return ['Breast tenderness', 'BREAST_TENDERNESS'];
  if (s === 'cRib' || s === 'cCol') return ['Rib or collarbone pain', null];
  if (['pLow', 'pPub', 'pGro'].includes(s)) return ['Pelvic pain', 'PELVIC_PAIN'];
  if (s === 'pHip') return ['Hip pain', null];
  if (PART_OF[key] === 'tummy') return ['Tummy pain', null];
  if (s === 'kLow' || s === 'kTail') return ['Lower back pain', null];
  if (s === 'kSeat') return ['Buttock pain', null];
  if (s[0] === 'k') return ['Back pain', null];
  return s[0] === 'a' ? ['Arm or hand pain', null] : ['Leg or foot pain', null];
}
const INSIDE = { VAGINA: ['Pelvic pain', 'PELVIC_PAIN'], PELVIS: ['Pelvic pain', 'PELVIC_PAIN'], BLADDER: ['Bladder pain', null], RECTUM: ['Pain in the back passage', null], STITCHES: ['Sore stitches', null], CAESAREAN_SCAR: ['Sore Caesarean scar', null] };
/** Areas that belong with the map's own symptom; pain further away is written down as its own entry. */
const HOME = { HEADACHE: (k) => PART_OF[k] === 'head', PELVIC_PAIN: (k) => PART_OF[k] === 'tummy' || ['kLow', 'kTail', 'kSeat', 'lThi', 'lInn', 'lHam'].includes(stem(k)), CRAMPS: (k) => PART_OF[k] === 'tummy' || ['kLow', 'kTail', 'kSeat', 'lThi', 'lInn', 'lHam'].includes(stem(k)) };

const PAIN_FEEL = { Cramping: 'CRAMPING', Stabbing: 'STABBING', 'Dull ache': 'DULL', Burning: 'BURNING', 'Pressure or heaviness': 'PRESSURE' };
const HEAD_AREA = { hTem: 'TEMPLE', hEye: 'AROUND_EYE', hBack: 'BACK', hBase: 'BACK', hFore: 'FRONT', hBrow: 'FRONT', nFront: 'NECK', nSide: 'NECK', nBack: 'NECK', hNose: 'FACE', hCheek: 'FACE', hLip: 'FACE', hMouth: 'FACE', hChin: 'FACE', hJaw: 'FACE' };
const SKIN = { hTop: 'SCALP', hSide: 'SCALP', hBack: 'SCALP', hBase: 'SCALP', hLip: 'UPPER_LIP', hChin: 'CHIN', nFront: 'NECK', nSide: 'NECK', nBack: 'NECK', tUp: 'UPPER_ABDOMEN', tNav: 'UPPER_ABDOMEN', pLow: 'LOWER_ABDOMEN', pPub: 'LOWER_ABDOMEN', kTop: 'UPPER_BACK', kBla: 'UPPER_BACK', kUp: 'UPPER_BACK', kLow: 'LOWER_BACK', aSho: 'UPPER_ARMS', aUp: 'UPPER_ARMS', lThi: 'THIGHS', lInn: 'THIGHS', lHam: 'THIGHS' };
/** The PCOS list's word for an area, or null where that list has none. */
const skinOf = (key) => SKIN[stem(key)] ?? (PART_OF[key] === 'head' ? 'FACE' : PART_OF[key] === 'chest' ? 'CHEST' : null);
/** The migraine list's words for where a headache is. */
export function headAreas(keys) {
  const out = new Set(keys.map((k) => HEAD_AREA[stem(k)]).filter(Boolean)), of = (s) => keys.some((k) => PART_OF[k] === 'head' && k.endsWith(s) && NAME[k.slice(0, -1) + 'R'] && NAME[k.slice(0, -1) + 'L']);
  const l = of('L'), r = of('R');
  if (l || r) out.add(l && r ? 'BOTH_SIDES' : l ? 'LEFT_SIDE' : 'RIGHT_SIDE');
  return [...out];
}

/** The names of what she picked, kept within what the record holds. */
const where = (names) => brief(names).slice(0, 120);
/**
 * What a save writes: one entry for each kind of place, each with the exact areas. `extra` is what belongs to a condition's
 * own record, written only when she has switched that condition on.
 */
export function planSave({ map, kindAt = 0, picked, inside = [], score = null, amount = null, feels = [], also = [], migraine = false, modules = [] }) {
  const m = MAPS[map], k = m.kinds[kindAt], pains = modules.includes('endometriosis') || modules.includes('adenomyosis'), alsoFor = map === 'meno' && kindAt === 0 ? also : [];
  const like = [feels.length ? `Felt like: ${feels.join(', ').toLowerCase()}` : '', alsoFor.length ? `Lasted: ${alsoFor.join(', ').toLowerCase()}` : ''].filter(Boolean).join('. ');
  if (!k.hurts) {
    const names = [...picked.map((key) => NAME[key]), ...inside.map(placeName)], areas = [...new Set(picked.map(skinOf).filter(Boolean))];
    const skin = modules.includes('pcos') && ['ACNE', 'HAIR_GROWTH', 'HAIR_LOSS'].includes(k.term) && areas.length;
    return [{ body: { name: TERM_NAME[k.term] ?? k.name, ...(k.term ? { termCode: k.term } : {}), bodyLocation: where(names) || null, ...(amount === null ? {} : { severity: AMOUNT[amount][0] }), ...(like ? { description: like } : {}) }, extra: skin ? { path: 'pcos/symptoms/:id/areas', body: { areas } } : null }];
  }
  const groups = new Map(), put = ([name, term], code, key) => { const id = term ?? name, g = groups.get(id) ?? { name, term, codes: [], keys: [] }; g.codes.push(code); if (key) g.keys.push(key); groups.set(id, g); };
  const own = k.term ? [TERM_NAME[k.term], k.term] : k.named ? [k.name, null] : null, home = HOME[k.term] ?? (() => !!k.named);
  // the middle of the chest is always chest pain, whichever map she is on: a safety rule reads that name
  for (const key of picked) put(stem(key) === 'cMid' ? painAt(key) : own && home(key) ? own : painAt(key), CODE[key], key);
  for (const code of inside) put(own && k.term ? own : INSIDE[code], code);
  return [...groups.values()].map((g) => {
    const detailed = pains && ['PELVIC_PAIN', 'CRAMPS'].includes(g.term), known = feels.map((f) => PAIN_FEEL[f]).filter(Boolean), told = detailed && known.length === feels.length ? '' : like;
    const details = { ...(known.length ? { feels: known } : {}), ...(map === 'endo' ? { ...(also.includes('Sex') ? { duringSex: true } : {}), ...(also.includes('Opening bowels') ? { openingBowels: true } : {}), ...(also.includes('Passing urine') ? { passingUrine: true } : {}) } : {}) };
    const episode = migraine && g.term === 'HEADACHE' && modules.includes('migraine');
    return {
      body: { name: g.name, ...(g.term ? { termCode: g.term } : {}), painLocations: g.codes, ...(score === null ? {} : { painScore: score }), ...(told ? { description: told } : {}) },
      extra: episode ? { path: 'migraine/headaches/:id/episode', body: { details: { headAreas: headAreas(g.keys), ...(also.includes('Light hurts') ? { lightSensitivity: true } : {}), ...(also.includes('Sound hurts') ? { soundSensitivity: true } : {}), ...(also.includes('Nausea') ? { nausea: true } : {}) } } }
        : detailed && Object.keys(details).length ? { path: 'pain/symptoms/:id/details', body: { details } } : null,
    };
  }).concat(map === 'head' && !(migraine && modules.includes('migraine')) ? also.map((a) => ({ 'Light hurts': ['Sensitivity to light', 'LIGHT_SENSITIVITY'], 'Sound hurts': ['Sensitivity to sound', 'SOUND_SENSITIVITY'], Nausea: ['Nausea', 'NAUSEA'] })[a]).map(([name, termCode]) => ({ body: { name, termCode }, extra: null })) : []);
}
const TERM_NAME = { HEADACHE: 'Headache', PELVIC_PAIN: 'Pelvic pain', CRAMPS: 'Cramps', BLOATING: 'Bloating', ACNE: 'Acne', HAIR_GROWTH: 'Unwanted hair growth', HAIR_LOSS: 'Hair loss', HOT_FLUSHES: 'Hot flushes' };

/** An entry she made that day in one tap, with no place or strength yet: the body map completes it instead of writing a second one. A hot flush is always its own entry. */
export const toComplete = (entries, body, day) => (body.termCode && body.termCode !== 'HOT_FLUSHES' ? entries.find((e) => e.termCode === body.termCode && !e.duplicateOfId && dayOf(e) === day && !e.painLocations?.length && e.painScore == null && !e.bodyLocation && !e.description && !e.severity && !e.endedAt && !e.endedOn) ?? null : null);

// ---- over time
export const SINCE = 92; // three months of days
const kept = (e) => !e.duplicateOfId && e.verification !== 'REJECTED';
const from3 = (today) => shift(today, 1 - SINCE);
/** The days in or up to 3 days before a period, from the periods she logged. */
export function nearPeriod(cycles, today) {
  const out = new Set();
  for (const c of cycles) {
    if (c.verification === 'REJECTED' || c.duplicateOfId || !c.periodStart) continue;
    const end = c.periodEnd && c.periodEnd >= c.periodStart ? c.periodEnd : c.periodStart;
    for (let d = shift(c.periodStart, -3); d <= end && d <= today; d = shift(d, 1)) out.add(d);
  }
  return out;
}
/** Days each place hurt in the last three months. `which` is 'all', 'near' or 'other'. */
export function placesOver(entries, today, near, which = 'all') {
  const since = from3(today), days = new Map(), bare = new Set();
  for (const e of entries) {
    const day = dayOf(e);
    if (!kept(e) || !day || day < since || day > today || (which === 'near' && !near.has(day)) || (which === 'other' && near.has(day))) continue;
    if (!e.painLocations?.length) { if (e.painScore != null || ['HEADACHE', 'PELVIC_PAIN', 'CRAMPS', 'BREAST_TENDERNESS'].includes(e.termCode)) bare.add(`${day} ${e.termCode ?? e.name}`); continue; }
    for (const code of e.painLocations) days.set(code, (days.get(code) ?? new Set()).add(day));
  }
  const rows = [...days].map(([code, set]) => ({ code, name: placeName(code), n: set.size, keys: keysOf(code), days: set })).filter((r) => r.name).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), heat = {}, on = new Map();
  // a broad place and an exact one inside it can fall on the same day, which counts once
  for (const r of rows) for (const key of r.keys) { const set = on.get(key) ?? new Set(); r.days.forEach((d) => set.add(d)); on.set(key, set); }
  for (const [key, set] of on) heat[key] = set.size;
  return { rows, heat, most: rows[0]?.n ?? 0, bare: bare.size };
}
/** The one sentence above the body. */
export function overLead({ rows }, which) {
  const top = rows.filter((r) => r.n === rows[0]?.n), days = rows[0] && many(rows[0].n, 'day'), when = { all: 'in the last 3 months', near: 'near a period, in the last 3 months', other: 'away from a period, in the last 3 months' }[which];
  if (!rows.length) return ['No places logged here yet', which === 'all' ? 'When you add a pain on the body, it builds up here.' : `Nothing with a place ${when}.`];
  return [top.length > 2 ? 'No one place stands out' : `Most often: ${brief(top.map((r) => r.name)).replace(/^./, (c) => c.toLowerCase())}`, `${top.length > 2 ? `${top.length} places, ${days} each,` : days} ${when}`];
}

/** Her symptoms of the last three months, the most recent first, one line for each. */
export function lately(entries, today) {
  const out = new Map(), since = from3(today);
  for (const e of entries) {
    const day = dayOf(e);
    if (!kept(e) || !day || day < since || day > today) continue;
    const key = e.termCode ?? e.name.trim().toLowerCase(), g = out.get(key) ?? { key, name: e.termDisplay ?? e.name, entries: [], days: new Set() };
    g.entries.push(e); g.days.add(day); out.set(key, g);
  }
  return [...out.values()].map((g) => { const last = [...g.days].sort().at(-1), top = commonest(g.entries); return { ...g, last, line: [`${many(g.days.size, 'day')} in 3 months`, top ? `mostly ${top[0].toLowerCase()}${top.slice(1)}` : last === today ? 'last today' : `last on ${say.date(last)}`].join(', ') }; }).sort((a, b) => b.last.localeCompare(a.last) || b.days.size - a.days.size);
}
/** The place logged on most days, when it is more than half of them; otherwise nothing is singled out. */
function commonest(entries) {
  const days = new Set(entries.map(dayOf)), at = new Map();
  for (const e of entries) for (const c of e.painLocations ?? []) at.set(c, (at.get(c) ?? new Set()).add(dayOf(e)));
  const [code, set] = [...at].sort((a, b) => b[1].size - a[1].size)[0] ?? [];
  return code && days.size > 1 && set.size * 2 > days.size ? placeName(code) : '';
}

const STRONG = { MILD: 3, MODERATE: 5, SEVERE: 8, VERY_SEVERE: 10 };
const WORD = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe', VERY_SEVERE: 'Very severe' };
/** One entry in a few words, with only what she said. */
export const entryLine = (e) => [e.painLocations?.length ? brief(e.painLocations.map(placeName).filter(Boolean)) : e.bodyLocation ?? '', e.painScore == null ? WORD[e.severity] ?? '' : `${e.painScore} out of 10`].filter(Boolean).join('. ') || 'No place or strength added';
/** One symptom against her last cycles: a dot for each day, bigger when it was stronger. */
export function oneOver(group, views, near) {
  const by = new Map();
  for (const e of group.entries) { const d = dayOf(e), n = e.painScore ?? STRONG[e.severity] ?? null; if (!by.has(d) || (n ?? 0) > (by.get(d) ?? 0)) by.set(d, n); }
  const lines = views.filter((v) => v.start).slice(0, 3).map((v) => {
    const size = gap(v.from, v.last) + 1, dots = [...by].filter(([d]) => d >= v.from && d <= v.last).sort().map(([d, n]) => ({ day: d, n: gap(v.start, d) + 1, x: ((gap(v.from, d) + 0.5) / size) * 100, r: 8 + (n ?? 3) }));
    return { title: v.title, sub: v.sub, size, bleed: v.bleed >= v.from ? ((gap(v.from, v.bleed < v.last ? v.bleed : v.last) + 1) / size) * 100 : 0, dots };
  });
  const longest = Math.max(1, ...lines.map((l) => l.size)), beside = [...group.days].filter((d) => near.has(d)).length, top = commonest(group.entries);
  const facts = [near.size && group.days.size > 1 ? `${beside === group.days.size ? 'All' : beside || 'None'} of them ${beside === 1 ? 'was' : 'were'} in a period or the 3 days before one.` : '', top ? `Most often: ${top[0].toLowerCase()}${top.slice(1)}.` : ''].filter(Boolean);
  return { lead: `${group.name}: ${many(group.days.size, 'day')} in the last 3 months`, sub: facts.join(' '), lines: lines.map((l) => ({ ...l, width: (l.size / longest) * 100 })) };
}
