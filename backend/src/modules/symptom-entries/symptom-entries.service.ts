
import { assertRecordDateOrder, dateEditFields, newestStartFirst, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { TERM_CODING_COLUMNS, chooseTerms, codeTerm } from '../vocabularies/term-coding.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  Prisma,
  RecordSource,
  SymptomSeverity,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateSymptomEntryDto } from './dto/create-symptom-entry.dto.js';
import { UpdateSymptomEntryDto } from './dto/update-symptom-entry.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { assertNotSetAside, auditRestoredByDeletion, setAsideFor } from '../duplicates/set-aside.js';

/** Typed response mapper for a symptom entry (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function symptomEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'SymptomEntry', SYMPTOM_DATES));
}

/** The partial dates of a symptom (M2.8 stage C). A start is always stated, possibly as UNKNOWN. */
const SYMPTOM_DATES = ['started', 'ended'] as const;

/** Where it hurts, as she chose it; never worked out from her words. */
function painPlaces(codes: string[] | null | undefined) {
  const chosen = chooseTerms('pain-location', codes);
  return { painLocations: chosen.codes, painLocationsVersion: chosen.version };
}

@Injectable()
export class SymptomEntriesService {
  private static readonly MAX_ASSOCIATED_FACTORS_LENGTH = 16_384;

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

  private async authorizeSymptom(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    symptomId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'SYMPTOM_ENTRY',
      resourceId: symptomId,
      action,
      requiredScope: 'SYMPTOMS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    // Avoid disclosing another user's health records.
    if (!decision.authorized) {
      throw new NotFoundException('Symptom entry not found');
    }
  }

