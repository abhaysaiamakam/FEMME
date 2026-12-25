import { describe, expect, it } from 'vitest';

import { contentFlags, isServable, type FlagInput } from '../content-flags.js';

const NOW = new Date('2026-12-08T23:30:00Z');
const day = (value: string) => new Date(`${value}T00:00:00Z`);
const read = { id: 's', title: 't', publisher: 'p', edition: null, reference: null, publicationYear: 2024, reliability: 'HIGH', relevance: 'LOW', applicability: 'a' };
const source = (over: Record<string, unknown> = {}) => ({ ...read, status: 'ACTIVE', nextAssessmentDue: day('2027-01-01'), ...over });
const input = (over: Partial<FlagInput> = {}): FlagInput => ({ nextReviewDueOn: day('2027-01-01'), sources: [source()], reviewed: [{ ...read }], rules: [], ...over });
const flags = (over: Partial<FlagInput> = {}) => contentFlags(input(over), NOW);

describe('content flags (M3.2 D6, D7)', () => {
  it('flags nothing when all is as reviewed', () => {
    expect(flags()).toEqual([]);
    expect(isServable([])).toBe(true);
  });

  it('counts a date as overdue only once the day has passed', () => {
    expect(flags({ nextReviewDueOn: day('2026-12-08') })).toEqual([]);
    expect(flags({ nextReviewDueOn: day('2026-12-07') })).toEqual(['REVIEW_OVERDUE']);
    expect(flags({ sources: [source({ nextAssessmentDue: day('2026-12-08') })] })).toEqual([]);
    expect(flags({ sources: [source({ nextAssessmentDue: day('2026-12-07') })] })).toEqual(['SOURCE_ASSESSMENT_LAPSED']);
  });

  it('flags a source no longer assessed, in either rating', () => {
    for (const field of ['reliability', 'relevance']) {
      expect(flags({ sources: [source({ [field]: 'NOT_ASSESSED' })] })).toEqual(['SOURCE_ASSESSMENT_LAPSED', 'SOURCE_CHANGED_SINCE_REVIEW']);
    }
  });

  it('notices a change to anything the reviewer read, and a source the review never saw', () => {
    for (const field of ['title', 'publisher', 'edition', 'reference', 'publicationYear', 'applicability']) {
      expect(flags({ sources: [source({ [field]: field === 'publicationYear' ? 2020 : 'other' })] })).toEqual(['SOURCE_CHANGED_SINCE_REVIEW']);
    }
    expect(flags({ reviewed: [] })).toEqual(['SOURCE_CHANGED_SINCE_REVIEW']);
  });

  it('withdraws for a retired source or a retired rule (D6, G1), whatever else is flagged', () => {
    expect(flags({ sources: [source(), source({ id: 'x', status: 'RETIRED' })], reviewed: [{ ...read }, { ...read, id: 'x' }] })).toEqual(['SOURCE_RETIRED']);
    expect(isServable(['SOURCE_RETIRED'])).toBe(false);
    expect(isServable(['RULE_RETIRED'])).toBe(false);
    expect(isServable(['REVIEW_OVERDUE', 'RULE_SUPERSEDED', 'SOURCE_ASSESSMENT_LAPSED', 'SOURCE_CHANGED_SINCE_REVIEW'])).toBe(true);
  });

  it('flags retired and superseded rules', () => {
    expect(flags({ rules: [{ status: 'APPROVED', newerApproved: false }] })).toEqual([]);
    expect(flags({ rules: [{ status: 'RETIRED', newerApproved: false }, { status: 'APPROVED', newerApproved: true }] })).toEqual(['RULE_RETIRED', 'RULE_SUPERSEDED']);
  });
});
