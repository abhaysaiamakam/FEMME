import { describe, expect, it } from 'vitest';

import type { DomainReport } from '../../dataset.types.js';
import { assess, inEffect, type ApprovedRelationship } from '../eligibility.js';

const rule = (over: Partial<ApprovedRelationship> = {}): ApprovedRelationship => ({
  id: 'v', key: 'synthetic-a', kind: 'RELATIONSHIP', version: 1, status: 'APPROVED', retired: false, healthDomains: ['migraine', 'general-womens-health'],
  analyticalPurpose: 'p', requiredInputs: ['cycles', 'symptoms.headache'], method: 'm', rationale: 'r', limitations: 'synthetic limitation',
  parameters: { schema: 'cxi-relationship/1', features: [{ type: 'cycle-position', of: 'symptoms.headache' }] }, definitionSha256: 'a'.repeat(64),
  effectiveFrom: new Date('2026-03-10T18:00:00Z'), evidenceSourceIds: ['e'], evidenceRetired: false, nextReviewDueOn: new Date('2026-09-01'), ...over,
});
const domain = (key: string, status: DomainReport['status'] = 'READ'): DomainReport => ({ domain: key, table: 't', scopes: [], status, reason: null, read: 0, kept: 0, excluded: {} });
const read = [domain('cycles'), domain('symptoms')];

describe('which version is in effect', () => {
  it('counts from the day it was approved, not before', () => {
    expect(inEffect([rule()], '2026-03-09')).toEqual([]);
    expect(inEffect([rule()], '2026-03-10')).toHaveLength(1);
    expect(inEffect([rule({ effectiveFrom: null })], '2026-12-01')).toEqual([]);
  });

  it('takes the newest version in effect on that day, whatever the order given, and orders by key', () => {
    const v2 = rule({ version: 2, effectiveFrom: new Date('2026-05-01T00:00:00Z') });
    const other = rule({ key: 'synthetic-0' });
    expect(inEffect([v2, rule(), other], '2026-06-01').map((item) => `${item.key}@${item.version}`)).toEqual(['synthetic-0@1', 'synthetic-a@2']);
    expect(inEffect([rule(), v2], '2026-04-01').map((item) => item.version)).toEqual([1]);
  });

  it('ignores anything that is not an approved relationship', () => {
    expect(inEffect([rule({ status: 'RETIRED', retired: true }), rule({ kind: 'THRESHOLD', key: 'synthetic-t' })], '2026-12-01')).toEqual([]);
  });
});

describe('whether a relationship can run', () => {
  it('runs when every input was read, and carries its identity and limitations', () => {
    expect(assess(rule(), read, '2026-06-01')).toMatchObject({
      status: 'RUNNABLE', relationship: { key: 'synthetic-a', version: 1, definitionSha256: 'a'.repeat(64) },
      healthDomains: ['general-womens-health', 'migraine'], limitations: 'synthetic limitation', reviewOverdue: false,
    });
  });
  it('a refused or missing domain stops it and is named; it never runs on part of its inputs', () => {
    expect(assess(rule(), [domain('cycles'), domain('symptoms', 'DENIED')], '2026-06-01')).toMatchObject({ status: 'CANNOT_RUN', reason: 'INPUT_DENIED', detail: 'symptoms' });
    expect(assess(rule(), [domain('symptoms')], '2026-06-01')).toMatchObject({ reason: 'INPUT_DENIED', detail: 'cycles' });
    expect(assess(rule(), [], '2026-06-01')).toMatchObject({ reason: 'INPUT_DENIED' });
  });
  it('a retired source stops it; an input not read, or bad parameters, stop it with their reason', () => {
    expect(assess(rule({ evidenceRetired: true }), read, '2026-06-01')).toMatchObject({ status: 'CANNOT_RUN', reason: 'EVIDENCE_RETIRED' });
    expect(assess(rule({ requiredInputs: ['symptoms.headache', 'food'] }), read, '2026-06-01')).toMatchObject({ reason: 'INPUT_NOT_READ', detail: 'food' });
    expect(assess(rule({ parameters: {} }), read, '2026-06-01')).toMatchObject({ reason: 'INVALID_PARAMETERS' });
  });
  it('an overdue review only warns, from the day after it was due', () => {
    expect(assess(rule(), read, '2026-09-01')).toMatchObject({ status: 'RUNNABLE', reviewOverdue: false });
    expect(assess(rule(), read, '2026-09-02')).toMatchObject({ status: 'RUNNABLE', reviewOverdue: true });
    expect(assess(rule({ nextReviewDueOn: null }), read, '2027-01-01')).toMatchObject({ reviewOverdue: false });
  });
});
