import type { ResolvedRule } from '../../governance/rules/rule-registry.service.js';
import type { DomainReport } from '../dataset.types.js';
import { parseRelationship, type RelationshipProblem, type RelationshipSpec } from './relationship-contract.js';

/**
 * Which approved relationships may run on a date (M11.2 plan D1, D5, CXI-022). Pure.
 *
 * - For each relationship, the **newest approved version that was in effect** on the evaluation date. Drafts, versions in
 *   review and retired versions never reach this function (the registry does not return them).
 * - A cited evidence source retired since approval stops the relationship, as it stops published content (M3.2): it does
 *   **not** fall back to an older version.
 * - A relationship runs on **all** of its inputs or not at all: an input not read in this version, or refused to this
 *   dataset, stops it, and it says which.
 * - An overdue review only warns, as for content (M3.2 D7).
 */
export type ApprovedRelationship = ResolvedRule & { evidenceRetired: boolean; nextReviewDueOn: Date | null };

export interface RelationshipRef {
  key: string;
  version: number;
  definitionSha256: string;
}

export type CannotRunReason = RelationshipProblem | 'EVIDENCE_RETIRED' | 'INPUT_DENIED';

export type Eligibility =
  | { status: 'RUNNABLE'; relationship: RelationshipRef; spec: RelationshipSpec; healthDomains: string[]; limitations: string; reviewOverdue: boolean }
  | { status: 'CANNOT_RUN'; relationship: RelationshipRef; reason: CannotRunReason; detail: string };

const day = (date: Date): string => date.toISOString().slice(0, 10);

/** The newest version of each relationship that was in effect on that day, in key order. */
export function inEffect(approved: readonly ApprovedRelationship[], evaluationDate: string): ApprovedRelationship[] {
  const newest = new Map<string, ApprovedRelationship>();
  for (const rule of approved) {
    if (rule.status !== 'APPROVED' || rule.kind !== 'RELATIONSHIP') continue;
    if (!rule.effectiveFrom || day(rule.effectiveFrom) > evaluationDate) continue;
    const held = newest.get(rule.key);
    if (!held || rule.version > held.version) newest.set(rule.key, rule);
  }
  return [...newest.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * Eligibility of one relationship. `domains` is the dataset's own report: an input whose domain was not read for this
 * owner (refused, or absent from the report) stops it.
 */
export function assess(rule: ApprovedRelationship, domains: readonly DomainReport[], evaluationDate: string): Eligibility {
  const relationship: RelationshipRef = { key: rule.key, version: rule.version, definitionSha256: rule.definitionSha256 };
  const cannot = (reason: CannotRunReason, detail: string): Eligibility => ({ status: 'CANNOT_RUN', relationship, reason, detail });
  if (rule.evidenceRetired) return cannot('EVIDENCE_RETIRED', 'a cited source has been retired');
  const parsed = parseRelationship(rule.requiredInputs, rule.parameters);
  if (!parsed.ok) return cannot(parsed.problem, parsed.detail);
  const unread = parsed.spec.inputs.find((input) => domains.find((report) => report.domain === input.domain)?.status !== 'READ');
  if (unread) return cannot('INPUT_DENIED', unread.domain);
  return {
    status: 'RUNNABLE', relationship, spec: parsed.spec, healthDomains: [...rule.healthDomains].sort(), limitations: rule.limitations,
    reviewOverdue: rule.nextReviewDueOn !== null && day(rule.nextReviewDueOn) < evaluationDate,
  };
}
