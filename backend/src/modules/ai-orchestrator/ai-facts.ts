import type { AiCategory } from '../../generated/prisma/client.js';
import type { Observation, Provenance, SourceRef, Span, TimePoint } from '../cross-condition/dataset.types.js';

/** Engineering limits, not clinical values (plan D4). */
export const MAX_FACTS = 60;
export const MAX_FACT_CHARACTERS = 6000;
export const MAX_LABEL_CHARACTERS = 120;

/** What FEMME AI is given about one record: a short, plain statement and where it came from. Never a row. */
export type FactOrigin = 'RECORD' | 'FINDING' | 'MEMORY' | 'DERIVED' | 'SERIES' | 'DOCUMENT';

export interface AiFact {
  /** R1, R2, ... in the order of this request; the answer may cite only these. */
  token: string;
  /** The kind of record it comes from; null for what she asked FEMME AI to remember. */
  category: AiCategory | null;
  /** Where it comes from: a record, a stored finding, her AI memory, something worked out from her records (a pregnancy week), or a descriptive series over many records. */
  origin: FactOrigin;
  /** For a finding: every category its inputs belong to. */
  categories?: readonly AiCategory[];
  /** For a finding or a derived fact: the rule versions it rests on. */
  rules?: readonly string[];
  /** Order among facts; set for findings, memory and derived facts, worked out for records. */
  rank?: 0 | 1 | 2;
  domain: string;
  kind: string;
  text: string;
  /** The day or first day it concerns, or null for something that describes her rather than an event. */
  when: string | null;
  ref: SourceRef;
  /** Further records it rests on (a series: the first record beside the latest). */
  alsoRefs?: readonly SourceRef[];
  /** What the record is called, as the question may name it (a condition, a medicine, a test), made safe as data. */
  subject?: string;
  /** Identifiers of the other records this one belongs to, by kind (a dose's medication, a symptom's condition). Never shown; turned into references to other facts. */
  links?: Readonly<Record<string, string>>;
  /** Tokens of the facts of this request that this one is linked to, once the facts are numbered. */
  linkedTo?: readonly string[];
  provenance: Provenance;
  flags: readonly string[];
}

/**
 * Her own wording made safe to place inside a fact: control characters and line breaks become spaces, the quotation marks, angle
 * brackets and backticks that could close or imitate a delimiter are replaced, runs of spaces collapse, and the length is capped. It
 * never removes meaning a person needs; it removes the means for a name or a note to look like an instruction layout. Defence against
 * instructions inside records is completed by the safety layer (M13.3); this keeps data shaped as data.
 */
