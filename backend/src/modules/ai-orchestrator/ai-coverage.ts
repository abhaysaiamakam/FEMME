import type { AiCategory } from '../../generated/prisma/client.js';
import { AI_CATEGORY_CATALOGUE } from '../ai-platform/ai-categories.js';
import type { CxiDataset, DomainReport } from '../cross-condition/dataset.types.js';
import { categoryOfDomain, domainsOf } from './ai-category-registry.js';
import type { AiFact } from './ai-facts.js';
import { JOURNEY_DOMAINS } from './ai-journey.js';
import { PLATFORM_DOMAINS } from './ai-platform-journey.js';

export type CoverageState = 'READ' | 'READ_EMPTY' | 'NOT_READ' | 'WITHHELD';

/** What was and was not there for one kind of records, so that "nothing was found" and "nothing was looked at" are never confused. */
export interface CategoryCoverage {
  category: AiCategory;
  state: CoverageState;
  /** Why it was not read, when it was not. */
  reason?: string;
  /** Records of the kind that passed the trust rules (any date). */
  records: number;
  /** The date of the latest dated record of the kind in the longer window, or null. */
  lastRecordedOn: string | null;
  /** Records the trust rules left out, by reason. */
  excluded: Record<string, number>;
  /** Results read from a document and not yet confirmed by her. */
  awaitingConfirmation: number;
  /** How the facts' own data-quality flags count (an unmapped term, a coarse date, a unit that could not be converted). */
  qualityFlags: Record<string, number>;
  /** Facts of the kind that did not fit the limits. */
  droppedFacts: number;
  /** The condition-journey kinds read for this kind of records (M13.9): the daily PMDD and bleeding entries, the stage of life, the attempts log count; facts per kind, never a record. */
  journey?: Array<{ domain: string; facts: number }>;
}

const QUALITY_FLAGS = new Set(['UNMAPPED_TERM', 'LEGACY_UNCHECKED_TERM', 'DECLINED_TERM', 'UNIT_NOT_CONVERTIBLE', 'UNIT_UNKNOWN', 'COARSE_DATE', 'ZONE_NOT_CAPTURED', 'END_NOT_RECORDED', 'START_NOT_RECORDED', 'REPORTED_DATE_USED']);

/** Pure: from what retrieval reported and what was made into facts. Counts and dates only, never a record. */
export function coverageOf(input: {
  leftOut: ReadonlyArray<{ category: AiCategory; reason: string }>;
  reports: readonly DomainReport[];
  wide: CxiDataset | null;
  facts: ReadonlyArray<Pick<AiFact, 'category' | 'flags' | 'origin'> & Partial<Pick<AiFact, 'when' | 'domain'>>>;
  droppedByCategory: Readonly<Record<string, number>>;
}): CategoryCoverage[] {
  const journeyOf = (category: AiCategory) => [...JOURNEY_DOMAINS, ...PLATFORM_DOMAINS].map((domain) => ({ domain, facts: input.facts.filter((fact) => fact.category === category && (fact as { domain?: string }).domain === domain).length })).filter((item) => item.facts > 0);
  return AI_CATEGORY_CATALOGUE.map((entry): CategoryCoverage => {
    const journey = journeyOf(entry.category);
    return { ...coverageOne(entry, input), ...(journey.length > 0 ? { journey } : {}) };
  });
}

function coverageOne(entry: (typeof AI_CATEGORY_CATALOGUE)[number], input: Parameters<typeof coverageOf>[0]): CategoryCoverage {
  return ((): CategoryCoverage => {
    const category = entry.category;
    const empty = { records: 0, lastRecordedOn: null, excluded: {}, awaitingConfirmation: 0, qualityFlags: {}, droppedFacts: 0 };
    if (!entry.available) return { category, state: 'WITHHELD' as const, reason: 'NOT_AVAILABLE', ...empty };
    const left = input.leftOut.find((item) => item.category === category);
    if (left) return { category, state: 'NOT_READ' as const, reason: left.reason, ...empty };

    // a kind with no domain of its own (read through a contributor) is counted from the facts it gave
    if (domainsOf(category).length === 0) {
      const mine = input.facts.filter((fact) => fact.category === category);
      const days = mine.map((fact) => fact.when).filter((day): day is string => typeof day === 'string').sort();
      return { category, state: (mine.length === 0 ? 'READ_EMPTY' : 'READ') as CoverageState, records: mine.length, lastRecordedOn: days.at(-1) ?? null, excluded: {}, awaitingConfirmation: 0, qualityFlags: {}, droppedFacts: input.droppedByCategory[category] ?? 0 };
    }
    const reports = input.reports.filter((report) => categoryOfDomain(report.domain) === category);
    const excluded: Record<string, number> = {};
    for (const report of reports) for (const [reason, count] of Object.entries(report.excluded)) excluded[reason] = (excluded[reason] ?? 0) + (count ?? 0);
    const records = reports.reduce((sum, report) => sum + report.kept, 0);
    const lasts = reports.map((report) => input.wide?.quality.placement[report.domain]?.last ?? null).filter((day): day is string => day !== null);
    const qualityFlags: Record<string, number> = {};
    for (const fact of input.facts) {
      if (fact.category !== category || fact.origin !== 'RECORD') continue;
      for (const flag of fact.flags) if (QUALITY_FLAGS.has(flag)) qualityFlags[flag] = (qualityFlags[flag] ?? 0) + 1;
    }
    return {
      category,
      state: (reports.reduce((sum, report) => sum + report.read, 0) === 0 ? 'READ_EMPTY' : 'READ') as CoverageState,
      records,
      lastRecordedOn: lasts.length > 0 ? lasts.sort().at(-1)! : null,
      excluded,
      awaitingConfirmation: excluded.UNCONFIRMED_EXTRACTION ?? 0,
      qualityFlags,
      droppedFacts: input.droppedByCategory[category] ?? 0,
    };
  })();
}

/** Plain-language lines for what the coverage shows is missing or old, for the limits of an answer. */
export function coverageLimits(coverage: readonly CategoryCoverage[], needed: readonly AiCategory[], today: string): string[] {
  const lines: string[] = [];
  const title = (category: AiCategory) => AI_CATEGORY_CATALOGUE.find((entry) => entry.category === category)!.title.toLowerCase();
  for (const item of coverage.filter((entry) => needed.includes(entry.category))) {
    if (item.state === 'READ_EMPTY') lines.push(`No ${title(item.category)} are recorded.`);
    if (item.state === 'NOT_READ' && (item.reason === 'TIME_BUDGET' || item.reason === 'READ_FAILED')) lines.push(`${title(item.category)} could not be read in time and are not included.`);
    if (item.state === 'READ' && item.lastRecordedOn) {
      const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${item.lastRecordedOn}T00:00:00Z`)) / 86_400_000);
      if (days > 120) lines.push(`The latest record of ${title(item.category)} is from ${item.lastRecordedOn}, ${days} days ago.`);
    }
    if (item.awaitingConfirmation > 0) lines.push(`${item.awaitingConfirmation} results read from a document are waiting for her confirmation and are not used.`);
    if (item.droppedFacts > 0) lines.push(`${item.droppedFacts} records of ${title(item.category)} did not fit and were left out.`);
  }
  return lines;
}
