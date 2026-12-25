/**
 * What is wrong with a published version today (M3.2 stage B; D6, D7; R-35). Computed from the records each time it is
 * asked, so it can never be out of date. A retired source or rule stops the version being served; everything else is a flag.
 */
export type ContentFlag = 'SOURCE_RETIRED' | 'SOURCE_ASSESSMENT_LAPSED' | 'SOURCE_CHANGED_SINCE_REVIEW' | 'REVIEW_OVERDUE' | 'RULE_SUPERSEDED' | 'RULE_RETIRED';

/** The fields of a source whose change means its reviewer saw something else. */
const REVIEWED_FIELDS = ['title', 'publisher', 'edition', 'reference', 'publicationYear', 'reliability', 'relevance', 'applicability'] as const;

export interface FlagInput {
  nextReviewDueOn: Date | null;
  sources: Array<{ id: string; status: string; reliability: string; relevance: string; nextAssessmentDue: Date | null } & Record<string, unknown>>;
  /** The cited sources as the approving review recorded them. */
  reviewed: Array<Record<string, unknown>>;
  rules: Array<{ status: string; newerApproved: boolean }>;
}

export function contentFlags(input: FlagInput, now = new Date()): ContentFlag[] {
  const today = now.toISOString().slice(0, 10);
  const past = (date: Date | null) => date !== null && date.toISOString().slice(0, 10) < today;
  const asRead = new Map(input.reviewed.map((source) => [source.id as string, source]));
  const flags = new Set<ContentFlag>();
  for (const source of input.sources) {
    if (source.status === 'RETIRED') flags.add('SOURCE_RETIRED');
    if (source.reliability === 'NOT_ASSESSED' || source.relevance === 'NOT_ASSESSED' || past(source.nextAssessmentDue)) flags.add('SOURCE_ASSESSMENT_LAPSED');
    const read = asRead.get(source.id);
    if (!read || REVIEWED_FIELDS.some((field) => (read[field] ?? null) !== (source[field] ?? null))) flags.add('SOURCE_CHANGED_SINCE_REVIEW');
  }
  if (past(input.nextReviewDueOn)) flags.add('REVIEW_OVERDUE');
  if (input.rules.some((rule) => rule.status === 'RETIRED')) flags.add('RULE_RETIRED');
  if (input.rules.some((rule) => rule.newerApproved)) flags.add('RULE_SUPERSEDED');
  return [...flags].sort();
}

/**
 * D6 and G1: a retired source or rule withdraws published content; everything else only warns (D7, G3). Provisional until
 * a qualified clinical reviewer revisits it (R-46).
 */
export const isServable = (flags: readonly ContentFlag[]) => !flags.includes('SOURCE_RETIRED') && !flags.includes('RULE_RETIRED');
