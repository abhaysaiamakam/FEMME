import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AnalysisRunInput, AnalysisRunOutput, ProjectedFinding, RegisteredAnalysis } from './analysis-definition.js';
import { DeletedSinceStarted, deletionGeneration, findingSlotLock } from './deletion-generation.js';
import type { Contributor } from './evidence/types.js';
import { recordRevisions } from './evidence/record-revisions.js';
import { computeInputHash } from './input-hash.js';
import { assertValidOutput } from './output-validation.js';

export interface WriteFindingCommand {
  userId: string;
  definition: RegisteredAnalysis;
  input: AnalysisRunInput;
  output: AnalysisRunOutput;
  /** Rule versions used, in the order of `input.rules`; each is pinned to the finding (CXI-046). */
  ruleVersionIds: string[];
  /** What it counted and left out (M11.4), or null when that cannot be stated. */
  evidence?: Contributor[] | null;
  /** The deletion generation read when this calculation started (M11.4 Amendment 2). */
  generation: number;
}

const EVIDENCE_BATCH = 2_000;

/** True when the database refused the commit because an input changed while the finding was being written. */
export function isInputChangedDuringCalculation(error: unknown): boolean {
  const e = error as {
    code?: string;
    message?: string;
    meta?: { driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } };
  };
  const cause = e?.meta?.driverAdapterError?.cause;
  return (
    cause?.originalCode === '40001' ||
    cause?.kind === 'TransactionWriteConflict' ||
    e?.code === 'P2034' ||
    (typeof e?.message === 'string' && e.message.includes('TransactionWriteConflict'))
  );
}

/**
 * The only writer of findings (plan §4). It stores the finding with the exact inputs it read and the
 * rule versions it used, and supersedes the previous live finding of the same slot in the same
 * transaction. The database does the rest: it refuses a finding whose inputs changed during the
 * calculation, a second live finding for a slot, an unapproved rule pin, and any later change to the content.
 */
@Injectable()
export class FindingWriter {
  constructor(private readonly prisma: PrismaService) {}

  async write(command: WriteFindingCommand): Promise<{ id: string; supersededId: string | null }> {
    const { userId, definition, input, output, ruleVersionIds, evidence, generation } = command;
    assertValidOutput(definition, input.findingType, output);
    // a planned analysis states its rules per slot, and never none; any other states them once
    const declared = definition.plan ? Math.max(input.rules.length, 1) : definition.rules.length;
    if (ruleVersionIds.length !== declared || input.rules.length !== declared) {
      throw new Error('Every declared rule must be resolved and pinned');
    }
    const inputHash = computeInputHash(definition, input);

    return this.prisma.$transaction(
      async (tx) => {
        // The same slot lock the database's commit check takes: concurrent writers of one slot are serialised.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${findingSlotLock(userId, definition.key, input.findingType, input.subjectKey)}, 0))`;
        // Deleted while this was being calculated: it was made from what she had asked to be rid of, so nothing is kept.
        if ((await deletionGeneration(tx, userId, definition.key)) !== generation) throw new DeletedSinceStarted();
        const previous = await tx.finding.findFirst({
          where: { userId, analysisKey: definition.key, findingType: input.findingType, subjectKey: input.subjectKey, status: { in: ['CURRENT', 'STALE'] } },
          select: { id: true },
        });

        const inputs: Prisma.FindingInputCreateWithoutFindingInput[] = [
          ...input.records.map((record) => ({
            user: { connect: { id: userId } },
            recordTable: record.table,
            recordId: record.id,
            wholeTable: false,
            recordRevision: record.revision,
            observedFingerprint: record.fingerprint,
          })),
          ...input.tables.map((table) => ({
            user: { connect: { id: userId } },
            recordTable: table.table,
            recordId: null,
            wholeTable: true,
            recordRevision: null,
            observedFingerprint: table.fingerprint,
          })),
        ];

        const base = {
          user: { connect: { id: userId } },
          analysisKey: definition.key,
          analysisVersion: definition.version,
          findingType: input.findingType,
          subjectKey: input.subjectKey,
          contentClass: definition.contentClass,
          outcome: output.outcome,
          insufficientReasons: output.outcome === 'INSUFFICIENT_DATA' ? output.reasons : [],
          result: output.outcome === 'RESULT' ? (output.result as Prisma.InputJsonObject) : undefined,
          dataQuality: output.dataQuality as Prisma.InputJsonObject,
          missingInformation: output.missingInformation,
          limitations: output.limitations,
          uncertainty: output.uncertainty as Prisma.InputJsonObject,
          inputHash,
          declaredInputs: inputs.length,
          declaredPins: ruleVersionIds.length,
          consentPurpose: definition.purpose,
        };

        const created = await tx.finding.create({
          data: {
            ...base,
            inputs: { create: inputs },
            pins: { create: ruleVersionIds.map((id) => ({ ruleVersion: { connect: { id } } })) },
          },
          select: { id: true },
        });

        // M11.4: identifiers and codes only, with the revision each record had
        if (evidence) {
          const revisions = await recordRevisions(tx, userId, evidence);
          await tx.findingEvidenceSet.create({ data: { findingId: created.id, userId, evaluationDate: new Date(`${input.evaluationDate}T00:00:00.000Z`), declaredRows: evidence.length } });
          for (let start = 0; start < evidence.length; start += EVIDENCE_BATCH) {
            await tx.findingEvidence.createMany({
              data: evidence.slice(start, start + EVIDENCE_BATCH).map((item) => ({
                findingId: created.id, userId, recordTable: item.table, recordId: item.recordId, recordRevision: revisions.get(`${item.table}:${item.recordId}`) ?? null,
                role: item.role, reason: item.reason, countKey: item.count, unit: item.unit,
              })),
            });
          }
        }

        // The analysis's own projection (for example prediction rows) commits or rolls back with the finding.
        if (definition.project) {
          const projected: ProjectedFinding = { id: created.id, userId, findingType: input.findingType, subjectKey: input.subjectKey, input, output };
          await definition.project(tx, projected);
        }

        if (previous) {
          await tx.finding.update({ where: { id: previous.id }, data: { status: 'SUPERSEDED', supersededById: created.id } });
        }
        return { id: created.id, supersededId: previous?.id ?? null };
      },
      // read-committed, so that the generation read after the lock sees a deletion that committed while it waited
      { timeout: 20_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
