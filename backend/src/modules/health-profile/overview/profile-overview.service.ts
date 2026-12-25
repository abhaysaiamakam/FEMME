import { BadRequestException, NotFoundException, Injectable } from '@nestjs/common';
import { withProvenance } from '../../health-records/record-markers.js';
import { medicationResponse } from '../../medications/medications.service.js';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { ConditionStatus, HealthEventType, type Prisma } from '../../../generated/prisma/client.js';
import { AccessControlService } from '../../access-control/access-control.service.js';
import type { PermissionScope } from '../../access-control/constants/permission-scopes.js';
import { healthEventResponse } from '../../health-events/health-events.service.js';
import { medicalConditionResponse } from '../../medical-conditions/medical-conditions.service.js';
import { readRecordDate } from '../../health-records/record-dates.js';
import { healthProfileResponse } from '../health-profile.service.js';
import { ProfileSectionsService } from '../sections/profile-sections.service.js';
import { ASSERTION_SCOPES, type AssertionSection } from '../sections/section-definitions.js';

type Tx = Prisma.TransactionClient;

/** Events that belong to medical history (plan §3.1, §3.8): never DIAGNOSIS events. */
export const MEDICAL_HISTORY_EVENT_TYPES: readonly HealthEventType[] = [
  HealthEventType.PROCEDURE,
  HealthEventType.TREATMENT,
  HealthEventType.HOSPITAL_ADMISSION,
];

/** Lifestyle fields that make the section provided (the same fields the supersede trigger reads). */
const LIFESTYLE_FIELDS = [
  'activityLevel', 'dietPattern', 'dietDetail', 'typicalSleepHours', 'sleepQuality',
  'smokingStatus', 'alcoholUse', 'occupationStress', 'occupationNote',
] as const;

/** Sections with a completeness state (plan §3.8). Family history and lifestyle are optional. */
const COMPLETENESS_SECTIONS: ReadonlyArray<{ section: AssertionSection; optional: boolean }> = [
  { section: 'ALLERGIES', optional: false },
  { section: 'MEDICAL_HISTORY', optional: false },
  { section: 'REPRODUCTIVE_HISTORY', optional: false },
  { section: 'PREGNANCIES', optional: false },
  { section: 'CONTRACEPTION', optional: false },
  { section: 'FAMILY_HISTORY', optional: true },
  { section: 'LIFESTYLE', optional: true },
];

export type SectionState = 'ENTRIES' | 'ASSERTED' | 'NOT_PROVIDED';

/**
 * Profile overview, medical-history view and per-section completeness (M1.5
 * stage C; IDN-001, IDN-003, IDN-005, IDN-006, IDN-008, IDN-018, HDF-015).
 *
 * One-record principle (D1): everything is read from the canonical records
 * (MedicalCondition, HealthEvent, Medication and the typed sections); nothing
 * is copied, grouped or derived. Condition status is the literal stored value
 * and the only filter is an exact status (OD-11, TD-47). Owner-only: every
 * read goes through AccessControlService with the data's own scopes, in the
 * same transaction. Completeness is guidance only and never gates anything.
 */
