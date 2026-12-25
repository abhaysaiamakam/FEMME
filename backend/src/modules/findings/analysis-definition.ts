import type { Prisma } from '../../generated/prisma/client.js';
import type { ServiceTrace } from './evidence/types.js';
import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { FindingContentClassName, InputTable, InsufficientReason } from './findings.constants.js';

export type JsonObject = { [key: string]: JsonValue };
export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;

/** The exact rule or relationship version an analysis reads (CXI-046, GOV-033, INT-004). */
export interface AnalysisRuleRef {
  key: string;
  version: number;
}

/** A rule as the runner sees it: only what a deterministic calculation may use. */
export interface PinnedRule {
  key: string;
  version: number;
  kind: string;
  definitionSha256: string;
  parameters: JsonValue;
}

/** One record the analysis read. `revision` for revision-tracked tables, `fingerprint` otherwise. */
export interface CollectedRecord {
  table: InputTable;
  id: string;
  revision: number | null;
  fingerprint: string | null;
  values: JsonObject;
}

/** Every record of one table of the owner that the analysis read (an aggregate dependency). */
export interface CollectedTable {
  table: InputTable;
  fingerprint: string;
  rows: JsonObject[];
}

/**
 * Everything a runner may use (INT-007). There is no clock, no user identifier, no
 * network and no randomness: the same input and version give the same output.
 */
export interface AnalysisRunInput {
  /** UTC calendar date the calculation is evaluated for (YYYY-MM-DD); part of the input hash. */
  evaluationDate: string;
  findingType: string;
  subjectKey: string;
  rules: PinnedRule[];
  records: CollectedRecord[];
  tables: CollectedTable[];
}

interface CommonOutput {
  dataQuality: JsonObject;
  missingInformation: string[];
  limitations: string[];
  uncertainty: JsonObject;
}

export type AnalysisRunOutput =
  | (CommonOutput & { outcome: 'RESULT'; result: JsonObject })
  | (CommonOutput & { outcome: 'INSUFFICIENT_DATA'; reasons: InsufficientReason[] });

/** What an analysis may read while collecting its inputs; the context records every read. */
export interface CollectContext {
  readRecord(table: InputTable, id: string): Promise<CollectedRecord | null>;
  /**
   * Every row of one table of the owner. `columns` limits the values an analysis receives (and that its hash
   * covers) to the fields it needs: free text such as notes is then never read. Staleness still follows the whole
   * row, so a change to an unread column recalculates the finding, which is safe and rare.
   */
  readTable(table: InputTable, options?: { columns?: readonly string[] }): Promise<CollectedTable>;
}

export interface GoldenCase {
  name: string;
  input: AnalysisRunInput;
  expected: AnalysisRunOutput;
  /** The input hash of `input` for this analysis version; changes only when inputs or versions change. */
  expectedInputHash: string;
}

/** Fields every analysis declares, whoever runs its calculation. */
export interface AnalysisDefinitionBase {
  key: string;
  version: number;
  contentClass: FindingContentClassName;
  findingTypes: readonly string[];
  purpose: AccessPurpose;
  scopes: readonly PermissionScope[];
  rules: readonly AnalysisRuleRef[];
  collect(context: CollectContext, slot: { findingType: string; subjectKey: string }): Promise<void>;
  /**
   * For an analysis whose rules depend on the slot (M11.4): the plan for this owner and slot, or null when its gates are
   * not met. When present, `rules` is empty and `collect` is not used.
   */
  plan?(userId: string, slot: { findingType: string; subjectKey: string }, evaluationDate: string): Promise<SlotPlan | null>;
  /**
   * Writes the analysis's own projection of a finding in the same transaction as the finding (for example the
   * prediction rows of M7.2). Runs only when a finding is written, never for a withheld outcome unless it decides to.
   */
  project?(transaction: Prisma.TransactionClient, finding: ProjectedFinding): Promise<void>;
}

/** What one slot reads, decided when it is computed (M11.4): the rules it pins and how it collects. */
export interface SlotPlan {
  rules: readonly AnalysisRuleRef[];
  collect(context: CollectContext): Promise<void>;
}

/**
 * Thrown by an analysis when what it needs is not met, so that nothing at all is written: not even a finding saying
 * there is not enough, which would itself say that there is something to look for.
 */
export class NothingToKeep extends Error {
  constructor() {
    super('nothing is to be kept');
    this.name = 'NothingToKeep';
  }
}

export interface ProjectedFinding {
  id: string;
  userId: string;
  findingType: string;
  subjectKey: string;
  input: AnalysisRunInput;
  output: AnalysisRunOutput;
}

/**
 * A versioned, deterministic analysis (plan §3.5). A local analysis runs in this process and carries golden
 * fixtures that are replayed twice at registration and start-up.
 */
export interface AnalysisDefinition extends AnalysisDefinitionBase {
  runner?: 'LOCAL';
  run(input: AnalysisRunInput): AnalysisRunOutput;
  golden: readonly GoldenCase[];
}

/**
 * An analysis whose calculation runs in the intelligence service (M7.2). The service is deterministic and has
 * its own golden tests; this side proves the contract instead: `contractFixtures` names scenario files under
 * `contracts/intelligence/fixtures` whose requests and responses are replayed against the real service in CI
 * (not at start-up: the application does not depend on the service to boot). The runner is asynchronous and
 * must validate everything the service returns before it becomes an output.
 */
export interface ServiceAnalysisDefinition extends AnalysisDefinitionBase {
  runner: 'SERVICE';
  /**
   * `trace` (M11.4, D3) is told what the service says it used, beside the output. It is never part of the finding, its
   * result or its input hash.
   */
  runAsync(input: AnalysisRunInput, trace?: (records: ServiceTrace) => void): Promise<AnalysisRunOutput>;
  contractFixtures: readonly string[];
}

export type RegisteredAnalysis = AnalysisDefinition | ServiceAnalysisDefinition;

export const isServiceAnalysis = (definition: RegisteredAnalysis): definition is ServiceAnalysisDefinition =>
  definition.runner === 'SERVICE';
