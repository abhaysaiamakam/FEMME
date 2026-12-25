import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma, StaffRole } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import type { StaffPrincipal } from '../../staff/staff-auth.guard.js';
import { guarded } from '../governance-errors.js';
import { assertParametersAllowed } from './rule-parameters.js';
import type { ApproveRuleVersionDto, CreateRuleDto, EditRuleDraftDto, NewRuleVersionDto, RuleContentDto, RuleQueryDto } from './rules.dto.js';

type Tx = Prisma.TransactionClient;

const versionInclude = { evidence: { select: { evidenceSourceId: true } } } as const;
const definitionInclude = { versions: { orderBy: { number: 'asc' as const }, include: versionInclude } };

const conflict = (error: string, message: string) => new ConflictException({ statusCode: HttpStatus.CONFLICT, error, message });
const forbidden = (error: string, message: string) => new ForbiddenException({ statusCode: HttpStatus.FORBIDDEN, error, message });
const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

/**
 * Staff administration of the rule registry (M3.3: GOV-030, CXI-040).
 *
 * Every write needs a staff permission. The review actions (approve, request
 * changes, retire) also check, here, that the staff member holds the clinical
 * reviewer role, because the database cannot (R-34). Four eyes is enforced by
 * the database: the reviewer is never the author. The intelligence service,
 * patient tokens and AI accounts have no route here.
 */
