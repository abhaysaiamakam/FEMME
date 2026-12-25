import { createHash } from 'node:crypto';

/**
 * The report as data (M9.3 D4, CLN-020, CLN-021, CLN-041): everything the PDF will say, with a source on every line. She previews this, removes
 * from it, approves **its hash**, and the PDF is rendered from this and nothing else. Display values only (what her own records say); no
 * judgement of any kind about them.
 */
export const MODEL_VERSION = 'report-model/1';
export const REPORT_LANGUAGES = ['en', 'hi', 'te', 'kn'] as const;
export type ReportLanguage = (typeof REPORT_LANGUAGES)[number];
export const PURPOSES = ['APPOINTMENT', 'MY_SUMMARY', 'CONDITION', 'FERTILITY', 'PREGNANCY'] as const;
export type Purpose = (typeof PURPOSES)[number];

/** Limits (D13, CLN-054): a report is a summary, not an export. */
export const LIMITS = { sectionItems: 200, pages: 60, herWords: 2000, questions: 10, questionChars: 300, selectedSections: 20 } as const;

export const SECTION_KEYS = ['FIRST_PAGE', 'HER_WORDS', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'FAMILY_HISTORY', 'DOCUMENTS', 'FINDINGS', 'PREGNANCY', 'FERTILITY', 'TIMELINE'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

/** What each section is, whether it is on by default and whether she must choose it (CLN-045): the first page and her words are not sections she picks. */
export const SECTION_CATALOGUE: Readonly<Record<SectionKey, { defaultOn: boolean; optIn: boolean }>> = {
  FIRST_PAGE: { defaultOn: true, optIn: false }, HER_WORDS: { defaultOn: true, optIn: false }, CYCLES: { defaultOn: true, optIn: false }, CONDITIONS: { defaultOn: true, optIn: false },
  SYMPTOMS: { defaultOn: true, optIn: false }, MEDICATIONS: { defaultOn: true, optIn: false }, LABS: { defaultOn: true, optIn: false }, ALLERGIES: { defaultOn: true, optIn: false },
  MEASUREMENTS: { defaultOn: true, optIn: false }, FAMILY_HISTORY: { defaultOn: true, optIn: false }, DOCUMENTS: { defaultOn: true, optIn: false },
  FINDINGS: { defaultOn: false, optIn: true }, PREGNANCY: { defaultOn: false, optIn: true }, FERTILITY: { defaultOn: false, optIn: true }, TIMELINE: { defaultOn: false, optIn: true },
};

/** What a purpose selects (D5; FER-015, FER-016, CLN-042, DAT-002). */
export const PURPOSE_SECTIONS: Readonly<Record<Purpose, readonly SectionKey[]>> = {
  APPOINTMENT: ['FIRST_PAGE', 'HER_WORDS', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'FAMILY_HISTORY', 'DOCUMENTS'],
  MY_SUMMARY: ['FIRST_PAGE', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'FAMILY_HISTORY', 'DOCUMENTS'],
  CONDITION: ['FIRST_PAGE', 'HER_WORDS', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'DOCUMENTS'],
  FERTILITY: ['FIRST_PAGE', 'HER_WORDS', 'CYCLES', 'FERTILITY', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'DOCUMENTS'],
  PREGNANCY: ['FIRST_PAGE', 'HER_WORDS', 'PREGNANCY', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'DOCUMENTS'],
};

export type ProvenanceLabel = 'ENTERED_BY_HER' | 'FROM_DOCUMENT' | 'IMPORTED' | 'CLINICIAN_CONFIRMED' | 'SYSTEM_GENERATED';
export const PROVENANCE_LABELS: readonly ProvenanceLabel[] = ['ENTERED_BY_HER', 'FROM_DOCUMENT', 'IMPORTED', 'CLINICIAN_CONFIRMED', 'SYSTEM_GENERATED'];

export function provenanceLabel(p: { source?: string | null; verification?: string | null; inputChannel?: string | null }): ProvenanceLabel {
  const source = (p.source ?? '').toUpperCase();
  const verification = (p.verification ?? '').toUpperCase();
  const channel = (p.inputChannel ?? '').toUpperCase();
  if (verification.includes('CLINICIAN')) return 'CLINICIAN_CONFIRMED';
  if (source.includes('SYSTEM') || channel === 'SYSTEM') return 'SYSTEM_GENERATED';
  if (source.includes('DOCUMENT') || channel.includes('DOCUMENT') || channel.includes('EXTRACT')) return 'FROM_DOCUMENT';
  if (source.includes('IMPORT') || source.includes('DEVICE') || channel.includes('IMPORT') || channel.includes('INTEGRATION')) return 'IMPORTED';
  return 'ENTERED_BY_HER';
}

/** A reference to the record a line comes from: what an item key is made of. */
export interface Source { table: string; id: string; revision: number | null }

export interface Line { key: string; text: string; date: string | null; provenance: ProvenanceLabel; source: Source }
export interface Row { key: string; cells: string[]; date: string | null; provenance: ProvenanceLabel; source: Source }
export interface Point { date: string; value: number }
export type ChartSpec =
  | { kind: 'BARS'; title: string; unit: string; points: Array<{ label: string; value: number }>; meanLine: number | null; sources: Source[] }
  | { kind: 'TREND'; title: string; unit: string; points: Point[]; band: { low: number; high: number } | null; sources: Source[] };

export type Block =
  | { type: 'lines'; lines: Line[] }
  | { type: 'table'; columns: string[]; rows: Row[] }
  | { type: 'chart'; chart: ChartSpec }
  | { type: 'note'; code: NoteCode; params?: Record<string, string | number> };
export type NoteCode = 'NOTHING_RECORDED' | 'TRUNCATED' | 'ALSO_LISTED_UNDER' | 'RANGE_PRINTED' | 'ASSOCIATION_NOT_CAUSE' | 'NOT_RECORDED_YET' | 'WITHHELD_CONSENT';

export interface ReportSection { key: SectionKey; relatesTo: string[]; blocks: Block[] }

export interface ReportModel {
  version: typeof MODEL_VERSION;
  purpose: Purpose;
  language: ReportLanguage;
  generatedOn: string;
  timeZone: string;
  range: { from: string | null; to: string | null };
  identity: { name: string | null; dateOfBirth: string | null } | null;
  herWords: { reason: string | null; questions: string[] };
  appointment: { date: string } | null;
  sections: ReportSection[];
  /** The summary she asked FEMME AI to write from the approved content: only present when she asked, and always labelled (CLN-055). */
  aiSummary: { text: string; label: 'AI_GENERATED' } | null;
}

/** The canonical text of a model: object keys sorted, so the same content always has the same hash. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

export const hashOf = (model: ReportModel): string => createHash('sha256').update(canonical(model)).digest('hex');

/** The source keys of every line and row of a model: what a test or a removal refers to. */
export function itemKeys(model: ReportModel): string[] {
  return model.sections.flatMap((section) => section.blocks.flatMap((block) => (block.type === 'lines' ? block.lines.map((line) => line.key) : block.type === 'table' ? block.rows.map((row) => row.key) : [])));
}

/** Her own words made safe to print: control characters out, length capped, nothing analysed (CLN-046, D5). */
export function plainWords(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const flat = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return flat.length > max ? flat.slice(0, max) : flat;
}
