/** Her medical documents and what FEMME read in them. Nothing read is a result until she says it is right. Pure: no calls and no clock. */
import { many, say } from './calendar.js';
import { dayWord } from './pcos.js';

export const TYPES = [['LAB_REPORT', 'Blood test or lab report', 'Lab report'], ['PRESCRIPTION', 'Prescription', 'Prescription'], ['SCAN_REPORT', 'Scan or ultrasound', 'Scan report'], ['DISCHARGE_SUMMARY', 'Hospital discharge', 'Hospital discharge'], ['MEDICAL_CERTIFICATE', 'Medical certificate', 'Medical certificate'], ['MEDICAL_HISTORY', 'Older medical notes', 'Medical notes'], ['OTHER', 'Something else', 'Document']];
export const typeName = (type) => TYPES.find(([k]) => k === type)?.[2] ?? 'Document';
export const STAGES = { MENSTRUAL_HEALTH: 'Periods', TRYING_TO_CONCEIVE: 'Trying to conceive', PREGNANCY: 'Pregnancy', POSTPARTUM: 'After birth', PERIMENOPAUSE: 'Perimenopause', MENOPAUSE: 'Menopause', GENERAL: 'General health' };
export const KINDS = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }, ACCEPT = Object.keys(KINDS).join(','), MOST = 25 * 1024 * 1024;
const up = (t) => t.replace(/^./, (c) => c.toUpperCase());