  private normalizeAssociatedFactors(
    value: Record<string, unknown> | null | undefined,
  ): Prisma.InputJsonValue | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }

    let serialized: string;

    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new BadRequestException(
        'Invalid associatedFactors data',
      );
    }

    if (
      !serialized ||
      serialized.length >
        SymptomEntriesService.MAX_ASSOCIATED_FACTORS_LENGTH
    ) {
      throw new BadRequestException(
        'associatedFactors exceeds the permitted size',
      );
    }

    try {
      return JSON.parse(serialized) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException(
        'Invalid associatedFactors data',
      );
    }
  }

  private async assertConditionOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    conditionId: string,
  ): Promise<void> {
    const condition = await tx.medicalCondition.findFirst({
      where: {
        id: conditionId,
        userId,
      },
      select: { id: true },
    });

    if (!condition) {
      throw new BadRequestException(
        'conditionId must reference a condition belonging to the authenticated user',
      );
    }
  }

  async listMySymptoms(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'SYMPTOM_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'SYMPTOMS',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException(
          'Unable to access symptom records',
        );
      }

      const rows = await tx.symptomEntry.findMany({ where: { userId } });

      return newestStartFirst(rows, 'started').map(symptomEntryResponse);
    });
  }

  async getSymptom(actorId: string, symptomId: string) {
    return this.prisma.$transaction(async (tx) => {
      const symptom = await tx.symptomEntry.findUnique({
        where: { id: symptomId },
      });

      if (!symptom) {
        throw new NotFoundException('Symptom entry not found');
      }

      await this.authorizeSymptom(
        tx,
        actorId,
        symptom.userId,
        symptom.id,
        'READ',
      );

      return symptomEntryResponse(symptom);
    });
  }

  async createSymptom(
    userId: string,
    dto: CreateSymptomEntryDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'QUICK_LOG' | 'TEXT' = 'FORM',
    /** More to write in the same transaction as the new entry (M10.3: a migraine episode). */
    within?: (tx: Prisma.TransactionClient, created: { id: string }) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.conditionId) {
        await this.assertConditionOwnership(
          tx,
          userId,
          dto.conditionId,
        );
      }

      const zone = await preferenceTimeZone(tx, userId);
      const started = requestDate('started', dto, zone);
      const ended = requestDate('ended', dto, zone) ?? null;

      if (!started) {
        throw new BadRequestException('A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it');
      }

      // Refused only when certainly reversed (D7); for two instants this is the rule as before.
      assertRecordDateOrder(started, ended, 'endedAt cannot be earlier than startedAt');

      const associatedFactors =
        this.normalizeAssociatedFactors(dto.associatedFactors);

      const symptom = await tx.symptomEntry.create({
        data: {
          userId,
          name: dto.name,
          // The vocabulary reading of the name (M2.3); the name stays as she wrote it.
          ...codeTerm('symptom', dto.name, dto.termCode),
          description: dto.description?.trim() || null,
          severity: dto.severity ?? null,
          bodyLocation: dto.bodyLocation?.trim() || null,
          painScore: dto.painScore ?? null,
          ...painPlaces(dto.painLocations),
          ...recordDateColumns('started', started),
          ...recordDateColumns('ended', ended),
          conditionId: dto.conditionId ?? null,
          impact: dto.impact?.trim() || null,
          ...(associatedFactors !== undefined
            ? { associatedFactors }
            : {}),

          // Provenance is assigned by the server workflow (ADR-041).
          ...(channel === 'QUICK_LOG' ? WORKFLOW_PROVENANCE.patientQuickLog : channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });

      await this.authorizeSymptom(
        tx,
        userId,
        symptom.userId,
        symptom.id,
        'CREATE',
      );

      await this.auditService.record(
        {
          subjectId: symptom.userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'SYMPTOM_ENTRY',
          resourceId: symptom.id,
          metadata: {
            operation: 'symptom_entry_created',
            changedFields: [
              'name',
              ...(dto.termCode !== undefined ? ['termCode'] : []),
              ...(dto.painScore !== undefined ? ['painScore'] : []),
              ...(dto.painLocations !== undefined ? ['painLocations'] : []),
              'description',
              'severity',
              'bodyLocation',
              'startedAt',
              'endedAt',
              ...dateEditFields(dto, SYMPTOM_DATES).sent.filter((field) => field.endsWith('On')),
              'impact',
              ...(dto.conditionId ? ['conditionId'] : []),
              ...(dto.associatedFactors !== undefined
                ? ['associatedFactors']
                : []),
            ].sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, symptom.id);
      await within?.(tx, symptom);

      return symptomEntryResponse(symptom);
    });
  }

  async updateSymptom(
    actorId: string,
    symptomId: string,
    dto: UpdateSymptomEntryDto,
  ) {
    const hasChanges =
      dto.name !== undefined ||
      dto.termCode !== undefined ||
      dto.description !== undefined ||
      dto.severity !== undefined ||
      dto.bodyLocation !== undefined ||
      dto.painScore !== undefined ||
      dto.painLocations !== undefined ||
      dto.startedAt !== undefined ||
      dto.startedOn !== undefined ||
      dto.endedAt !== undefined ||
      dto.endedOn !== undefined ||
      dto.conditionId !== undefined ||
      dto.associatedFactors !== undefined ||
      dto.impact !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent updates and deletes of this symptom.
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "SymptomEntry"
        WHERE "id" = ${symptomId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Symptom entry not found');
      }

      const existing = await tx.symptomEntry.findUnique({
        where: { id: symptomId },
      });

      if (!existing) {
        throw new NotFoundException('Symptom entry not found');
      }

      await this.authorizeSymptom(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );
      assertNotSetAside(existing);

      if (
        dto.conditionId !== undefined &&
        dto.conditionId !== null
      ) {
        await this.assertConditionOwnership(
          tx,
          existing.userId,
          dto.conditionId,
        );
      }

      const zone = await preferenceTimeZone(tx, existing.userId);
      const started = requestDate('started', dto, zone, storedDate(existing, 'started'));
      const ended = requestDate('ended', dto, zone, storedDate(existing, 'ended'));

      if (started === null) {
        throw new BadRequestException('A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it');
      }

      assertRecordDateOrder(
        started ?? storedDate(existing, 'started'),
        ended !== undefined ? ended : storedDate(existing, 'ended'),
        'endedAt cannot be earlier than startedAt',
      );

      const associatedFactors =
        this.normalizeAssociatedFactors(dto.associatedFactors);

      // Sending the same places again changes nothing (a symptom from before pain was recorded has none).
      const places = dto.painLocations !== undefined && JSON.stringify(dto.painLocations ?? []) !== JSON.stringify(existing.painLocations ?? []);

      const data: Prisma.SymptomEntryUncheckedUpdateInput = {
        ...(dto.painScore !== undefined ? { painScore: dto.painScore } : {}),
        ...(places ? painPlaces(dto.painLocations) : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        // Re-read when the text or the chosen term changes (derived, never supplied directly).
        // (Sending the same name again changes nothing, so an unchanged legacy row stays as it was.)
        ...((dto.name !== undefined && dto.name !== existing.name) || dto.termCode !== undefined
          ? codeTerm('symptom', dto.name ?? existing.name, dto.termCode)
          : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.severity !== undefined
          ? { severity: dto.severity }
          : {}),
        ...(dto.bodyLocation !== undefined
          ? { bodyLocation: dto.bodyLocation?.trim() || null }
          : {}),
        ...(started !== undefined ? recordDateColumns('started', started) : {}),
        ...(ended !== undefined ? recordDateColumns('ended', ended) : {}),
        ...(dto.conditionId !== undefined
          ? { conditionId: dto.conditionId }
          : {}),
        ...(dto.impact !== undefined
          ? { impact: dto.impact?.trim() || null }
          : {}),
        ...(dto.associatedFactors !== undefined
          ? {
              associatedFactors:
                dto.associatedFactors === null
                  ? Prisma.DbNull
                  : associatedFactors!,
            }
          : {}),
      };

      // The coding columns are derived: she edited `termCode` only when she sent it.
      const dates = dateEditFields(dto, SYMPTOM_DATES);
      const userFields = [
        ...Object.keys(data).filter((field) => !TERM_CODING_COLUMNS.includes(field) && !dates.columns.includes(field) && field !== 'painLocationsVersion'),
        ...dates.sent,
        ...(dto.termCode !== undefined ? ['termCode'] : []),
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: userFields,
      });

      const updated = await tx.symptomEntry.update({
        where: { id: symptomId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'SYMPTOM_ENTRY',
          resourceId: symptomId,
          metadata: {
            operation: 'symptom_entry_updated',
            changedFields: [...userFields].sort(),
          },
        },
        tx,
      );

      return symptomEntryResponse(updated);
    });
  }

  async deleteSymptom(actorId: string, symptomId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "SymptomEntry"
        WHERE "id" = ${symptomId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Symptom entry not found');
      }

      const existing = await tx.symptomEntry.findUnique({
        where: { id: symptomId },
      });

      if (!existing) {
        throw new NotFoundException('Symptom entry not found');
      }

      await this.authorizeSymptom(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'DELETE',
      );

      await recordOfflineChange(tx, 'DELETE', existing);
      const restored = await setAsideFor(tx, 'SYMPTOM', [symptomId]);
      await tx.symptomEntry.delete({
        where: { id: symptomId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'SYMPTOM_ENTRY',
          resourceId: symptomId,
          metadata: {
            operation: 'symptom_entry_deleted',
          },
        },
        tx,
      );

      await auditRestoredByDeletion(tx, this.auditService, 'SYMPTOM', actorId, restored);


      return {
        id: symptomId,
        deleted: true,
      };
    });
  }
}
