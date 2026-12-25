import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, LifeStage, LifeStageSupportKind, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRecordMarkers, withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { RecordRevisionsService } from '../health-records/record-revisions.service.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import {
  LIFE_STAGE_CATALOGUE, LIFE_STAGE_CATALOGUE_VERSION, UNSET, isLifeStage, type CurrentStage,
} from './life-stage-catalogue.js';
import { chronologyProblem, effectiveEnds, type StageRow } from './life-stage-rules.js';
import { suggestStages, type StageFacts } from './life-stage-suggestions.js';
import { supportResourcesFor } from './life-stage-support.js';
import type { ConfirmStageDto, CorrectStageEntryDto, SupportingRecordDto } from './life-stage.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;

interface EntryRow extends StoredProvenance, RevisionColumns {
  id: string;
  stage: LifeStage;
  position: number;
  effectiveOn: Date | null;
  supportKind: LifeStageSupportKind | null;
  supportId: string | null;
  confirmedAt: Date;
}

const asRows = (rows: readonly EntryRow[]): StageRow[] => rows.map((row) => ({ position: row.position, effectiveOn: serializeCalendarDate(row.effectiveOn) }));

const entryResponse = (row: EntryRow, end: string | null, supportAvailable: boolean | null) =>
  withRevisionMarker({
    id: row.id,
    stage: row.stage,
    position: row.position,
    effectiveOn: serializeCalendarDate(row.effectiveOn),
    effectiveEndedOn: end,
    supportingRecord: row.supportKind && row.supportId ? { kind: row.supportKind, id: row.supportId, available: supportAvailable } : null,
    confirmedAt: row.confirmedAt,
    source: row.source,
    verification: row.verification,
    inputChannel: row.inputChannel,
    revision: row.revision,
    lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * Her life stage (M12.1). Her confirmed request is the only thing that changes it: nothing infers a stage from a record,
 * a statement, her age or her use of the app, and no job or listener writes this table. A woman with no row is UNSET.
 * Every query is by the signed-in account; no sharing, staff or emergency path reads it.
 */
@Injectable()
export class LifeStageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly revisions: RecordRevisionsService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  // ---- reading

  /** The one read interface later milestones use: her current stage, beside the readers of every other context. */
  async current(userId: string, db: Tx | PrismaService = this.prisma): Promise<{ stage: CurrentStage; entryId: string | null }> {
    const row = await db.lifeStageEntry.findFirst({ where: { userId }, orderBy: { position: 'desc' }, select: { id: true, stage: true } });
    return row ? { stage: row.stage, entryId: row.id } : { stage: UNSET, entryId: null };
  }

  /** Her stage and history, and, only because she asked, what her own records might point to. `hide` hides suggestions for this response only. */
  async get(userId: string, hide: readonly string[] = []) {
    const rows = await this.prisma.lifeStageEntry.findMany({ where: { userId }, orderBy: { position: 'asc' } });
    const view = await this.view(this.prisma, userId, rows);
    return { ...view, suggestions: suggestStages(view.current.stage, await this.facts(userId), new Set(hide)), supportResources: supportResourcesFor(view.current.stage) };
  }

  /** Whether records exist and their kind: never a date, an outcome or any content. */
  private async facts(userId: string): Promise<StageFacts> {
    const [ongoing, ended, trying, statement] = await Promise.all([
      this.prisma.pregnancy.findFirst({ where: { userId, status: 'ONGOING' }, select: { id: true } }),
      this.prisma.pregnancy.findFirst({ where: { userId, status: 'ENDED' }, orderBy: [{ endedOn: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], select: { id: true } }),
      this.prisma.tryingPeriod.findFirst({ where: { userId, endedOn: null }, select: { id: true } }),
      this.prisma.periodsStoppedStatement.findFirst({ where: { userId }, select: { id: true } }),
    ]);
    return { ongoingPregnancyId: ongoing?.id ?? null, endedPregnancyId: ended?.id ?? null, openTryingPeriodId: trying?.id ?? null, periodsStoppedStatementId: statement?.id ?? null };
  }

  catalogue() {
    return {
      version: LIFE_STAGE_CATALOGUE_VERSION,
      unset: { stage: UNSET, note: 'No stage has been confirmed. Nothing is assumed and every feature works as usual.' },
      stages: Object.values(LIFE_STAGE_CATALOGUE),
    };
  }

  // ---- her confirmation

  async confirm(userId: string, dto: ConfirmStageDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    if (!isLifeStage(dto.stage)) throw new BadRequestException('Unknown stage');
    const stage = dto.stage;
    const day = dto.day == null ? null : this.day(dto.day, 'day');
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, userId);
      await this.assertActive(tx, userId);
      const rows = await tx.lifeStageEntry.findMany({ where: { userId }, orderBy: { position: 'asc' } });
      const last = rows.at(-1) ?? null;
      if (last && last.stage === stage) throw new ConflictException('This is already your stage');
      const position = (last?.position ?? 0) + 1;
      if (chronologyProblem(asRows(rows), position, dto.day ?? null) !== null) {
        throw new BadRequestException('day must not be earlier than the day an earlier stage began');
      }
      const support = dto.supportingRecord ?? null;
      if (support) await this.assertSupport(tx, userId, stage, support);
      const row = await tx.lifeStageEntry.create({
        data: {
          userId, stage, position, effectiveOn: day, supportKind: support?.kind ?? null, supportId: support?.id ?? null,
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'life_stage_confirmed');
      await recordIdempotency(tx, claim, row.id);
      return this.one(tx, userId, row.id);
    });
  }

  /** A correction changes the day or the supporting record of one row. Nothing is written unless the whole request is accepted. */
  async correct(userId: string, id: string, dto: CorrectStageEntryDto) {
    if (dto.stage !== undefined) throw new BadRequestException('A stage is changed by confirming a new one, not by correcting an entry');
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changedFields = [...(dto.day !== undefined ? ['effectiveOn'] : []), ...(dto.supportingRecord !== undefined ? ['supportKind', 'supportId'] : [])];
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const day = dto.day === undefined ? undefined : dto.day === null ? null : this.day(dto.day, 'day');
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, userId);
      await this.assertActive(tx, userId);
      await tx.$queryRaw`SELECT "id" FROM "LifeStageEntry" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
      const rows = await tx.lifeStageEntry.findMany({ where: { userId }, orderBy: { position: 'asc' } });
      const existing = rows.find((row) => row.id === id);
      if (!existing) throw new NotFoundException('Record not found');
      if (dto.day !== undefined && chronologyProblem(asRows(rows), existing.position, dto.day) !== null) {
        throw new BadRequestException('day would put this stage out of order with the stages before or after it');
      }
      if (dto.supportingRecord) await this.assertSupport(tx, userId, existing.stage, dto.supportingRecord);
      const data: Prisma.LifeStageEntryUncheckedUpdateInput = {
        ...(day !== undefined ? { effectiveOn: day } : {}),
        ...(dto.supportingRecord !== undefined ? { supportKind: dto.supportingRecord?.kind ?? null, supportId: dto.supportingRecord?.id ?? null } : {}),
      };
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      await tx.lifeStageEntry.update({ where: { id }, data });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'life_stage_entry_corrected');
      return this.one(tx, userId, id);
    });
  }

  /** She may delete one entry; its revisions go with it. The others keep their stage, order and days (amendment 1). */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, userId);
      await this.assertActive(tx, userId);
      if ((await tx.lifeStageEntry.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'life_stage_entry_deleted');
      return { id, deleted: true };
    });
  }

  /** The history of one entry in plain terms: before, after, when, by whom, and the provenance of both. Owner only. */
  async revisionsOf(userId: string, id: string) {
    const entry = await this.prisma.lifeStageEntry.findFirst({ where: { id, userId } });
    if (!entry) throw new NotFoundException('Record not found');
    const listing = await this.revisions.listRevisions(userId, 'life-stage', id);
    const stored = listing.revisions as unknown as ReadonlyArray<{
      revision: number; changedFields: string[]; snapshot: Record<string, unknown>; actorKind: string; actorId: string; workflow: string; reasonCode: string; note: string | null; createdAt: Date;
    }>;
    const shape = (state: Record<string, unknown>) => ({
      effectiveOn: (state.effectiveOn as string | null) ?? null,
      supportingRecord: state.supportKind && state.supportId ? { kind: state.supportKind, id: state.supportId } : null,
    });
    const provenanceOf = (state: Record<string, unknown>) => ({ source: state.source, verification: state.verification, inputChannel: state.inputChannel });
    const live: Record<string, unknown> = {
      effectiveOn: serializeCalendarDate(entry.effectiveOn),
      supportKind: entry.supportKind, supportId: entry.supportId,
      source: entry.source, verification: entry.verification, inputChannel: entry.inputChannel,
    };
    const steps = stored.map((revision, index) => {
      const after = index + 1 < stored.length ? stored[index + 1].snapshot : live;
      return {
        revision: revision.revision,
        changedFields: revision.changedFields,
        before: shape(revision.snapshot),
        after: shape(after),
        correctedAt: revision.createdAt,
        correctedBy: { actorKind: revision.actorKind, actorId: revision.actorId, workflow: revision.workflow, reasonCode: revision.reasonCode, note: revision.note },
        provenanceBefore: provenanceOf(revision.snapshot),
        provenanceAfter: provenanceOf(after),
      };
    });
    // each provenance triple gains its derived class (user-reported, user-confirmed ...), as everywhere else
    return withRecordMarkers({
      entryId: entry.id,
      stage: entry.stage,
      confirmedAt: entry.confirmedAt,
      original: steps.length > 0 ? { ...steps[0].before, provenance: steps[0].provenanceBefore } : { ...shape(live), provenance: provenanceOf(live) },
      current: { ...shape(live), provenance: provenanceOf(live), revision: entry.revision, lastCorrectedAt: entry.lastCorrectedAt },
      historyStartsAtMigration: listing.historyStartsAtMigration,
      revisions: steps,
    });
  }

  // ----

  private async one(tx: Tx, userId: string, id: string) {
    const rows = await tx.lifeStageEntry.findMany({ where: { userId }, orderBy: { position: 'asc' } });
    const view = await this.view(tx, userId, rows);
    return view.history.find((entry) => entry.id === id)!;
  }

  private async view(db: Tx | PrismaService, userId: string, rows: readonly EntryRow[]) {
    const ends = effectiveEnds(asRows(rows));
    const history = await Promise.all(rows.map(async (row) => entryResponse(row, ends.get(row.position) ?? null, await this.supportAvailable(db, userId, row))));
    const last = history.at(-1);
    return {
      catalogueVersion: LIFE_STAGE_CATALOGUE_VERSION,
      current: last
        ? { stage: last.stage as CurrentStage, entryId: last.id as string | null, effectiveOn: last.effectiveOn, confirmedAt: last.confirmedAt as Date | null }
        : { stage: UNSET as CurrentStage, entryId: null as string | null, effectiveOn: null as string | null, confirmedAt: null as Date | null },
      history,
    };
  }

  /** Whether the record she pointed to still exists. Nothing more is read from it. */
  private async supportAvailable(db: Tx | PrismaService, userId: string, row: EntryRow): Promise<boolean | null> {
    if (!row.supportKind || !row.supportId) return null;
    const where = { id: row.supportId, userId };
    const count =
      row.supportKind === 'TRYING_PERIOD' ? await db.tryingPeriod.count({ where })
      : row.supportKind === 'PREGNANCY' ? await db.pregnancy.count({ where })
      : await db.periodsStoppedStatement.count({ where });
    return count > 0;
  }

  /** Only the kind and ownership of what she points to are checked, never its state, dates or content. */
  private async assertSupport(tx: Tx, userId: string, stage: LifeStage, support: SupportingRecordDto): Promise<void> {
    if (!LIFE_STAGE_CATALOGUE[stage].supportKinds.includes(support.kind)) throw new BadRequestException('That kind of record cannot be given as support for this stage');
    const where = { id: support.id, userId };
    const count =
      support.kind === 'TRYING_PERIOD' ? await tx.tryingPeriod.count({ where })
      : support.kind === 'PREGNANCY' ? await tx.pregnancy.count({ where })
      : await tx.periodsStoppedStatement.count({ where });
    // another woman's record answers exactly as a missing one
    if (count === 0) throw new NotFoundException('Supporting record not found');
  }

  /** One writer at a time per woman, so that positions stay in order and a correction cannot pass a new confirmation. */
  private lock(tx: Tx, userId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`life-stage:${userId}`}))`;
  }

  private async assertActive(tx: Tx, userId: string): Promise<void> {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true, deletedAt: true } });
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) throw new ForbiddenException('This account is not active');
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth (as every other record of hers). */
  private day(value: string, field: string): Date {
    const day = parseCalendarDate(value, field)!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException(`${field} must not be before 1900`);
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException(`${field} must not be in the future`);
    return day;
  }

  /** The act only: no stage, day or supporting record (nothing about her health is written to the audit). */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'LIFE_STAGE_ENTRY', resourceId, metadata: { operation } }, tx);
  }
}