// ---- adding one
/** Some phones give a file no type; its name then says what it is. */
export const kindOf = (file) => { if (KINDS[file.type]) return file.type; const end = /\.([a-z0-9]+)$/i.exec(file.name ?? '')?.[1]?.toLowerCase(); return file.type ? '' : Object.keys(KINDS).find((k) => KINDS[k] === (end === 'jpeg' ? 'jpg' : end)) ?? ''; };
export function fileProblem(file) {
  if (!kindOf(file)) return 'FEMME can keep PDF files and JPEG, PNG or WebP pictures. Please choose one of those.';
  if (!file.size) return 'This file is empty. Please choose another.';
  return file.size > MOST ? `This file is ${sizeWords(file.size)}. The most FEMME can keep is 25 MB.` : '';
}
export const sizeWords = (bytes) => { const n = Number(bytes); return n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`; };

/** The server keeps an uploaded name one byte per letter, so a name in Hindi or Telugu comes back broken. It is put together again only when it can only be that. */
export function fileName(doc) {
  const name = doc.originalFilename;
  if (!/[\u0080-\u00ff]/.test(name) || /[^\u0000-\u00ff]/.test(name)) return name;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (c) => c.charCodeAt(0))); } catch { return name; }
}

// ---- the list
/** The day printed on it, or the day she added it when it has none. */
export const dayOfDoc = (doc) => doc.documentOn?.value ?? '';
const added = (doc, local) => local(doc.uploadedAt);
export const partialWords = (on, today) => { const v = on?.value ?? ''; return v.length === 4 ? v : v.length === 7 ? `${say.month(`${v}-01`)} ${v.slice(0, 4)}` : v ? dayWord(v.slice(0, 10), today) : ''; };
export const docWhen = (doc, today, local) => (dayOfDoc(doc) ? up(partialWords(doc.documentOn, today)) : `Added ${dayWord(added(doc, local), today)}`);
/** Newest first, by year. */
export function shelvesOf(docs, local) {
  const years = new Map();
  for (const doc of [...docs].sort((a, b) => ((dayOfDoc(b) || added(b, local)).localeCompare(dayOfDoc(a) || added(a, local))) || b.uploadedAt.localeCompare(a.uploadedAt))) { const y = (dayOfDoc(doc) || added(doc, local)).slice(0, 4); years.set(y, [...(years.get(y) ?? []), doc]); }
  return [...years].map(([year, list]) => ({ year, list }));
}
const waiting = (o) => o.reviewStatus === 'PENDING_REVIEW';
export const toCheck = (read) => (read?.observations ?? []).filter(waiting);
/** Where a document stands, in her words. `read` is what FEMME read in it, or nothing when that is not known. */
export function standing(doc, read) {
  if (doc.status === 'PROCESSING') return { key: 'reading', text: 'FEMME is reading it' };
  if (doc.status === 'FAILED') return { key: 'failed', text: 'Could not be read' };
  if (doc.status === 'CONFIRMED') return { key: 'done', text: 'Checked' };
  if (doc.status !== 'AWAITING_REVIEW') return { key: 'kept', text: 'Kept, not read' };
  if (!read) return { key: 'check', text: 'To check' };
  const n = toCheck(read).length;
  return n ? { key: 'check', n, text: `${n} to check` } : { key: 'none', text: 'No results in it' };
}
/** What happened to one document, oldest first. Values checked on one day are one line. */
const EVENT = { UPLOADED: 'You added it', PROCESSING_REQUESTED: 'You asked FEMME to read it', READ: 'FEMME read it', READ_FAILED: 'FEMME could not read it', REVIEW_FINISHED: 'Everything was checked', TYPE_CHANGED: 'You changed what it is', TYPE_SUGGESTION_ACCEPTED: 'You changed what it is', TYPE_SUGGESTION_DISMISSED: 'You kept what it is', DATE_ACCEPTED: 'You set its date', INTERACTION_LINKED: 'You put it with an operation or stay', INTERACTION_UNLINKED: 'You took it off an operation or stay', TAG_ADDED: 'You added a label', TAG_REMOVED: 'You removed a label', ARCHIVED: 'It was put away' };
const CHECK = { VALUE_CONFIRMED: ['right', 'right'], VALUE_CORRECTED: ['fixed', 'fixed'], VALUE_REJECTED: ['left out', 'left out'] };
export function pastOf(events, today, local) {
  const lines = [];
  for (const e of events) {
    const day = local(e.occurredAt), last = lines.at(-1);
    if (CHECK[e.kind]) { if (last?.checks && last.day === day) last.checks[e.kind] = (last.checks[e.kind] ?? 0) + 1; else lines.push({ day, checks: { [e.kind]: 1 } }); } else if (EVENT[e.kind]) lines.push({ day, text: EVENT[e.kind] });
  }
  return lines.map((l) => [up(dayWord(l.day, today)), l.text ?? `You checked ${many(Object.values(l.checks).reduce((a, n) => a + n, 0), 'value')}: ${Object.keys(CHECK).filter((k) => l.checks[k]).map((k) => `${l.checks[k]} ${CHECK[k][0]}`).join(', ')}`]);
}
/** Her own words again are the same label, not a second one that looks alike. */
export const labelFor = (tags, words) => { const said = words.replace(/\s+/g, ' ').trim(), had = tags.find((t) => t.label?.toLowerCase() === said.toLowerCase()); return { kind: had?.kind ?? 'CUSTOM', label: had?.label ?? said }; };
export const tagName = (tag) => (tag.kind === 'LIFE_STAGE' ? STAGES[tag.lifeStage] ?? 'Life stage' : tag.kind === 'CONDITION' ? tag.name ?? 'A condition' : tag.label);

// ---- checking what was read
/** What stands now: what she accepted, else what FEMME read. */
export const readingOf = (o) => (o.reviewed?.testName ? o.reviewed : o.original);
export const valueWords = (r) => [r.value, r.unit].filter(Boolean).join(' ');
export const rangeWords = (r, name = 'The range printed beside it') => (r.referenceRange ? `${name}: ${r.referenceRange.replace(/\s*[-–—]\s*(?=\d)/, ' to ')}` : 'No range was printed beside it');
/** "H" is what the report printed. FEMME repeats it and says no more. */
export const flagWords = (r) => (r.reportedFlag ? `The report marked it “${r.reportedFlag}”` : '');
/** The printed line cut around the value, so that it can be marked on the paper. */
export function markOf(line, original) {
  const from = line.toLowerCase().startsWith(original.testName.toLowerCase()) ? original.testName.length : 0;
  for (let i = line.indexOf(original.value, from); i >= 0; i = line.indexOf(original.value, i + 1)) { const z = i + original.value.length; if (!/[\d.]/.test(line[i - 1] ?? ' ') && !/\d|\.\d/.test(line.slice(z, z + 2))) return [line.slice(0, i), original.value, line.slice(z)]; }
  return [line, '', ''];
}
/** Why to look twice, in plain words. Never a score: it is about the paper, not about her. */
const DOUBT = [[/scan was hard to read|no reading confidence/i, 'the picture was hard to read here'], [/unit column|not look like a unit/i, 'the unit looks unusual'], [/no unit printed/i, 'no unit was printed'], [/not a plain interval/i, 'the printed range looks unusual'], [/no reference range to check/i, 'it was a line of text, not a table']];
export function doubtsOf(reading) {
  if (reading?.confidence?.level !== 'LOW') return '';
  const said = [...reading.confidence.reasons, ...reading.notes], found = DOUBT.filter(([re]) => said.some((s) => re.test(s))).map(([, words]) => words);
  return `Look at this one twice${found.length ? `: ${found.length > 1 ? `${found.slice(0, -1).join(', ')} and ${found.at(-1)}` : found[0]}` : ''}.`;
}
export const formOf = (r) => ({ testName: r.testName, value: r.value ?? r.textValue ?? '', unit: r.unit ?? '', referenceRange: r.referenceRange ?? '' });
export const formProblem = (f) => (!f.testName.trim() ? 'Please write the name of the test.' : !f.value.trim() ? 'Please write the value on the paper.' : '');
/** Only what she changed is sent; an emptied unit or range is taken away. */
export const changesOf = (was, f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v !== formOf(was)[k].trim()).map(([k, v]) => [k, v || null]));
/** The days the paper itself gives, each as printed. An unclear one gives both ways to read it. */
export function daysOffered(suggestions, doc) {
  const rows = [];
  for (const s of suggestions ?? []) for (const day of s.date ? [s.date] : s.readings) if (!rows.some((r) => r.day === day)) rows.push({ day, kind: s.kind, printed: s.printed, unclear: !s.date });
  const own = doc?.documentOn?.precision === 'DAY' ? doc.documentOn.value : '';
  if (own && !rows.some((r) => r.day === own)) rows.push({ day: own, kind: '', printed: '', unclear: false });
  return rows;
}
export const offerWords = (r) => (!r.printed ? 'The date you gave this document' : `${r.kind === 'COLLECTED' ? 'Sample taken' : 'Report printed'}: “${r.printed}”`);
/** Said once above the choices, when the paper's own date is not plain. */
export const unclearWords = (rows) => { const r = rows.find((x) => x.unclear); return r ? `The paper says “${r.printed}”, which can be read two ways.` : ''; };
export const longDay = (day) => `${say.date(day)} ${day.slice(0, 4)}`;
/** How the checking ended, counted. */
export function endOf(observations) {
  const n = (...s) => observations.filter((o) => s.includes(o.reviewStatus)).length, right = n('USER_CONFIRMED', 'CLINICIAN_CONFIRMED'), fixed = n('USER_CORRECTED', 'CLINICIAN_CORRECTED'), out = n('REJECTED');
  return { kept: right + fixed, right, fixed, out, left: n('PENDING_REVIEW') };
}
/** Her words for one result as it stands in her records. */
export const resultForm = (r) => formOf({ testName: r.testName, value: r.value ?? r.textValue, unit: r.unit, referenceRange: r.referenceRange });
