import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import { AuditAction, Prisma } from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { codeOptionalUnit } from '../units/unit-coding.js';
import { assertRecordDateOrder, dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { toLaboratoryValue } from '../health-records/laboratory-value.js';
import { preparePatientRevision, type RevisionRequestDto } from '../health-records/record-revision.js';
import { UpdateLaboratoryResultDto } from './dto/update-laboratory-result.dto.js';
import { assertNotSetAside, auditRestoredByDeletion, setAsideFor } from '../duplicates/set-aside.js';
import { LAB_TEST_TERMS } from '../vocabularies/laboratory-tests.js';
import { LAB_CODING_COLUMNS, candidatesFor, chooseLabTest, codeLabTest, rereadable } from './lab-test-coding.js';

/**
 * Laboratory results confirmed from documents (M2.2): read, patient
 * correction and deletion. Results are created only by document review
 * (medical-documents.service.ts). A correction or deletion never touches the
 * document, its extraction or the observation evidence (refinement F).
 */
/** Typed response mapper for a laboratory result (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function laboratoryResultResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  const base = withRevisionMarker(withDeclaredDates(row, 'LaboratoryResult', LAB_DATES));
  // M5.5: for a name that says too little (plain T3), the tests she could choose; nothing is chosen for her
  const named = row as unknown as { testName?: string; testMapping?: string };
  const candidates = named.testMapping === 'UNMAPPED' && named.testName ? candidatesFor(named.testName) : [];
  return { ...base, testCandidates: candidates.map((code) => ({ code, display: LAB_TEST_TERMS.find((term) => term.code === code)?.display ?? code })) };
}

/** The partial dates of a laboratory result (M2.8 stage B). */
const LAB_DATES = ['collected', 'reported'] as const;

/**
 * Newest collection first, a period ordered by its start; results with no collection date last (as before), then newest
 * saved. Each row's key is computed once.
 */
function sortByCollection<R extends { id: string; createdAt: Date }>(rows: R[]): R[] {
  return rows
    .map((row) => ({ row, key: storedDate(row as unknown as Record<string, unknown>, 'collected')?.sortKey() ?? Number.NEGATIVE_INFINITY }))
    .sort((a, b) => {
      if (a.key !== b.key) return a.key < b.key ? 1 : -1;
      const created = b.row.createdAt.getTime() - a.row.createdAt.getTime();
      return created !== 0 ? created : b.row.id.localeCompare(a.row.id);
    })
    .map((item) => item.row);
}

/** Columns the server derives from the unit and the name; they are not fields she changes and are not listed as changed. */
const DERIVED_UNIT_FIELDS: readonly string[] = ['unitCode', 'unitMapping', ...LAB_CODING_COLUMNS];

@Injectable()
export class LaboratoryResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  private purposeFor(actorId: string, ownerId: string): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeResult(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    resultId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'LAB_RESULT',
      resourceId: resultId,
      action,
      requiredScope: 'LAB_RESULTS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    // Unknown and inaccessible results look the same.
    if (!decision.authorized) {
      throw new NotFoundException('Laboratory result not found');
    }
  }

  async listMyResults(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'LAB_RESULT_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'LAB_RESULTS',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException('Unable to access laboratory results');
      }

      const rows = await tx.laboratoryResult.findMany({ where: { userId } });

      return sortByCollection(rows).map(laboratoryResultResponse);
    });
  }

  async getResult(actorId: string, resultId: string) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.laboratoryResult.findUnique({
        where: { id: resultId },
      });

      if (!result) {
        throw new NotFoundException('Laboratory result not found');
      }

      await this.authorizeResult(tx, actorId, result.userId, result.id, 'READ');

      return laboratoryResultResponse(result);
    });
  }

  private async lockResult(tx: Prisma.TransactionClient, resultId: string) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "LaboratoryResult" WHERE "id" = ${resultId} FOR UPDATE
    `;

    const existing =
      locked.length === 0
        ? null
        : await tx.laboratoryResult.findUnique({ where: { id: resultId } });

    if (!existing) {
      throw new NotFoundException('Laboratory result not found');
    }

    return existing;
  }

  async correctResult(
    actorId: string,
    resultId: string,
    dto: UpdateLaboratoryResultDto,
  ) {
    const fields = [
      'testName',
      'value',
      'unit',
      'referenceRange',
      'collectedAt',
      'collectedOn',
      'reportedAt',
      'reportedOn',
      'laboratoryName',
    ] as const;

    if (fields.every((field) => dto[field] === undefined)) {
      throw new BadRequestException('At least one field must be supplied');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockResult(tx, resultId);

      await this.authorizeResult(tx, actorId, existing.userId, existing.id, 'UPDATE');
      assertNotSetAside(existing);

      const optional = (value: string | null | undefined) =>
        value === undefined ? undefined : value?.trim() || null;
      const zone = await preferenceTimeZone(tx, existing.userId);
      const collected = requestDate('collected', dto, zone, storedDate(existing, 'collected'));
      const reported = requestDate('reported', dto, zone, storedDate(existing, 'reported'));

      const data: Prisma.LaboratoryResultUpdateInput = {
        ...(dto.testName !== undefined ? { testName: dto.testName } : {}),
        // M5.5 (D5): the name is read again when it changes, or when it was never read; never over her own choice
        ...((dto.testName !== undefined || existing.testMapping === 'LEGACY_UNCHECKED') && rereadable(existing.testMapping)
          ? codeLabTest(dto.testName ?? existing.testName)
          : {}),
        // The reported text decides the column; the other one is cleared.
        ...(dto.value !== undefined ? toLaboratoryValue(dto.value) : {}),
        ...(dto.unit !== undefined ? { unit: optional(dto.unit), ...codeOptionalUnit(optional(dto.unit)) } : {}),
        ...(dto.referenceRange !== undefined
          ? { referenceRange: optional(dto.referenceRange) }
          : {}),
        ...(collected !== undefined ? recordDateColumns('collected', collected) : {}),
        ...(reported !== undefined ? recordDateColumns('reported', reported) : {}),
        ...(dto.laboratoryName !== undefined
          ? { laboratoryName: optional(dto.laboratoryName) }
          : {}),
      };

      // Refused only when certainly reported before collected (D7).
      assertRecordDateOrder(
        collected !== undefined ? collected : storedDate(existing, 'collected'),
        reported !== undefined ? reported : storedDate(existing, 'reported'),
        'A result cannot be reported before it was collected',
      );

      // The edit lists name the date she sent, not the columns that hold it, and leave out derived unit columns.
      const dates = dateEditFields(dto, LAB_DATES);
      const editedFields = [
        ...Object.keys(data).filter((field) => !DERIVED_UNIT_FIELDS.includes(field) && !dates.columns.includes(field)),
        ...dates.sent,
      ];

      // Revision context for the database trigger (ADR-043). Provenance,
      // verification and evidence links are not part of `data`; the database
      // also refuses changing them in a patient edit.
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: editedFields,
      });

      const updated = await tx.laboratoryResult.update({
        where: { id: resultId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'LAB_RESULT',
          resourceId: resultId,
          metadata: {
            operation: 'laboratory_result_updated',
            changedFields: [...editedFields].sort(),
          },
        },
        tx,
      );

      return laboratoryResultResponse(updated);
    });
  }

  /**
   * Her own choice of test for a result (M5.5, D4): one of the vocabulary's current tests, or null to say it is none of
   * them. The printed name is not changed. It is an edit of her record, with a revision.
   */
  async chooseTest(actorId: string, resultId: string, code: string | null, dto: RevisionRequestDto) {
    const coding = chooseLabTest(code);
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockResult(tx, resultId);
      await this.authorizeResult(tx, actorId, existing.userId, existing.id, 'UPDATE');
      assertNotSetAside(existing);
      if (existing.testMapping === coding.testMapping && existing.testCode === coding.testCode) return laboratoryResultResponse(existing);
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: ['testCode'] });
      const updated = await tx.laboratoryResult.update({ where: { id: resultId }, data: coding });
      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'LAB_RESULT',
          resourceId: resultId,
          metadata: { operation: 'laboratory_result_test_chosen', testCode: coding.testCode, testMapping: coding.testMapping },
        },
        tx,
      );
      return laboratoryResultResponse(updated);
    });
  }

  /** M5.5: she links a result to one of her own conditions, or unlinks it (DOC-055). An edit of her record, with a revision. */
  async linkCondition(actorId: string, resultId: string, conditionId: string | null, dto: RevisionRequestDto) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockResult(tx, resultId);
      await this.authorizeResult(tx, actorId, existing.userId, existing.id, 'UPDATE');
      assertNotSetAside(existing);
      // only one of her own conditions; another account's answers as a missing one
      if (conditionId && !(await tx.medicalCondition.findFirst({ where: { id: conditionId, userId: existing.userId }, select: { id: true } }))) {
        throw new NotFoundException('Condition not found');
      }
      if (existing.conditionId === conditionId) return laboratoryResultResponse(existing);
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: ['conditionId'] });
      const updated = await tx.laboratoryResult.update({ where: { id: resultId }, data: { conditionId } });
      await this.auditService.record(
        { subjectId: existing.userId, actorId, action: AuditAction.UPDATE, resourceType: 'LAB_RESULT', resourceId: resultId, metadata: { operation: conditionId ? 'laboratory_result_condition_linked' : 'laboratory_result_condition_unlinked' } },
        tx,
      );
      return laboratoryResultResponse(updated);
    });
  }

  async deleteResult(actorId: string, resultId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockResult(tx, resultId);

      await this.authorizeResult(tx, actorId, existing.userId, existing.id, 'DELETE');

      // Deletes the health record and (by trigger) its revisions. The source
      // document, extraction, observation and review history are evidence and
      // stay; the observation then reports that its record was removed.
      const restored = await setAsideFor(tx, 'LABORATORY_RESULT', [resultId]);
      await tx.laboratoryResult.delete({ where: { id: resultId } });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'LAB_RESULT',
          resourceId: resultId,
          metadata: {
            operation: 'laboratory_result_deleted',
          },
        },
        tx,
      );

      await auditRestoredByDeletion(tx, this.auditService, 'LABORATORY_RESULT', actorId, restored);

      return { id: resultId, deleted: true };
    });
  }
}
