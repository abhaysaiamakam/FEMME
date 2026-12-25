// Her conditions, as she tells them. FEMME never adds, names or grades one itself.
export const KINDS = [
  ['PCOS', 'PCOS', 'pcos', 'Your cycle, skin, hair and lab results'],
  ['ENDOMETRIOSIS', 'Endometriosis', 'endometriosis', 'Pain, where it is and what it stops you doing'],
  ['MIGRAINE', 'Migraine', 'migraine', 'Headaches, how long and what came before'],
  ['THYROID_CONDITION', 'Thyroid condition', 'thyroid', 'TSH, T3 and T4 over time, with your energy'],
  ['PMDD', 'PMDD', 'pmdd', 'Mood through your cycle, day by day'],
  ['ADENOMYOSIS', 'Adenomyosis', 'adenomyosis', 'Bleeding, cramps and tiredness'],
  ['PERIMENOPAUSE_MENOPAUSE', 'Perimenopause or menopause', 'menopause', 'Hot flushes, sleep, mood and changing periods'],
].map(([code, name, space, about]) => ({ code, name, space, about }));
export const kindOf = (c) => KINDS.find((k) => k.code === c?.termCode) ?? null;
/** The ones that fit her stage of life come first; none is ever left out. */
export const kindsFor = (stage) => { const late = KINDS.at(-1), rest = KINDS.slice(0, -1); return ['PERIMENOPAUSE', 'MENOPAUSE'].includes(stage) ? [late, ...rest] : [...rest, late]; };

export const NOWS = [['ACTIVE', 'I have it now'], ['MANAGED', 'Under control'], ['INACTIVE', 'Quiet for now'], ['UNDER_INVESTIGATION', 'Being checked'], ['RESOLVED', 'It is over']];
export const WORD = { ACTIVE: 'Have it now', MANAGED: 'Under control', INACTIVE: 'Quiet for now', UNDER_INVESTIGATION: 'Being checked', RESOLVED: 'Over' };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORDER = ['ACTIVE', 'MANAGED', 'INACTIVE', 'UNDER_INVESTIGATION'], OLDEST = 1900;
export const isOver = (c) => c.status === 'RESOLVED';
/** Inside a sentence: "my thyroid condition space", but "my PCOS space" and her own words as she wrote them. */
export const lower = (name) => (KINDS.some((k) => k.name === name) && !/^[A-Z]{2}/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);

/** { y, m } from a record's date, as exact as she gave it; m is 0 when only the year is known. */
export function partsOf(on) {
  const got = /^(\d{4})(?:-(\d{2}))?/.exec(on?.value ?? '');
  return got ? { y: +got[1], m: on.precision === 'YEAR' ? 0 : +(got[2] ?? 0) } : null;
}
export const whenWords = (d) => (d.m ? `${MONTHS[d.m - 1]} ${d.y}` : String(d.y));
const at = (d) => d.y + (d.m ? (d.m - 1) / 12 : 0);
const nowAt = (today) => +today.slice(0, 4) + (+today.slice(5, 7) - 1 + +today.slice(8, 10) / 31) / 12;

/** The years under the ribbons: at least five, and back to the first one she gave. */
export function scaleOf(list, today) {
  const end = nowAt(today), first = Math.min(Math.floor(end) - 4, ...list.map((c) => partsOf(c.diagnosedOn)?.y ?? Infinity));
  const span = end - first, step = Math.ceil(span / 4), pct = (v) => Math.max(0, Math.min(100, ((v - first) / span) * 100)), ticks = [];
  for (let y = first; y < end - span * 0.2; y += step) ticks.push({ y, x: pct(y) });
  return { ticks, pct };
}

/** One ribbon: where it starts and ends, how it is drawn and what it says. */
export function ribbon(c, scale) {
  const since = partsOf(c.diagnosedOn), until = partsOf(c.resolvedOn), over = isOver(c), word = WORD[c.status];
  const x = since ? scale.pct(at(since)) : over ? 8 : 55, end = until ? scale.pct(at(until)) : x + 24;
  const said = !over ? word + (since ? `, since ${since.y}` : '') : since && until ? (since.y === until.y ? String(since.y) : `${since.y} to ${until.y}`) : until ? `Over since ${until.y}` : since ? `From ${since.y}, now over` : word;
  return {
    look: c.status === 'UNDER_INVESTIGATION' ? 'chk' : c.status === 'INACTIVE' && since ? 'quiet' : since ? '' : 'fade',
    left: Math.min(x, 96), width: over ? Math.max(3, Math.min(100, end) - x) : null, said,
    full: `${c.name}. ${word}${since ? `, since ${whenWords(since)}` : ', no date added'}${over && until ? `, until ${whenWords(until)}` : ''}`,
  };
}
export const inOrder = (list) => list.filter((c) => !isOver(c)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.createdAt.localeCompare(b.createdAt));