export function dataText(value: string | null | undefined): string {
  const flat = (value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/["“”‘’`<>{}[\]\\]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > MAX_LABEL_CHARACTERS ? `${flat.slice(0, MAX_LABEL_CHARACTERS - 1).trimEnd()}…` : flat;
}

const TITLES: Record<string, string> = {
  profile: 'Profile',
  goals: 'Goal',
  conditions: 'Condition',
  symptoms: 'Symptom',
  'migraine-episodes': 'Migraine episode',
  'pain-details': 'Pain detail',
  'health-events': 'Health event',
  medications: 'Medication',
  'medication-schedules': 'Medication schedule',
  'medication-doses': 'Dose',
  'medication-reactions': 'Medication reaction',
  measurements: 'Measurement',
  'laboratory-results': 'Laboratory result',
  cycles: 'Cycle',
  'reproductive-observations': 'Reproductive observation',
  'reproductive-history': 'Reproductive history',
  contraception: 'Contraception',
  pregnancy: 'Pregnancy',
  allergies: 'Allergy',
  'family-history': 'Family history',
  'journey-pmdd': 'PMDD entries',
  'journey-bleeding': 'Daily bleeding',
  'journey-life-stage': 'Stage of life',
  'journey-attempts': 'Attempts log',
};

const SOURCE_WORDS: Record<string, string> = {
  USER_ENTERED: 'she recorded it',
  AI_EXTRACTED: 'read from a document',
  IMPORTED: 'imported',
  DEVICE: 'from a device',
  SYSTEM: 'calculated by FEMME',
};

export function timeText(point: TimePoint | null | undefined): string | null {
  if (!point) return null;
  if (point.precision === 'YEAR') return point.year === undefined ? null : String(point.year);
  if (point.precision === 'MONTH') return point.month ?? null;
  return point.day ?? null;
}

/** The first day (or month or year) a fact concerns, for ordering. */
function whenOf(item: Observation | Span): string | null {
  return 'time' in item ? timeText(item.time) : timeText(item.start) ?? timeText(item.end);
}

function parts(item: Observation | Span): string[] {
  const out: string[] = [];
  if ('quantity' in item && item.quantity) {
    const { original, printedRange } = item.quantity;
    out.push(`${dataText(original.value)}${original.unit ? ` ${dataText(original.unit)}` : ''}`);
    if (printedRange) out.push(`printed range ${dataText(printedRange)}`);
  }
  if (item.category) out.push(dataText(item.category).toLowerCase());
  for (const [name, value] of Object.entries(item.qualifiers).sort(([a], [b]) => a.localeCompare(b))) out.push(`${dataText(name)} ${dataText(value)}`);
  if ('start' in item) {
    const start = timeText(item.start);
    const end = timeText(item.end);
    if (start) out.push(`from ${start}`);
    out.push(end ? `to ${end}` : item.flags.includes('OPEN_ENDED') ? 'ongoing' : 'end not recorded');
  } else {
    const at = timeText(item.time);
    if (at) out.push(`on ${at}`);
    const until = item.ended ? timeText(item.ended) : null;
    if (until) out.push(`until ${until}`);
  }
  out.push(SOURCE_WORDS[item.provenance.source] ?? 'source recorded');
  return out;
}

/** One normalised record as one fact, without its token (given once the request's facts are ordered). */
export function factOf(category: AiCategory, item: Observation | Span): Omit<AiFact, 'token'> {
  const title = TITLES[item.domain] ?? dataText(item.domain);
  return {
    category,
    origin: 'RECORD',
    domain: item.domain,
    kind: item.kind,
    text: `${title}: '${dataText(item.label)}' (${parts(item).join('; ')})`,
    when: whenOf(item),
    ref: item.source,
    subject: dataText(item.label),
    links: Object.fromEntries(Object.entries(item.links).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0)),
    provenance: item.provenance,
    flags: item.flags,
  };
}

/** How many records named by the question's own words are brought forward, so that they never crowd out the rest. */
export const MAX_ASKED_FOR = 12;

/**
 * Orders and caps a request's facts. What describes her, what she asked about by name and what is still going on come first, then
 * everything else by date, newest first; what does not fit is counted (and counted by kind), never silently dropped. Tokens are
 * given in the final order. A fact about a record she named in her question (`focus`) is ranked with what describes her. The newest
 * {@link MAX_ASKED_FOR} records whose name is one of the question's own words (`asked`) come next, before other dated records: a question
 * about headaches brings her headaches.
 */
export function arrange(facts: ReadonlyArray<Omit<AiFact, 'token'>>, focus: readonly string[] = [], asked: readonly string[] = []): { facts: AiFact[]; dropped: number; droppedByCategory: Record<string, number> } {
  const named = focus.map((label) => label.toLowerCase()).filter((label) => label.length >= 3);
  const askedFor = new Set(asked.length === 0 ? [] : [...facts]
    .filter((fact) => fact.subject && asked.some((word) => fact.subject!.toLowerCase().includes(word)))
    .sort((a, b) => (b.when ?? '').localeCompare(a.when ?? '') || a.ref.id.localeCompare(b.ref.id))
    .slice(0, MAX_ASKED_FOR));
  const rank = (fact: Omit<AiFact, 'token'>) => {
    if (fact.subject && named.some((label) => fact.subject!.toLowerCase().includes(label))) return 0;
    const own = fact.rank ?? (fact.when === null ? 0 : fact.flags.includes('OPEN_ENDED') ? 1 : 2);
    return askedFor.has(fact) ? Math.min(own, 1.5) : own;
  };
  const ordered = [...facts].sort((a, b) => rank(a) - rank(b) || (b.when ?? '').localeCompare(a.when ?? '') || a.ref.id.localeCompare(b.ref.id));
  // the records she asked about get their room first; long calculation notes must not push them out. The order itself stays the one above.
  const room = new Set<Omit<AiFact, 'token'>>();
  let characters = 0;
  for (const fact of [...ordered.filter((entry) => askedFor.has(entry)), ...ordered.filter((entry) => !askedFor.has(entry))]) {
    if (room.size >= MAX_FACTS || characters + fact.text.length > MAX_FACT_CHARACTERS) continue;
    room.add(fact);
    characters += fact.text.length;
  }
  const kept = ordered.filter((fact) => room.has(fact));
  const droppedByCategory: Record<string, number> = {};
  for (const fact of ordered) if (!room.has(fact)) droppedByCategory[fact.category ?? 'MEMORY'] = (droppedByCategory[fact.category ?? 'MEMORY'] ?? 0) + 1;
  return { facts: kept.map((fact, index) => ({ ...fact, token: `R${index + 1}` })), dropped: ordered.length - kept.length, droppedByCategory };
}

/**
 * Says how the facts of one request belong together (plan strengthening, "links between records"): a dose to its medicine, a symptom to
 * its condition, a laboratory result to its condition. The link is a reference to another fact **of this request**, never an inference,
 * and a link to a record that is not among the facts is left out. Only the record itself is linked to: a summary may carry the id of the
 * newest record it counts, and is never what a dose or a symptom belongs to. The text gains "(linked to R3 ...)" once the numbers are fixed.
 */
export function linkFacts(facts: readonly AiFact[]): AiFact[] {
  const tokenOf = new Map(facts.filter((fact) => fact.origin === 'RECORD').map((fact) => [fact.ref.id, fact.token]));
  const NAMES: Record<string, string> = { conditionId: 'condition', medicationId: 'medication', scheduleId: 'schedule', symptomEntryId: 'symptom', cycleRecordId: 'cycle', sourceDocumentId: 'document' };
  return facts.map((fact) => {
    const linked: Array<[string, string]> = [];
    for (const [kind, id] of Object.entries(fact.links ?? {})) {
      const token = tokenOf.get(id);
      if (token && token !== fact.token && NAMES[kind]) linked.push([NAMES[kind], token]);
    }
    if (linked.length === 0) return fact;
    linked.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    return { ...fact, linkedTo: linked.map(([, token]) => token), text: `${fact.text} [linked to ${linked.map(([name, token]) => `${name} ${token}`).join(', ')}]` };
  });
}
