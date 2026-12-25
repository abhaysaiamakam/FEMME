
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
  DocumentType,
  MedicationStatus,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateMedicationDto } from './dto/create-medication.dto.js';
import { UpdateMedicationDto } from './dto/update-medication.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { assertRecordDateOrder, dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { DERIVED_MEDICATION_COLUMNS, describeSchedule, resolveDose, resolveForm, resolveRoute } from './dose-coding.js';
import { assertNotPartnerDocument } from '../fertility/partner-documents.js';

/** Typed response mapper for a medication (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function medicationResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'Medication', MEDICATION_DATES));
}

/** The partial dates of a medication (M2.8 stage B). */
const MEDICATION_DATES = ['prescribed', 'started', 'ended'] as const;

/** Edit lists name the date she sent, not the five columns that hold it. */
function withoutDateColumns(fields: string[]): string[] {
  const { columns } = dateEditFields({}, MEDICATION_DATES);
  return fields.filter((field) => !columns.includes(field));
}

/** Columns the server writes from what she sent; they are not listed as fields she edited. */
const SENT_DOSE_FIELDS = ['doseAmount', 'doseUnit', 'dosage', 'dosageUnit', 'route', 'routeCode', 'formCode'] as const;

/** The fields of the request that she actually sent, in the names she used (the derived columns are left out of the edit lists). */
function sentFields(dto: Record<string, unknown>, columns: string[]): string[] {
  const data = columns.filter((field) => !DERIVED_MEDICATION_COLUMNS.includes(field));
  const sent = SENT_DOSE_FIELDS.filter((field) => dto[field] !== undefined);
  return [...new Set([...data, ...sent])];
}

/** Frequency is the schedule's (MED-003): the medication carries a summary derived from its active schedules, the legacy text stays as it was. */
async function withDerivedFrequency<R extends { id: string }>(tx: Prisma.TransactionClient, rows: R[]) {
  const schedules = rows.length === 0
    ? []
    : await tx.medicationSchedule.findMany({
        where: { medicationId: { in: rows.map((row) => row.id) }, isActive: true },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        select: { id: true, medicationId: true, frequencyType: true, timesOfDay: true, daysOfWeek: true, intervalDays: true },
      });

  return rows.map((row) => {
    const own = schedules.filter((schedule) => schedule.medicationId === row.id);
    return {
      ...row,
      derivedFrequency: {
        text: own.length > 0 ? own.map((schedule) => describeSchedule(schedule)).join('; ') : null,
        schedules: own.map((schedule) => ({ id: schedule.id, frequencyType: schedule.frequencyType, text: describeSchedule(schedule) })),
      },
    };
  });
}

/** The legacy free-text frequency is no longer an input (D7): how often is the schedule's. */
function refuseLegacyFrequency(dto: { frequency?: string | null }): void {
  if (dto.frequency !== undefined && dto.frequency !== null) {
    throw new BadRequestException('frequency text is read-only: record how often with a schedule (POST /health/medications/:id/schedules)');
  }
}

@Injectable()
export class MedicationsService {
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

