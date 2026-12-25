// The summary she takes to a doctor: what may go in, in words she can read. Nothing here judges a record or adds one.
import { many, say, turn } from './calendar.js';

const ISO = /^\d{4}-\d{2}-\d{2}/, up = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
/** A moment is told by her own clock; a day is already hers. */
export const dayOf = (v) => { if (v.length <= 10) return v; const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const dayYear = (d) => (ISO.test(d ?? '') ? `${say.date(dayOf(d))} ${dayOf(d).slice(0, 4)}` : '');

/** What it is for. The key is the backend's; the first ones shown are those that fit her stage. */
const FOR = {
  APPOINTMENT: ['For a visit', 'Your history, your medicines and what you want to ask'],
  CONDITION: ['For one or more conditions', 'Your conditions with their symptoms, medicines and results'],
  PREGNANCY: ['For your pregnancy care', 'This pregnancy, your readings and your results'],
  FERTILITY: ['For a fertility visit', 'Your cycles, your tests and how long you have been trying'],
  MY_SUMMARY: ['Everything, for yourself', 'A copy of the main parts of your history'],
};
export const forName = (p) => FOR[p]?.[0] ?? 'A summary';
export function purposesFor(stage) {
  const first = stage === 'PREGNANT' || stage === 'POSTPARTUM' ? 'PREGNANCY' : stage === 'CONCEIVING' ? 'FERTILITY' : 'APPOINTMENT';
  return [first, ...Object.keys(FOR).filter((k) => k !== first)].filter((k) => k !== 'PREGNANCY' || !['PREGNANCY_ENDED', 'MENOPAUSE'].includes(stage)).map((key) => ({ key, name: FOR[key][0], about: FOR[key][1] }));
}

export const PARTS = {
  FIRST_PAGE: ['At a glance', 'item'], HER_WORDS: ['Your own words', 'line'], CYCLES: ['Your periods', 'period'], CONDITIONS: ['Conditions', 'condition'], SYMPTOMS: ['Symptoms', 'entry', 'entries'],
  MEDICATIONS: ['Medicines', 'medicine'], LABS: ['Lab results', 'result'], ALLERGIES: ['Allergies', 'allergy', 'allergies'], MEASUREMENTS: ['Readings', 'reading'], FAMILY_HISTORY: ['Your family', 'illness', 'illnesses'],
  DOCUMENTS: ['Documents you hold', 'document'], FINDINGS: ['What your records show', 'finding'], PREGNANCY: ['Pregnancy', 'line'], FERTILITY: ['Trying to conceive', 'line'], TIMELINE: ['Your whole timeline', 'event'],
};
/** She came from what FEMME found, to show it: the parts for a visit, and what her records show. */
export const VISIT_WITH_FINDINGS = ['FIRST_PAGE', 'HER_WORDS', 'FINDINGS', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'FAMILY_HISTORY', 'DOCUMENTS'];
/** Every part there is, in the order it is printed; the ones left out stay in the list, switched off. */
export const partsFor = (sections, stage) => Object.keys(PARTS).filter((k) => k !== 'HER_WORDS').filter((k) => sections.includes(k) || k !== 'PREGNANCY' || ['PREGNANT', 'POSTPARTUM', 'MOTHERHOOD'].includes(stage));
export const switched = (sections, key) => (sections.includes(key) ? sections.filter((k) => k !== key) : Object.keys(PARTS).filter((k) => k === key || sections.includes(k)));

export const SPANS = [['3', '3 months'], ['6', '6 months'], ['12', 'A year'], ['all', 'Everything']];
/** The first day a span covers; none for everything. */
export const fromOf = (span, today) => { if (span === 'all') return null; const m = turn(`${today.slice(0, 7)}-01`, -Number(span)), last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate(); return `${m.slice(0, 8)}${String(Math.min(last, +today.slice(8, 10))).padStart(2, '0')}`; };
export const spanOf = (from, today) => (from === null || from === undefined ? 'all' : SPANS.find(([k]) => k !== 'all' && fromOf(k, today) === from)?.[0] ?? '');
export const covers = (range) => (range?.from ? `From ${dayYear(range.from)}` : 'Everything you recorded');

const READS = { WEIGHT: 'Weight', HEIGHT: 'Height', BLOOD_PRESSURE_SYSTOLIC: 'Blood pressure, upper', BLOOD_PRESSURE_DIASTOLIC: 'Blood pressure, lower', BLOOD_GLUCOSE: 'Blood glucose', BODY_TEMPERATURE: 'Temperature', HEART_RATE: 'Pulse' };
const NAMES = { pcos: 'PCOS', pmdd: 'PMDD' }, plain = (s) => (ISO.test(s) && s.length === 10 ? dayYear(s) : /^[A-Z][A-Z_]+$/.test(s) && !NAMES[s.toLowerCase()] && s.length > 5 ? up(s.toLowerCase().replaceAll('_', ' ')) : s);
const dots = (l) => l.filter(Boolean).join('. ');
const HEAD = { conditions: 'Condition', medicines: 'Medicine', allergies: 'Allergy', change: 'Changed' };
const allergy = (s) => { const [name, ...rest] = s.split(' · '); return [name, dots(rest.filter((x) => !/^[A-Z_]+$/.test(x)))]; };
function lineOf(key, l) {
  if (key === 'FIRST_PAGE') { const cut = l.text.indexOf(': '), head = HEAD[l.text.slice(0, cut)]; if (!head) return [up(l.text), l.date ? dayYear(l.date) : '']; const [name, more] = allergy(l.text.slice(cut + 2)); return [up(name), dots([`${head}${l.date ? `, ${head === 'Changed' ? 'on' : 'since'} ${dayYear(l.date)}` : ''}`, more])]; }
  const mod = /^([a-z-]+) · ([a-z -]+): (\d+)$/.exec(l.text);
  if (mod) return [NAMES[mod[1]] ?? up(mod[1]), `${mod[2] === 'laboratory' ? 'Lab results' : mod[2] === 'medications' ? 'Medicine entries' : up(mod[2])} recorded: ${mod[3]}`];
  return [up(plain(l.text)), l.date ? dayYear(l.date) : ''];
}
function rowOf(key, r) {
  const [a, b, c, d] = r.cells;
  if (key === 'CYCLES') return [b ? `${a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) : say.date(a)} to ${dayYear(b)}` : dayYear(a), b ? '' : 'No end date added'];
  if (key === 'CONDITIONS') return [a, dots([up(b), c ? `Since ${dayYear(c)}` : ''])];
  if (key === 'SYMPTOMS') return [a, dots([dayYear(b), up(d)])];
  if (key === 'MEDICATIONS') return [a, dots([b === 'active' ? 'You take this now' : up(b), c ? `From ${dayYear(c)}` : '', d ? `Until ${dayYear(d)}` : ''])];
  if (key === 'LABS') return [a, dots([b, dayYear(d), c ? `Range on the report: ${c}` : ''])];
  if (key === 'ALLERGIES') return allergy(a);
  if (key === 'MEASUREMENTS') return [READS[a] ?? plain(a), dots([b, dayYear(c)])];
  if (key === 'FAMILY_HISTORY') { const cut = a.indexOf(': '); return cut < 0 ? [plain(a), ''] : [up(a.slice(0, cut)), a.slice(cut + 2)]; }
  if (key === 'DOCUMENTS') return [up(a), dots([dayYear(b), up(c)])];
  return [up(plain(a ?? '')), dots(r.cells.slice(1).map((x) => up(plain(x ?? ''))))];
}
/** One part in words: its rows, how many there are, a chart if it has one, and what is said about it. */
export function readPart(section) {
  const { key, blocks } = section, rows = [], notes = [];
  let chart = null, more = 0, main = 0;
  for (const b of blocks) {
    if (b.type === 'table') { main += b.rows.length; for (const r of b.rows) { const [x, y] = rowOf(key, r); rows.push({ key: r.key, a: x, b: y }); } }
    if (b.type === 'lines') for (const l of b.lines) { const [x, y] = lineOf(key, l); rows.push({ key: l.key, a: x, b: y }); }
    if (b.type === 'chart' && b.chart.kind === 'BARS' && b.chart.points.length > 1) chart = b.chart;
    if (b.type === 'note') { if (b.code === 'TRUNCATED') more = Number(b.params?.n) || 0; if (b.code === 'WITHHELD_CONSENT') notes.push('You have not allowed FEMME to use this, so it is not in the summary.'); if (b.code === 'ASSOCIATION_NOT_CAUSE') notes.push('Things that happen together. It does not say that one causes the other.'); }
  }
  return { rows, count: main || rows.length, more, chart, notes };
}
export const countWords = (key, p) => (p.count ? `${many(p.count + p.more, PARTS[key][1], PARTS[key][2])}` : p.notes[0] ? 'Not allowed yet' : 'Nothing in this time');
export const chartName = (c) => (c.title === 'cycleLength' ? 'Days from one period to the next' : c.title === 'symptomsPerMonth' ? 'Symptoms you logged each month' : c.title);

export const pages = (r) => many(r.pageCount, 'page');
export const why = (code) => ({ REPORT_TOO_LONG: 'It is too long for one PDF. Choose a shorter time or leave a part out.', TOO_MANY_REPORTS: 'You already have 20 finished summaries. Delete one you no longer need.' }[code] ?? 'The PDF could not be made. Nothing is lost. Please try again.');
export const LANGS = [['en', 'English'], ['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ']];
export const STARTS = ['What could be causing this?', 'What are my options?', 'Do I need any tests?', 'When should I come back?'];
