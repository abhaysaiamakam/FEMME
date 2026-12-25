import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { withRevisionMarker } from '../health-records/record-markers.js';

import { AuditAction, Prisma, type HealthProfile } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PartialDateError, parsePartialDate } from '../health-records/partial-date.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { UpsertHealthProfileDto } from './dto/upsert-health-profile.dto.js';

const IDENTITY_FIELDS = ['displayName', 'dateOfBirth', 'countryCode'] as const;

/**
 * Identity section of the health profile (M1.5 stage A).
 * - Every read and write goes through AccessControlService (PROFILE scope).
 * - Writes carry server-set provenance and a revision context (ADR-041/043).
 * - The frozen legacy columns are never read into responses or written.
 */
/** API view of her identity: legacy columns are never exposed; the birth date is a civil date. */
export function healthProfileResponse(profile: HealthProfile) {
  return withRevisionMarker({
    id: profile.id,
    userId: profile.userId,
    displayName: profile.displayName,
    dateOfBirth: profile.birthDate ? profile.birthDate.toISOString().slice(0, 10) : null,
    dateOfBirthReviewRequired: profile.birthDateReviewRequired,
    countryCode: profile.countryCode,
    source: profile.source,
    verification: profile.verification,
    inputChannel: profile.inputChannel,
    revision: profile.revision,
    lastCorrectedAt: profile.lastCorrectedAt,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  });
}

@Injectable()
export class HealthProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  private async authorize(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    resourceId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'HEALTH_PROFILE',
      resourceId,
      action,
      requiredScope: 'PROFILE',
      purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
    });

    if (!decision.authorized) {
      throw new NotFoundException('Health profile not found');
    }
  }

  private toResponse(profile: HealthProfile) {
    return healthProfileResponse(profile);
  }


  private parseBirthDate(value: string | null | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    try {
      const date = parsePartialDate({ value, precision: 'DAY' }, { allowed: ['DAY'] });
      return new Date(date.sortKey()!); // DAY: the civil date at 00:00 UTC, stored as `date`
    } catch (error) {
      if (error instanceof PartialDateError) {
        throw new BadRequestException(`dateOfBirth: ${error.message}`);
      }
      throw error;
    }
  }

  async getMyProfile(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.healthProfile.findUnique({ where: { userId } });

      if (!profile) {
        throw new NotFoundException('Health profile not found');
      }

      await this.authorize(tx, userId, profile.userId, profile.id, 'READ');
      return this.toResponse(profile);
    });
  }

  async upsertMyProfile(userId: string, dto: UpsertHealthProfileDto) {
    const birthDate = this.parseBirthDate(dto.dateOfBirth);
    const supplied = IDENTITY_FIELDS.filter((field) => dto[field] !== undefined);

    if (supplied.length === 0) {
      throw new BadRequestException('At least one field must be supplied');
    }

    const values = {
      ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
      ...(birthDate !== undefined ? { birthDate, birthDateReviewRequired: false } : {}),
      ...(dto.countryCode !== undefined ? { countryCode: dto.countryCode } : {}),
    };

    try {
      return await this.write(userId, dto, values, supplied);
    } catch (error) {
      // Two first writes raced on the one-profile-per-user constraint: the
      // loser retries as an ordinary (revisioned) update.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.write(userId, dto, values, supplied);
      }
      throw error;
    }
  }

  private async write(
    userId: string,
    dto: UpsertHealthProfileDto,
    values: Prisma.HealthProfileUpdateInput,
    supplied: readonly string[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "HealthProfile" WHERE "userId" = ${userId} FOR UPDATE
      `;

      if (locked.length === 0) {
        if (dto.expectedRevision !== undefined) {
          throw new BadRequestException('expectedRevision applies to an existing profile');
        }

        const created = await tx.healthProfile.create({
          data: {
            ...(values as Omit<Prisma.HealthProfileUncheckedCreateInput, 'userId'>),
            userId,
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          },
        });

        await this.authorize(tx, userId, created.userId, created.id, 'CREATE');
        await this.auditService.record(
          {
            subjectId: created.userId,
            actorId: userId,
            action: AuditAction.CREATE,
            resourceType: 'HEALTH_PROFILE',
            resourceId: created.id,
            metadata: { operation: 'profile_created', changedFields: [...supplied].sort() },
          },
          tx,
        );

        return this.toResponse(created);
      }

      const existing = await tx.healthProfile.findUniqueOrThrow({ where: { userId } });
      await this.authorize(tx, userId, existing.userId, existing.id, 'UPDATE');

      if (existing.userId !== userId) {
        throw new ForbiddenException();
      }

      await preparePatientRevision(tx, {
        actorId: userId,
        existing,
        request: dto,
        changedFields: Object.keys(values),
      });

      const updated = await tx.healthProfile.update({ where: { id: existing.id }, data: values });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'HEALTH_PROFILE',
          resourceId: existing.id,
          metadata: { operation: 'profile_updated', changedFields: [...supplied].sort() },
        },
        tx,
      );

      return this.toResponse(updated);
    });
  }

  /**
   * Identity completeness (guidance only, never a gate). The per-section state
   * (IDN-018) is added by ProfileOverviewService in the same response.
   */
  async getCompleteness(userId: string) {
    // No identity record yet means nothing provided, never an error: completeness is guidance only (IDN-018).
    const profile = await this.getMyProfile(userId).catch((error: unknown) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    const fields = IDENTITY_FIELDS.map((key) => ({ key, value: profile ? profile[key] : null }));
    const completedFields = fields.filter((field) => field.value !== null && field.value !== '').map((field) => field.key);

    return {
      completed: completedFields.length,
      total: fields.length,
      percentage: Math.round((completedFields.length / fields.length) * 100),
      completedFields,
      missingFields: fields.filter((field) => !completedFields.includes(field.key)).map((field) => field.key),
    };
  }
}
