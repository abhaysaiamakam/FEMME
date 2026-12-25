import { BadRequestException, ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../../idempotency/idempotency.service.js';
import { withProvenance, withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../../health-records/record-markers.js';

import { AuditAction, Prisma, RevisionReason } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AccessControlService } from '../../access-control/access-control.service.js';
import type { AuthorizationAction } from '../../access-control/types/authorization.types.js';
import { AuditService } from '../../audit/audit.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import { PartialDate, PartialDateError, parsePartialDate, fromColumns } from '../../health-records/partial-date.js';
import { WORKFLOW_PROVENANCE } from '../../health-records/provenance.js';
import { cancelPregnancyDeliveriesIfNone } from '../../notifications/pregnancy-guard.js';
import { preparePatientRevision, type RevisionRequestDto } from '../../health-records/record-revision.js';
import {
  ASSERTION_APPLICABILITY,
  ASSERTION_SCOPES,
  GOAL_CATALOGUE_V1,
  SECTIONS,
  type AssertionSection,
  type SectionDefinition,
  type SectionKey,
} from './section-definitions.js';
import type { AllergyAssessmentDto, CalendarDateDto } from './section-dtos.js';

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown> & { id: string; userId: string; revision: number };
type Delegate = {
  findMany(args: unknown): Promise<Row[]>;
  findUnique(args: unknown): Promise<Row | null>;
  findUniqueOrThrow(args: unknown): Promise<Row>;
  create(args: unknown): Promise<Row>;
  update(args: unknown): Promise<Row>;
  delete(args: unknown): Promise<Row>;
};

/**
 * Typed profile sections (M1.5 stage B, ADR-045, plan §3.3–3.8).
 * Every read and write: AccessControlService with the section's scope,
 * owner-only writes, server-set provenance, a revision context for updates,
 * a content-free audit event in the same transaction. The database enforces
 * the same rules (CHECKs and triggers); its refusals are mapped to 400/409.
 */
@Injectable()
export class ProfileSectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  definition(key: string): SectionDefinition {
    // Own keys only: a built-in name such as "constructor" is not a section (M6.1 F-02).
    const def = Object.hasOwn(SECTIONS, key) ? SECTIONS[key as SectionKey] : undefined;
    if (!def) throw new NotFoundException('Profile section not found');
    return def;
  }

  private delegate(tx: Tx, def: SectionDefinition): Delegate {
    return (tx as unknown as Record<string, Delegate>)[def.delegate];
  }

  private async authorize(tx: Tx, actorId: string, ownerId: string, def: SectionDefinition, resourceId: string, action: AuthorizationAction) {
    if (actorId !== ownerId && !def.shareable) {
      throw new NotFoundException('Profile section not found');
    }
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: def.resourceType,
      resourceId,
      action,
      requiredScope: def.scope,
      purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
    });
    if (!decision.authorized) {
      throw new NotFoundException('Profile section not found');
    }
  }

  // ---------------------------------------------------------------- mapping

  private parseDate(input: CalendarDateDto | null | undefined, field: string): { on: Date | null; precision: string | null } | undefined {
    if (input === undefined) return undefined;
    if (input === null) return { on: null, precision: null };
    try {
      const date = parsePartialDate({ value: input.value ?? null, precision: input.precision }, { allowed: ['DAY', 'MONTH', 'YEAR', 'UNKNOWN'] });
      const key = date.sortKey();
      return { on: key === null ? null : new Date(key), precision: date.precision };
    } catch (error) {
      if (error instanceof PartialDateError) throw new BadRequestException(`${field}: ${error.message}`);
      throw error;
    }
  }

  private dateOf(row: Row, field: string, precisionColumn: string): PartialDate | null {
    return fromColumns({ on: (row[field] as Date | null) ?? null, precision: (row[precisionColumn] as never) ?? null });
  }

  toResponse(def: SectionDefinition, row: Row) {
    const out: Record<string, unknown> = { ...row };
    for (const { field, precisionColumn } of def.dates) {
      out[field] = this.dateOf(row, field, precisionColumn)?.serialize() ?? null;
      delete out[precisionColumn];
    }
    for (const hidden of def.hidden) delete out[hidden];
    if (out.typicalSleepHours !== undefined && out.typicalSleepHours !== null) out.typicalSleepHours = Number(out.typicalSleepHours);
    if (def.key === 'goals') out.label = GOAL_CATALOGUE_V1[row.goalKey as keyof typeof GOAL_CATALOGUE_V1];
    return withRevisionMarker(out as Record<string, unknown> & StoredProvenance & RevisionColumns);
  }

  private assignDates(def: SectionDefinition, dto: Record<string, unknown>, data: Record<string, unknown>) {
    for (const { field, precisionColumn } of def.dates) {
      const parsed = this.parseDate(dto[field] as CalendarDateDto | null | undefined, field);
      if (parsed !== undefined) {
        data[field] = parsed.on;
        data[precisionColumn] = parsed.precision;
      }
    }
  }

  private assertOrder(merged: Record<string, unknown>, def: SectionDefinition) {
    const start = def.dates.find((d) => d.field === 'startedOn');
    const end = def.dates.find((d) => d.field === 'endedOn');
    if (!start || !end) return;
    const s = fromColumns({ on: (merged.startedOn as Date) ?? null, precision: (merged.startedPrecision as never) ?? null });
    const e = fromColumns({ on: (merged.endedOn as Date) ?? null, precision: (merged.endedPrecision as never) ?? null });
    if (s && e && s.compare(e) === 'AFTER') throw new BadRequestException('The end date is before the start date');
  }

  // ---------------------------------------------------------------- section rules

  /** Builds the column data for a create or update and enforces the section's rules (§3). */
  private prepare(def: SectionDefinition, dto: Record<string, unknown>, existing: Row | null): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    const skip = new Set(['expectedRevision', 'revisionReason', 'revisionNote', ...def.dates.map((d) => d.field)]);
    for (const [key, value] of Object.entries(dto)) if (value !== undefined && !skip.has(key)) data[key] = value;
    this.assignDates(def, dto, data);
    const merged: Record<string, unknown> = { ...existing, ...data };
    const reason = (dto as RevisionRequestDto).revisionReason;

    switch (def.key) {
      case 'reproductive-history':
        if (merged.menarcheAgeYears != null && merged.menarchePrecision != null) {
          throw new BadRequestException('Give menarche as an age or a date, not both');
        }
        break;

      case 'pregnancies': {
        if (merged.status === 'ONGOING' && (merged.endedPrecision != null || merged.outcome != null || merged.deliveryMode != null || merged.gestationWeeksAtEnd != null)) {
          throw new BadRequestException('An ongoing pregnancy has no end date, outcome, delivery mode or weeks at end');
        }
        if ((merged.outcome === 'OTHER') !== (merged.outcomeDetail != null)) {
          throw new BadRequestException('outcomeDetail is required for OTHER and only for OTHER');
        }
        if (merged.deliveryMode != null && !['LIVE_BIRTH', 'STILLBIRTH'].includes(merged.outcome as string)) {
          throw new BadRequestException('deliveryMode applies only to a live birth or stillbirth');
        }
        if (merged.outcome === 'MIXED' && !(typeof merged.plurality === 'number' && merged.plurality >= 2)) {
          if (existing?.outcome === 'MIXED' && dto.plurality !== undefined && dto.outcome === undefined) {
            throw new ConflictException({
              statusCode: HttpStatus.CONFLICT,
              error: 'PREGNANCY_OUTCOME_CONFLICT',
              message: 'The recorded outcome says outcomes differed between babies; correct the outcome and the number of babies together.',
              conflictingFields: ['plurality', 'outcome'],
            });
          }
          throw new BadRequestException('MIXED requires two or more babies');
        }
        if (existing) {
          if (existing.status === 'ENDED' && merged.status === 'ONGOING' && reason !== 'USER_CORRECTION') {
            throw new ConflictException('An ended pregnancy can be reopened only with revisionReason USER_CORRECTION');
          }
          if (existing.outcome != null && dto.outcome !== undefined && dto.outcome !== existing.outcome && reason !== 'USER_CORRECTION') {
            throw new ConflictException('A recorded outcome can be changed only with revisionReason USER_CORRECTION');
          }
        }
        if (dto.outcome !== undefined) data.outcomeBasis = dto.outcome === null ? null : 'STATED';
        this.assertOrder(merged, def);
        break;
      }

      case 'contraception':
        if (merged.method === 'OTHER' && merged.methodDetail == null) throw new BadRequestException('methodDetail is required for OTHER');
        if (merged.isCurrent && merged.endedPrecision != null) throw new BadRequestException('A current method has no end date');
        if (!merged.isCurrent && merged.endedPrecision == null) {
          throw new BadRequestException('An ended method needs an end date; use precision UNKNOWN if it is not known');
        }
        if (existing && existing.isCurrent === false && merged.isCurrent === true && reason !== 'USER_CORRECTION') {
          throw new ConflictException('Record a new period to resume a method; reopening needs revisionReason USER_CORRECTION');
        }
        this.assertOrder(merged, def);
        break;

      case 'allergies':
        if (!existing && data.clinicalStatus === undefined) data.clinicalStatus = 'ACTIVE';
        if (existing?.assessment === 'REFUTED' && dto.clinicalStatus !== undefined) {
          throw new ConflictException('A refuted allergy has no clinical status');
        }
        break;

      case 'family-history':
        if (merged.relative === 'OTHER' && merged.relativeDetail == null) throw new BadRequestException('relativeDetail is required for OTHER');
        break;

      case 'lifestyle':
        if (typeof merged.typicalSleepHours === 'number' && !Number.isInteger(merged.typicalSleepHours * 2)) {
          throw new BadRequestException('typicalSleepHours must be in half-hour steps');
        }
        if (data.typicalSleepHours !== undefined && data.typicalSleepHours !== null) data.typicalSleepHours = new Prisma.Decimal(data.typicalSleepHours as number);
        break;

      case 'goals':
        if (!existing) {
          if (!Object.prototype.hasOwnProperty.call(GOAL_CATALOGUE_V1, merged.goalKey as string)) {
            throw new BadRequestException('goalKey must be one of the goal catalogue keys');
          }
          if ((merged.goalKey === 'OTHER') !== (merged.customText != null)) {
            throw new BadRequestException('customText is required for OTHER and only for OTHER');
          }
          data.status = 'ACTIVE';
        } else if (dto.customText !== undefined && existing.goalKey !== 'OTHER') {
          throw new BadRequestException('customText applies only to OTHER goals');
        }
        break;
    }
    return data;
  }

  // ---------------------------------------------------------------- errors

  private mapDatabaseError(error: unknown): never {
    const cause = (error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string; originalMessage?: string } } } })?.meta?.driverAdapterError?.cause;
    const code = cause?.originalCode ?? (error as { code?: string })?.code;
    const message = cause?.originalMessage ?? '';
    if (code === 'P2002' || code === '23505') {
      throw new ConflictException('This conflicts with an existing active entry');
    }
    if (code === '23503') {
      throw new BadRequestException('medicationId must reference one of your medications');
    }
    if (code === '23514') {
      const constraint = /violates check constraint "([^"]+)"/.exec(message)?.[1];
      if (constraint) throw new BadRequestException(`The values break the rule ${constraint}`);
      // Our triggers raise fixed, content-free sentences.
      throw new ConflictException(message);
    }
    throw error;
  }

  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) this.mapDatabaseError(error);
      throw error;
    }
  }

  private async lock(tx: Tx, def: SectionDefinition, where: { id: string } | { userId: string }) {
    const [column, value] = 'id' in where ? ['id', where.id] : ['userId', where.userId];
    // Table and column names come from the section definitions, never the request.
    const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id" FROM "${def.table}" WHERE "${column}" = $1 FOR UPDATE`, value);
    return rows[0]?.id ?? null;
  }

  private audit(tx: Tx, actorId: string, subjectId: string, def: SectionDefinition, resourceId: string, action: AuditAction, operation: string, changedFields?: string[]) {
    return this.auditService.record(
      {
        subjectId,
        actorId,
        action,
        resourceType: def.resourceType,
        resourceId,
        metadata: { operation, section: def.key, ...(changedFields ? { changedFields: [...changedFields].sort() } : {}) },
      },
      tx,
    );
  }

  // ---------------------------------------------------------------- reads

  async list(actorId: string, ownerId: string, key: string, options: { includeRefuted?: boolean } = {}) {
    const def = this.definition(key);
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, actorId, ownerId, def, ownerId, 'READ');
      const rows = await this.delegate(tx, def).findMany({ where: { userId: ownerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const visible = def.key === 'allergies' && !options.includeRefuted ? rows.filter((row) => row.assessment !== 'REFUTED') : rows;
      return {
        items: visible.map((row) => this.toResponse(def, row)),
        assertion: def.assertionSection ? await this.activeAssertion(tx, ownerId, def.assertionSection) : undefined,
      };
    });
  }

  async getSingle(actorId: string, ownerId: string, key: string) {
    const def = this.definition(key);
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, actorId, ownerId, def, ownerId, 'READ');
      const row = await this.delegate(tx, def).findUnique({ where: { userId: ownerId } });
      return {
        item: row ? this.toResponse(def, row) : null,
        assertion: def.assertionSection ? await this.activeAssertion(tx, ownerId, def.assertionSection) : undefined,
      };
    });
  }

  async getOne(actorId: string, key: string, id: string) {
    const def = this.definition(key);
    return this.prisma.$transaction(async (tx) => {
      const row = await this.delegate(tx, def).findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Profile section not found');
      await this.authorize(tx, actorId, row.userId, def, row.id, 'READ');
      return this.toResponse(def, row);
    });
  }

  // ---------------------------------------------------------------- writes

  async create(userId: string, key: string, dto: Record<string, unknown>, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const def = this.definition(key);
    if (def.kind !== 'list') throw new NotFoundException('Profile section not found');
    const data = this.prepare(def, dto, null);
    return this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await this.delegate(tx, def).create({ data: { ...data, userId, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.authorize(tx, userId, created.userId, def, created.id, 'CREATE');
        await this.audit(tx, userId, userId, def, created.id, AuditAction.CREATE, 'profile_section_created', Object.keys(data));
        await recordIdempotency(tx, claim, created.id);
        if (def.key === 'pregnancies') await cancelPregnancyDeliveriesIfNone(tx, userId);
        return this.toResponse(def, created);
      }),
    );
  }

  async update(userId: string, key: string, id: string, dto: Record<string, unknown>, options: { serverReason?: RevisionReason } = {}) {
    const def = this.definition(key);
    return this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        if (!(await this.lock(tx, def, { id }))) throw new NotFoundException('Profile section not found');
        const existing = await this.delegate(tx, def).findUniqueOrThrow({ where: { id } });
        await this.authorize(tx, userId, existing.userId, def, existing.id, 'UPDATE');
        return this.applyUpdate(tx, def, userId, existing, dto, options.serverReason);
      }),
    );
  }

  private async applyUpdate(tx: Tx, def: SectionDefinition, userId: string, existing: Row, dto: Record<string, unknown>, serverReason?: RevisionReason) {
    const data = serverReason
      ? Object.fromEntries(Object.entries(dto).filter(([key, value]) => value !== undefined && !['expectedRevision', 'revisionReason', 'revisionNote'].includes(key)))
      : this.prepare(def, dto, existing);
    if (Object.keys(data).length === 0) throw new BadRequestException('At least one field must be supplied');
    await preparePatientRevision(tx, {
      actorId: userId,
      existing,
      request: dto as RevisionRequestDto,
      changedFields: Object.keys(data),
      statusFields: def.statusFields,
      serverReason,
    });
    const updated = await this.delegate(tx, def).update({ where: { id: existing.id }, data });
    // M12.1: when no ongoing pregnancy remains, what was waiting for one is closed in this same transaction; her stage is never touched
    if (def.key === 'pregnancies') await cancelPregnancyDeliveriesIfNone(tx, userId);
    await this.audit(tx, userId, userId, def, existing.id, AuditAction.UPDATE, serverReason === 'ASSESSMENT_RECORDED' ? 'allergy_assessment_recorded' : 'profile_section_updated', Object.keys(data));
    return this.toResponse(def, updated);
  }

  /** Create or update a one-per-user section (reproductive history, lifestyle). */
  async upsertSingle(userId: string, key: string, dto: Record<string, unknown>, channel: 'FORM' | 'TEXT' = 'FORM') {
    const def = this.definition(key);
    if (def.kind !== 'single') throw new NotFoundException('Profile section not found');
    const run = () =>
      this.prisma.$transaction(async (tx) => {
        const id = await this.lock(tx, def, { userId });
        if (id) {
          const existing = await this.delegate(tx, def).findUniqueOrThrow({ where: { id } });
          await this.authorize(tx, userId, existing.userId, def, id, 'UPDATE');
          return this.applyUpdate(tx, def, userId, existing, dto);
        }
        if ((dto as RevisionRequestDto).expectedRevision !== undefined) {
          throw new BadRequestException('expectedRevision applies to an existing record');
        }
        const data = this.prepare(def, dto, null);
        const created = await this.delegate(tx, def).create({ data: { ...data, userId, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.authorize(tx, userId, userId, def, created.id, 'CREATE');
        await this.audit(tx, userId, userId, def, created.id, AuditAction.CREATE, 'profile_section_created', Object.keys(data));
        return this.toResponse(def, created);
      });
    try {
      return await this.guarded(run);
    } catch (error) {
      // Two first writes raced on the one-per-user constraint: retry as an update.
      if (error instanceof ConflictException && error.message === 'This conflicts with an existing active entry') return this.guarded(run);
      throw error;
    }
  }

  async remove(userId: string, key: string, id?: string) {
    const def = this.definition(key);
    return this.prisma.$transaction(async (tx) => {
      const lockedId = await this.lock(tx, def, id ? { id } : { userId });
      if (!lockedId) throw new NotFoundException('Profile section not found');
      const existing = await this.delegate(tx, def).findUniqueOrThrow({ where: { id: lockedId } });
      await this.authorize(tx, userId, existing.userId, def, lockedId, 'DELETE');
      // M12.2: the photographs she kept in a pregnancy go with it, and their files are removed after this commits, retried until gone
      if (def.key === 'pregnancies') {
        for (const photo of await tx.pregnancyPhoto.findMany({ where: { pregnancyId: lockedId }, select: { id: true, storageKey: true } })) {
          const [, shard, object] = photo.storageKey.split('/');
          await this.outbox.enqueue(tx, { type: 'storage.delete', dedupeKey: photo.id, payload: { shard, object } });
        }
      }
      await this.delegate(tx, def).delete({ where: { id: lockedId } });
      if (def.key === 'pregnancies') await cancelPregnancyDeliveriesIfNone(tx, existing.userId);
      await this.audit(tx, userId, userId, def, lockedId, AuditAction.DELETE, 'profile_section_deleted');
      return { id: lockedId, deleted: true };
    });
  }

  /** Allergy assessment action (§3.4): reported by her, ASSESSMENT_RECORDED, never clinician verification. */
  async recordAllergyAssessment(userId: string, id: string, dto: AllergyAssessmentDto) {
    const def = this.definition('allergies');
    const assessed = this.parseDate(dto.assessedOn, 'assessedOn')!;
    return this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        if (!(await this.lock(tx, def, { id }))) throw new NotFoundException('Profile section not found');
        const existing = await this.delegate(tx, def).findUniqueOrThrow({ where: { id } });
        await this.authorize(tx, userId, existing.userId, def, existing.id, 'UPDATE');
        const data = {
          assessment: dto.assessment,
          assessedOn: assessed.on,
          assessedPrecision: assessed.precision,
          assessmentReportedBy: 'PATIENT',
          assessmentNote: dto.note ?? null,
          clinicalStatus: dto.assessment === 'REFUTED' ? null : (dto.clinicalStatus ?? (existing.clinicalStatus as string | null) ?? 'ACTIVE'),
        };
        return this.applyUpdate(tx, def, userId, existing, { ...data, expectedRevision: dto.expectedRevision }, RevisionReason.ASSESSMENT_RECORDED);
      }),
    );
  }

  // ---------------------------------------------------------------- assertions (§3.8)

  private async activeAssertion(tx: Tx, userId: string, section: AssertionSection) {
    const row = await tx.profileSectionAssertion.findFirst({ where: { userId, section, supersededAt: null } });
    return row ? this.assertionView(row) : null;
  }

  /**
   * One serialisation for every assertion response (GET and PUT), built from
   * the persisted row. Its stored provenance lets the response interceptor
   * expose class, source, verification and channel (FND-047).
   */
  private assertionView(row: { kind: string; assertedAt: Date } & StoredProvenance) {
    return withProvenance({ kind: row.kind, assertedAt: row.assertedAt, reportedBy: 'PATIENT' as const, source: row.source, verification: row.verification, inputChannel: row.inputChannel });
  }

  private async authorizeAssertion(tx: Tx, actorId: string, ownerId: string, section: AssertionSection, action: AuthorizationAction) {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'PROFILE_SECTION_ASSERTION',
      resourceId: `${ownerId}:${section}`,
      action,
      requiredScopes: ASSERTION_SCOPES[section],
      purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
    });
    if (!decision.authorized) throw new NotFoundException('Profile section not found');
  }

  async getAssertion(actorId: string, ownerId: string, section: AssertionSection) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeAssertion(tx, actorId, ownerId, section, 'READ');
      return { section, assertion: await this.activeAssertion(tx, ownerId, section) };
    });
  }

  async putAssertion(userId: string, section: AssertionSection, kind: 'NONE_KNOWN' | 'PREFER_NOT_TO_SAY') {
    if (!ASSERTION_APPLICABILITY[section][kind]) {
      throw new BadRequestException(`${kind} does not apply to this section`);
    }
    return this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await this.authorizeAssertion(tx, userId, userId, section, 'CREATE');
        // The database supersedes the previous active assertion and refuses a
        // NONE_KNOWN that contradicts existing entries (same transaction, section lock).
        const row = await tx.profileSectionAssertion.create({ data: { userId, section, kind, ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
        await this.auditService.record(
          { subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'PROFILE_SECTION_ASSERTION', resourceId: row.id, metadata: { operation: 'section_assertion_recorded', section } },
          tx,
        );
        return { section, assertion: this.assertionView(row) };
      }),
    );
  }

  async withdrawAssertion(userId: string, section: AssertionSection) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeAssertion(tx, userId, userId, section, 'UPDATE');
      const active = await tx.profileSectionAssertion.findFirst({ where: { userId, section, supersededAt: null } });
      if (!active) throw new NotFoundException('No active assertion for this section');
      await tx.profileSectionAssertion.update({ where: { id: active.id }, data: { supersededAt: new Date(), supersededReason: 'WITHDRAWN' } });
      await this.auditService.record(
        { subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'PROFILE_SECTION_ASSERTION', resourceId: active.id, metadata: { operation: 'section_assertion_withdrawn', section } },
        tx,
      );
      return { section, assertion: null };
    });
  }
}