@Injectable()
export class RuleAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  list(query: RuleQueryDto) {
    return this.prisma.ruleDefinition.findMany({
      where: {
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.status ? { versions: { some: { status: query.status } } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: (query.limit ?? 200) + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include: definitionInclude,
    });
  }

  async get(id: string) {
    const rule = await this.prisma.ruleDefinition.findUnique({ where: { id }, include: definitionInclude });
    if (!rule) throw new NotFoundException('Rule not found');
    return rule;
  }

  create(staff: StaffPrincipal, dto: CreateRuleDto) {
    const parameters = assertParametersAllowed(dto.parameters);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const definition = await tx.ruleDefinition.create({ data: { key: dto.key, kind: dto.kind, createdById: staff.staffId } });
        const version = await this.insertVersion(tx, staff.staffId, definition.id, 1, dto, parameters);
        await this.audit(tx, staff, 'RULE_DEFINITION', definition.id, AuditAction.CREATE, 'rule_definition_created', dto.reason, { versionId: version.id, number: 1 });
        return tx.ruleDefinition.findUniqueOrThrow({ where: { id: definition.id }, include: definitionInclude });
      }),
    );
  }

  newVersion(staff: StaffPrincipal, ruleId: string, dto: NewRuleVersionDto) {
    const parameters = assertParametersAllowed(dto.parameters);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        // Serialises concurrent new versions; the unique (rule, number) is the backstop.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "RuleDefinition" WHERE "id" = ${ruleId} FOR UPDATE`;
        if (!locked[0]) throw new NotFoundException('Rule not found');
        const last = await tx.ruleVersion.aggregate({ where: { ruleDefinitionId: ruleId }, _max: { number: true } });
        const number = (last._max.number ?? 0) + 1;
        const version = await this.insertVersion(tx, staff.staffId, ruleId, number, dto, parameters);
        await this.audit(tx, staff, 'RULE_VERSION', version.id, AuditAction.CREATE, 'rule_version_drafted', dto.reason, { ruleDefinitionId: ruleId, number });
        return tx.ruleVersion.findUniqueOrThrow({ where: { id: version.id }, include: versionInclude });
      }),
    );
  }

  editDraft(staff: StaffPrincipal, ruleId: string, versionId: string, dto: EditRuleDraftDto) {
    const parameters = assertParametersAllowed(dto.parameters);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, ruleId, versionId);
        if (current.status !== 'DRAFT') throw conflict('RULE_VERSION_NOT_DRAFT', 'Only a draft can be edited.');
        if (current.authorId !== staff.staffId) throw forbidden('RULE_DRAFT_AUTHOR_ONLY', 'Only the author can edit this draft.');
        await tx.ruleVersionEvidence.deleteMany({ where: { ruleVersionId: versionId } });
        await tx.ruleVersion.update({ where: { id: versionId }, data: this.content(dto, parameters) });
        await this.cite(tx, versionId, dto.evidenceSourceIds);
        await this.audit(tx, staff, 'RULE_VERSION', versionId, AuditAction.UPDATE, 'rule_draft_edited', dto.reason, { ruleDefinitionId: ruleId });
        return tx.ruleVersion.findUniqueOrThrow({ where: { id: versionId }, include: versionInclude });
      }),
    );
  }

  /** DRAFT to IN_REVIEW, by the author. */
  submit(staff: StaffPrincipal, ruleId: string, versionId: string, reason: string) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, ruleId, versionId);
        if (current.status !== 'DRAFT') throw conflict('RULE_VERSION_INVALID_TRANSITION', 'Only a draft can be submitted for review.');
        if (current.authorId !== staff.staffId) throw forbidden('RULE_DRAFT_AUTHOR_ONLY', 'Only the author can submit this draft.');
        const version = await tx.ruleVersion.update({ where: { id: versionId }, data: { status: 'IN_REVIEW' }, include: versionInclude });
        await this.audit(tx, staff, 'RULE_VERSION', versionId, AuditAction.UPDATE, 'rule_version_submitted', reason, { ruleDefinitionId: ruleId });
        return version;
      }),
    );
  }

  /** IN_REVIEW to APPROVED: a clinical reviewer who is not the author (CXI-040). */
  approve(staff: StaffPrincipal, ruleId: string, versionId: string, dto: ApproveRuleVersionDto) {
    this.requireReviewerRole(staff);
    const now = new Date();
    const reviewedOn = today();
    const due = new Date(`${dto.nextReviewDueOn}T00:00:00.000Z`);
    if (Number.isNaN(due.getTime()) || due < reviewedOn) {
      throw new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'RULE_REVIEW_DATE_INVALID', message: 'The next review date cannot be in the past.' });
    }
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, ruleId, versionId);
        if (current.status !== 'IN_REVIEW') throw conflict('RULE_VERSION_INVALID_TRANSITION', 'Only a version in review can be approved.');
        if (current.authorId === staff.staffId) throw forbidden('RULE_REVIEWER_IS_AUTHOR', 'The reviewer cannot be the author.');
        const version = await tx.ruleVersion.update({
          where: { id: versionId },
          data: { status: 'APPROVED', reviewerId: staff.staffId, approvedAt: now, effectiveFrom: now, lastReviewedOn: reviewedOn, nextReviewDueOn: due },
          include: versionInclude,
        });
        await this.audit(tx, staff, 'RULE_VERSION', versionId, AuditAction.UPDATE, 'rule_version_approved', dto.reason, { ruleDefinitionId: ruleId });
        return version;
      }),
    );
  }

  /** IN_REVIEW back to DRAFT, unchanged, so the author can edit it. */
  requestChanges(staff: StaffPrincipal, ruleId: string, versionId: string, reason: string) {
    this.requireReviewerRole(staff);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, ruleId, versionId);
        if (current.status !== 'IN_REVIEW') throw conflict('RULE_VERSION_INVALID_TRANSITION', 'Only a version in review can be sent back.');
        const version = await tx.ruleVersion.update({ where: { id: versionId }, data: { status: 'DRAFT' }, include: versionInclude });
        await this.audit(tx, staff, 'RULE_VERSION', versionId, AuditAction.UPDATE, 'rule_version_changes_requested', reason, { ruleDefinitionId: ruleId });
        return version;
      }),
    );
  }

  /** APPROVED to RETIRED. A retired version still resolves by `key@version` for history. */
  retire(staff: StaffPrincipal, ruleId: string, versionId: string, reason: string) {
    this.requireReviewerRole(staff);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, ruleId, versionId);
        if (current.status !== 'APPROVED') throw conflict('RULE_VERSION_INVALID_TRANSITION', 'Only an approved version can be retired.');
        const version = await tx.ruleVersion.update({
          where: { id: versionId },
          data: { status: 'RETIRED', retiredAt: new Date(), retiredReason: reason },
          include: versionInclude,
        });
        await this.audit(tx, staff, 'RULE_VERSION', versionId, AuditAction.UPDATE, 'rule_version_retired', reason, { ruleDefinitionId: ruleId });
        return version;
      }),
    );
  }

  /**
   * The "affected consumers" report (GOV-034): who is pinned to this version or an
   * older one, which newer versions exist, and whether a cited source was retired.
   */
  async affected(ruleId: string, versionId: string) {
    const target = await this.prisma.ruleVersion.findFirst({
      where: { id: versionId, ruleDefinitionId: ruleId },
      select: { id: true, number: true, status: true, ruleDefinition: { select: { key: true } } },
    });
    if (!target) throw new NotFoundException('Rule version not found');
    const [pinned, later, retiredEvidence] = await Promise.all([
      this.prisma.ruleUsage.findMany({
        where: { ruleVersion: { ruleDefinitionId: ruleId, number: { lte: target.number } } },
        select: { consumerType: true, consumerRef: true, createdAt: true, ruleVersion: { select: { number: true, status: true } } },
        orderBy: [{ ruleVersion: { number: 'desc' } }, { createdAt: 'asc' }],
      }),
      this.prisma.ruleVersion.findMany({
        where: { ruleDefinitionId: ruleId, number: { gt: target.number }, status: 'APPROVED' },
        select: { number: true },
        orderBy: { number: 'asc' },
      }),
      this.prisma.ruleVersionEvidence.count({ where: { ruleVersionId: versionId, evidenceSource: { status: 'RETIRED' } } }),
    ]);
    return {
      key: target.ruleDefinition.key,
      version: target.number,
      status: target.status,
      newerApprovedVersions: later.map((row) => row.number),
      citedEvidenceRetired: retiredEvidence > 0,
      pinned: pinned.map((usage) => ({
        version: usage.ruleVersion.number,
        versionStatus: usage.ruleVersion.status,
        consumerType: usage.consumerType,
        consumerRef: usage.consumerRef,
        since: usage.createdAt,
      })),
    };
  }

  // ------------------------------------------------------------------ internals

  private requireReviewerRole(staff: StaffPrincipal) {
    if (!staff.roles.includes(StaffRole.CLINICAL_REVIEWER)) {
      throw forbidden('RULE_REVIEW_ROLE_REQUIRED', 'Only a clinical reviewer can do this.');
    }
  }

  private content(dto: RuleContentDto, parameters: Record<string, unknown>) {
    return {
      healthDomains: dto.healthDomains,
      analyticalPurpose: dto.analyticalPurpose,
      requiredInputs: dto.requiredInputs,
      method: dto.method,
      rationale: dto.rationale,
      limitations: dto.limitations,
      parameters: parameters as Prisma.InputJsonObject,
    };
  }

  private async insertVersion(tx: Tx, staffId: string, ruleDefinitionId: string, number: number, dto: RuleContentDto, parameters: Record<string, unknown>) {
    const version = await tx.ruleVersion.create({
      data: { ruleDefinitionId, number, status: 'DRAFT', authorId: staffId, ...this.content(dto, parameters) },
    });
    await this.cite(tx, version.id, dto.evidenceSourceIds);
    return version;
  }

  private async cite(tx: Tx, ruleVersionId: string, sourceIds?: string[]) {
    if (!sourceIds?.length) return;
    await tx.ruleVersionEvidence.createMany({ data: sourceIds.map((evidenceSourceId) => ({ ruleVersionId, evidenceSourceId })) });
  }

  private async lock(tx: Tx, ruleId: string, versionId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string; status: string; authorId: string }>>`
      SELECT "id", "status"::text AS "status", "authorId" FROM "RuleVersion"
      WHERE "id" = ${versionId} AND "ruleDefinitionId" = ${ruleId} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException('Rule version not found');
    return rows[0];
  }

  private audit(
    tx: Tx,
    staff: StaffPrincipal,
    resourceType: string,
    resourceId: string,
    action: AuditAction,
    operation: string,
    reason: string,
    extra: Prisma.InputJsonObject,
  ) {
    // Content-free: IDs and the operation, never a definition, method or parameter.
    return this.auditService.record({ subjectId: null, staffActorId: staff.staffId, action, resourceType, resourceId, metadata: { operation, reason, ...extra } }, tx);
  }
}