/** What opens when one is tapped. */
export function tellOf(c) {
  const since = partsOf(c.diagnosedOn), until = partsOf(c.resolvedOn);
  return [WORD[c.status], since ? `You were told in ${whenWords(since)}` : c.status === 'UNDER_INVESTIGATION' ? '' : 'No date added yet', isOver(c) && until ? `Over since ${whenWords(until)}` : ''].filter(Boolean).join('. ') + '.';
}

// ---- adding and changing
export const freshForm = (kind = null) => ({ kind: kind?.code ?? '', own: '', sure: '', w: 'N', y: '', m: 0 });
export const nameOf = (f) => f.own.trim() || KINDS.find((k) => k.code === f.kind)?.name || '';
/** Already on her list, whether by its term or by the same words. */
export const already = (f, list) => { const name = nameOf(f).toLowerCase(), code = f.own.trim() ? '' : f.kind; return list.find((c) => (code && c.termCode === code) || c.name.toLowerCase() === name) ?? null; };
export function formOf(c) {
  const d = partsOf(c.diagnosedOn);
  return { status: c.status, w: d ? 'P' : 'N', y: d ? String(d.y) : '', m: d?.m ?? 0, note: c.description ?? '', was: d };
}
/** { on } to save (null clears it), or { error }. */
export function dateOf(f, today) {
  if (f.w === 'N') return { on: null };
  const y = f.w === 'T' ? today.slice(0, 4) : f.y, m = f.w === 'T' ? +today.slice(5, 7) : +f.m;
  if (!/^\d{4}$/.test(y) || +y < OLDEST) return { error: 'Write the year in four numbers.' };
  const value = m ? `${y}-${String(m).padStart(2, '0')}` : y;
  if (value > today.slice(0, value.length)) return { error: 'That is still to come. Choose an earlier one.' };
  return { on: { value, precision: m ? 'MONTH' : 'YEAR' } };
}
/** "Being checked" has no date of being told, so none is asked for or sent. */
export function newBody(f, today) {
  if (f.sure === 'UNDER_INVESTIGATION') return { body: { name: nameOf(f), ...(f.own.trim() ? {} : { termCode: f.kind }), status: f.sure } };
  const d = dateOf(f, today);
  return d.error ? d : { body: { name: nameOf(f), ...(f.own.trim() ? {} : { termCode: f.kind }), status: f.sure, ...(d.on ? { diagnosedOn: d.on } : {}) } };
}
const thisMonth = (today) => ({ value: today.slice(0, 7), precision: 'MONTH' });
/** Only what she changed, so a date known more exactly elsewhere is never made vaguer. */
export function changeBody(c, f, today) {
  const body = {}, was = partsOf(c.diagnosedOn);
  if (f.status !== c.status) Object.assign(body, { status: f.status }, f.status === 'RESOLVED' ? { resolvedOn: thisMonth(today) } : c.resolvedOn ? { resolvedOn: null } : {});
  if (f.status !== 'UNDER_INVESTIGATION') {
    const same = f.w === 'P' ? !!was && f.y === String(was.y) && +f.m === was.m : f.w === 'N' && !was;
    if (!same) { const d = dateOf(f, today); if (d.error) return d; body.diagnosedOn = d.on; }
  }
  if (f.note.trim() !== (c.description ?? '')) body.description = f.note.trim() || null;
  return { body };
}
/** The same fields as they were, for Undo. */
export const backBody = (c, body) => Object.fromEntries(Object.keys(body).map((k) => [k, k.endsWith('On') ? (c[k] ? { value: c[k].value, precision: c[k].precision, ...(c[k].timeZone ? { timeZone: c[k].timeZone } : {}) } : null) : c[k] ?? null]));

// ---- spaces
const SAID = { symptoms: ['symptom', 'symptoms'], laboratory: ['test result', 'test results'], medications: ['medicine', 'medicines'], periods: ['period', 'periods'], measurements: ['measurement', 'measurements'] };
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** "38 symptoms, 2 test results and 1 medicine": the kinds with something in them, three at most. Periods and medicines have no number: the total counts starts and ends apart, and every dose. */
export function holdWords(summary) {
  const found = Object.entries(SAID).map(([key, [one, many]]) => { const s = summary?.sections?.find((x) => x.section === key), n = (s?.total ?? 0) + (s?.undated ?? 0); return !n ? '' : key === 'periods' ? 'your periods' : key === 'medications' ? 'your medicines' : `${n} ${n === 1 ? one : many}`; }).filter(Boolean);
  return and(found.slice(0, 3));
}
export const spaceOf = (c, modules) => { const kind = kindOf(c); return kind ? modules.find((m) => m.key === kind.space && m.availability === 'AVAILABLE') ?? null : null; };