@Injectable()
export class ProfileOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly profileSections: ProfileSectionsService,
  ) {}

  private async authorize(tx: Tx, userId: string, resourceType: string, scopes: readonly PermissionScope[]): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId,
      ownerId: userId,
      resourceType,
      resourceId: userId,
      action: 'READ',
      requiredScopes: scopes,
      purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new NotFoundException('Profile not found');
  }

  private parseStatus(status: string | undefined): ConditionStatus | undefined {
    if (status === undefined) return undefined;
    if (!(Object.values(ConditionStatus) as string[]).includes(status)) {
      throw new BadRequestException(`status must be one of ${Object.values(ConditionStatus).join(', ')}`);
    }
    return status as ConditionStatus;
  }

  /** Conditions with their literal status, ordered by diagnosis date (newest first, undated last), then id. */
  private async conditions(tx: Tx, userId: string, status: ConditionStatus | undefined) {
    await this.authorize(tx, userId, 'MEDICAL_CONDITION_COLLECTION', ['CONDITIONS']);
    const rows = await tx.medicalCondition.findMany({ where: { userId, ...(status ? { status } : {}) } });
    return rows
      .sort((a, b) => {
        const ka = readRecordDate(a, 'diagnosed')?.sortKey() ?? null;
        const kb = readRecordDate(b, 'diagnosed')?.sortKey() ?? null;
        if (ka !== kb) {
          if (ka === null) return 1;
          if (kb === null) return -1;
          return kb - ka;
        }
        return a.id.localeCompare(b.id);
      })
      .map(medicalConditionResponse);
  }

  /** Medical-history events (procedures, treatments, admissions), newest first, undated last, then id. */
  private async historyEvents(tx: Tx, userId: string) {
    await this.authorize(tx, userId, 'HEALTH_EVENT_COLLECTION', ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
    const rows = await tx.healthEvent.findMany({ where: { userId, type: { in: [...MEDICAL_HISTORY_EVENT_TYPES] } } });
    return rows
      .sort((a, b) => {
        const ka = readRecordDate(a, 'occurred')?.sortKey() ?? null;
        const kb = readRecordDate(b, 'occurred')?.sortKey() ?? null;
        if (ka !== kb) {
          if (ka === null) return 1;
          if (kb === null) return -1;
          return kb - ka;
        }
        return a.id.localeCompare(b.id);
      })
      .map(healthEventResponse);
  }

  private async activeAssertion(tx: Tx, userId: string, section: AssertionSection) {
    const row = await tx.profileSectionAssertion.findFirst({ where: { userId, section, supersededAt: null } });
    return row
      ? withProvenance({ kind: row.kind, assertedAt: row.assertedAt, reportedBy: 'PATIENT' as const, source: row.source, verification: row.verification, inputChannel: row.inputChannel })
      : null;
  }

  /** IDN-003: conditions and procedure/treatment/admission events, with partial dates, provenance and revision markers. */
  async getMedicalHistory(userId: string, status?: string) {
    const exactStatus = this.parseStatus(status);
    return this.prisma.$transaction(async (tx) => {
      const conditions = await this.conditions(tx, userId, exactStatus);
      const events = await this.historyEvents(tx, userId);
      await this.authorize(tx, userId, 'PROFILE_SECTION_ASSERTION', ASSERTION_SCOPES.MEDICAL_HISTORY);
      return {
        conditions,
        events,
        assertion: await this.activeAssertion(tx, userId, 'MEDICAL_HISTORY'),
        appliedFilters: { status: exactStatus ?? null },
      };
    });
  }

  /** IDN-001/005/006, HDF-015: one read of her profile from the canonical records. */
  async getOverview(userId: string, status?: string) {
    const exactStatus = this.parseStatus(status);
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'HEALTH_PROFILE', ['PROFILE']);
      const profile = await tx.healthProfile.findUnique({ where: { userId } });
      const identity = profile ? healthProfileResponse(profile) : null;
      const conditions = await this.conditions(tx, userId, exactStatus);

      await this.authorize(tx, userId, 'MEDICATION_COLLECTION', ['MEDICATIONS']);
      // Current and past medications, each with its literal stored status; no grouping.
      const medications = (await tx.medication.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] })).map(medicationResponse);

      return {
        identity,
        conditions,
        medications,
        completeness: await this.sections(tx, userId),
        appliedFilters: { status: exactStatus ?? null },
      };
    });
  }

  /** IDN-018, IDN-008: per-section state for the owner; guidance only. */
  async getSectionCompleteness(userId: string) {
    return this.prisma.$transaction((tx) => this.sections(tx, userId));
  }

  private async sections(tx: Tx, userId: string) {
    const sections = [];
    for (const { section, optional } of COMPLETENESS_SECTIONS) {
      await this.authorize(tx, userId, 'PROFILE_SECTION', ASSERTION_SCOPES[section]);
      const entries = await this.hasEntries(tx, userId, section);
      const assertion = entries ? null : await this.activeAssertion(tx, userId, section);
      const state: SectionState = entries ? 'ENTRIES' : assertion ? 'ASSERTED' : 'NOT_PROVIDED';
      sections.push({
        section,
        state,
        ...(assertion ? { assertionKind: assertion.kind } : {}),
        optional,
        // Optional sections are never counted as missing (plan §3.8, IDN-008).
        countsTowardCompleteness: !optional,
        complete: state !== 'NOT_PROVIDED',
      });
    }
    const counted = sections.filter((entry) => entry.countsTowardCompleteness);
    return {
      sections,
      summary: { complete: counted.filter((entry) => entry.complete).length, total: counted.length },
      guidanceOnly: true as const,
    };
  }

  /** "Has entries" as the supersede trigger defines it (plan §3.8). */
  private async hasEntries(tx: Tx, userId: string, section: AssertionSection): Promise<boolean> {
    switch (section) {
      case 'ALLERGIES':
        return (await tx.allergy.count({ where: { userId } })) > 0;
      case 'PREGNANCIES':
        return (await tx.pregnancy.count({ where: { userId } })) > 0;
      case 'CONTRACEPTION':
        return (await tx.contraceptionPeriod.count({ where: { userId } })) > 0;
      case 'FAMILY_HISTORY':
        return (await tx.familyHistoryEntry.count({ where: { userId } })) > 0;
      case 'MEDICAL_HISTORY':
        return (
          (await tx.medicalCondition.count({ where: { userId } })) > 0 ||
          (await tx.healthEvent.count({ where: { userId, type: { in: [...MEDICAL_HISTORY_EVENT_TYPES] } } })) > 0
        );
      case 'REPRODUCTIVE_HISTORY': {
        const row = await tx.reproductiveHistory.findUnique({ where: { userId } });
        return row !== null && (row.menarcheAgeYears !== null || row.menarchePrecision !== null);
      }
      case 'LIFESTYLE': {
        // Lifestyle is read only through its allow-listed section reader (plan §5.3, ADR-050),
        // which authorises under LIFESTYLE in its own transaction.
        const { item } = (await this.profileSections.getSingle(userId, userId, 'lifestyle')) as { item: Record<string, unknown> | null };
        return item !== null && LIFESTYLE_FIELDS.some((field) => item[field] !== null && item[field] !== undefined);
      }
    }
  }
}