  private async authorizeMedication(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    medicationId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEDICATION',
      resourceId: medicationId,
      action,
      requiredScope: 'MEDICATIONS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new NotFoundException('Medication not found');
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

  private async assertPrescriptionDocumentOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    documentId: string,
  ): Promise<void> {
    // Held until commit, so that its type cannot change under the link being made (M5.2).
    await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} AND "userId" = ${userId} FOR SHARE`;
    const document = await tx.medicalDocument.findFirst({
      where: {
        id: documentId,
        userId,
        type: DocumentType.PRESCRIPTION,
      },
      select: { id: true },
    });

    if (!document) {
      throw new BadRequestException(
        'prescriptionDocumentId must reference a prescription document belonging to the authenticated user',
      );
    }

    // M7.5 D4: nothing of her partner's document enters her records, not even as a prescription's source.
    await assertNotPartnerDocument(tx, documentId, { alreadyLocked: true });
  }

  private normalizeText(value: string | null | undefined): string | null {
    if (value === undefined || value === null) {
      return null;
    }

    return value.trim() || null;
  }

  async listMyMedications(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'MEDICATION_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'MEDICATIONS',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException('Unable to access medications');
      }

      const rows = await tx.medication.findMany({
        where: { userId },
        orderBy: [
          { updatedAt: 'desc' },
          { id: 'desc' },
        ],
      });

      return (await withDerivedFrequency(tx, rows)).map(medicationResponse);
    });
  }

  async getMedication(actorId: string, medicationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const medication = await tx.medication.findUnique({
        where: { id: medicationId },
      });

      if (!medication) {
        throw new NotFoundException('Medication not found');
      }

      await this.authorizeMedication(
        tx,
        actorId,
        medication.userId,
        medication.id,
        'READ',
      );

      return medicationResponse((await withDerivedFrequency(tx, [medication]))[0]);
    });
  }

  async createMedication(userId: string, dto: CreateMedicationDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    return this.prisma.$transaction(async (tx) => {
      if (dto.conditionId) {
        await this.assertConditionOwnership(
          tx,
          userId,
          dto.conditionId,
        );
      }

      if (dto.prescriptionDocumentId) {
        await this.assertPrescriptionDocumentOwnership(
          tx,
          userId,
          dto.prescriptionDocumentId,
        );
      }

      const zone = await preferenceTimeZone(tx, userId);
      const prescribed = requestDate('prescribed', dto, zone) ?? null;
      const started = requestDate('started', dto, zone) ?? null;
      const ended = requestDate('ended', dto, zone) ?? null;

      // Refused only when certainly reversed (D7); for two instants this is the rule as before.
      assertRecordDateOrder(started, ended, 'endedAt cannot be earlier than startedAt');

      const data: Prisma.MedicationUncheckedCreateInput = {
        userId,
        name: dto.name.trim(),
        brandName: this.normalizeText(dto.brandName),
        activeIngredient: this.normalizeText(dto.activeIngredient),
        formulation: this.normalizeText(dto.formulation),
        strength: this.normalizeText(dto.strength),
        // Dose, route and form are structured and authoritative; the legacy text is derived from them (M2.3, D7).
        ...resolveDose(dto),
        ...resolveRoute(dto),
        ...resolveForm(dto),
        reasonText: this.normalizeText(dto.reasonText),
        instructions: this.normalizeText(dto.instructions),
        prescribedBy: this.normalizeText(dto.prescribedBy),
        ...recordDateColumns('prescribed', prescribed),
        conditionId: dto.conditionId ?? null,
        prescriptionDocumentId: dto.prescriptionDocumentId ?? null,
        ...recordDateColumns('started', started),
        ...recordDateColumns('ended', ended),
        status: dto.status ?? MedicationStatus.ACTIVE,
        ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
      };

      refuseLegacyFrequency(dto);

      const medication = await tx.medication.create({ data });

      await this.authorizeMedication(
        tx,
        userId,
        medication.userId,
        medication.id,
        'CREATE',
      );

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'MEDICATION',
          resourceId: medication.id,
          metadata: {
            operation: 'medication_created',
            changedFields: [
              ...new Set([
                ...sentFields(dto as unknown as Record<string, unknown>, withoutDateColumns(Object.keys(data).filter((field) => field !== 'userId'))),
                'prescribedAt',
                'startedAt',
                'endedAt',
                ...dateEditFields(dto, MEDICATION_DATES).sent,
              ]),
            ].sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, medication.id);

      return medicationResponse((await withDerivedFrequency(tx, [medication]))[0]);
    });
  }

  async updateMedication(
    actorId: string,
    medicationId: string,
    dto: UpdateMedicationDto,
  ) {
    const mutableFields = [
      'name',
      'brandName',
      'activeIngredient',
      'formulation',
      'strength',
      'dosage',
      'dosageUnit',
      'doseAmount',
      'doseUnit',
      'frequency',
      'route',
      'routeCode',
      'formCode',
      'reasonText',
      'instructions',
      'prescribedBy',
      'prescribedAt',
      'prescribedOn',
      'conditionId',
      'prescriptionDocumentId',
      'startedAt',
      'startedOn',
      'endedAt',
      'endedOn',
      'status',
    ] as const;

    const hasChanges = mutableFields.some(
      (field) => dto[field] !== undefined,
    );

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Medication"
        WHERE "id" = ${medicationId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication not found');
      }

      const existing = await tx.medication.findUnique({
        where: { id: medicationId },
      });

      if (!existing) {
        throw new NotFoundException('Medication not found');
      }

      await this.authorizeMedication(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );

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

      if (
        dto.prescriptionDocumentId !== undefined &&
        dto.prescriptionDocumentId !== null
      ) {
        await this.assertPrescriptionDocumentOwnership(
          tx,
          existing.userId,
          dto.prescriptionDocumentId,
        );
      }

      const zone = await preferenceTimeZone(tx, existing.userId);
      const prescribed = requestDate('prescribed', dto, zone, storedDate(existing, 'prescribed'));
      const started = requestDate('started', dto, zone, storedDate(existing, 'started'));
      const ended = requestDate('ended', dto, zone, storedDate(existing, 'ended'));

      assertRecordDateOrder(
        started !== undefined ? started : storedDate(existing, 'started'),
        ended !== undefined ? ended : storedDate(existing, 'ended'),
        'endedAt cannot be earlier than startedAt',
      );

      refuseLegacyFrequency(dto);

      const data: Prisma.MedicationUncheckedUpdateInput = {
        ...(dto.name !== undefined
          ? { name: dto.name.trim() }
          : {}),
        ...(dto.brandName !== undefined
          ? { brandName: this.normalizeText(dto.brandName) }
          : {}),
        ...(dto.activeIngredient !== undefined
          ? { activeIngredient: this.normalizeText(dto.activeIngredient) }
          : {}),
        ...(dto.formulation !== undefined
          ? { formulation: this.normalizeText(dto.formulation) }
          : {}),
        ...(dto.strength !== undefined
          ? { strength: this.normalizeText(dto.strength) }
          : {}),
        ...resolveDose(dto),
        ...resolveRoute(dto),
        ...resolveForm(dto),
        ...(dto.reasonText !== undefined
          ? { reasonText: this.normalizeText(dto.reasonText) }
          : {}),
        ...(dto.instructions !== undefined
          ? { instructions: this.normalizeText(dto.instructions) }
          : {}),
        ...(dto.prescribedBy !== undefined
          ? { prescribedBy: this.normalizeText(dto.prescribedBy) }
          : {}),
        ...(prescribed !== undefined ? recordDateColumns('prescribed', prescribed) : {}),
        ...(dto.conditionId !== undefined
          ? { conditionId: dto.conditionId }
          : {}),
        ...(dto.prescriptionDocumentId !== undefined
          ? { prescriptionDocumentId: dto.prescriptionDocumentId }
          : {}),
        ...(started !== undefined ? recordDateColumns('started', started) : {}),
        ...(ended !== undefined ? recordDateColumns('ended', ended) : {}),
        ...(dto.status !== undefined
          ? { status: dto.status }
          : {}),
      };

      const editedFields = [
        ...new Set([
          ...sentFields(dto as unknown as Record<string, unknown>, withoutDateColumns(Object.keys(data))),
          ...dateEditFields(dto, MEDICATION_DATES).sent,
        ]),
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: editedFields,
        statusFields: ['status', 'endedAt', 'endedOn'],
      });

      const updated = await tx.medication.update({
        where: { id: medicationId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          metadata: {
            operation: 'medication_updated',
            changedFields: [...editedFields].sort(),
          },
        },
        tx,
      );

      return medicationResponse((await withDerivedFrequency(tx, [updated]))[0]);
    });
  }

  async deleteMedication(actorId: string, medicationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Medication"
        WHERE "id" = ${medicationId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication not found');
      }

      const existing = await tx.medication.findUnique({
        where: { id: medicationId },
      });

      if (!existing) {
        throw new NotFoundException('Medication not found');
      }

      await this.authorizeMedication(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'DELETE',
      );

      await tx.medication.delete({
        where: { id: medicationId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          metadata: {
            operation: 'medication_deleted',
          },
        },
        tx,
      );

      return {
        id: medicationId,
        deleted: true,
      };
    });
  }
}
