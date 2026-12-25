import { ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { guarded } from './governance-errors.js';
import type { AssessmentDto, CreateEvidenceSourceDto, EvidenceSourceQueryDto, UpdateEvidenceSourceDto } from './governance.dto.js';

type Tx = Prisma.TransactionClient;

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

/**
 * Evidence source registry (M3.1, GOV-021). Staff only. Registers, assesses,
 * reassesses and retires sources; it never publishes or serves anything
 * (M3.2). Every write records the staff actor and reason in the same
 * transaction; audit metadata names IDs and the operation, never source text.
 */
@Injectable()
export class EvidenceSourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  list(query: EvidenceSourceQueryDto) {
    return this.prisma.evidenceSource.findMany({
      where: { ...(query.status ? { status: query.status } : {}), ...(query.type ? { type: query.type } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: (query.limit ?? 200) + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
  }

  async get(id: string) {
    const source = await this.prisma.evidenceSource.findUnique({ where: { id } });
    if (!source) throw new NotFoundException('Evidence source not found');
    return source;
  }

  create(staffId: string, dto: CreateEvidenceSourceDto) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const source = await tx.evidenceSource.create({
          data: {
            type: dto.type,
            title: dto.title,
            publisher: dto.publisher,
            edition: dto.edition ?? null,
            reference: dto.reference ?? null,
            publicationYear: dto.publicationYear,
            publishedOn: dto.publishedOn ? day(dto.publishedOn) : null,
            createdById: staffId,
            ...(dto.assessment ? this.assessmentData(staffId, dto.assessment) : {}),
          },
        });
        await this.audit(tx, staffId, source.id, AuditAction.CREATE, 'evidence_source_registered', dto.reason, { assessed: Boolean(dto.assessment) });
        return source;
      }),
    );
  }

  update(staffId: string, id: string, dto: UpdateEvidenceSourceDto) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, id);
        if (current.status === 'RETIRED') throw retired();
        const source = await tx.evidenceSource.update({
          where: { id },
          data: {
            ...(dto.title !== undefined ? { title: dto.title } : {}),
            ...(dto.publisher !== undefined ? { publisher: dto.publisher } : {}),
            ...(dto.edition !== undefined ? { edition: dto.edition } : {}),
            ...(dto.reference !== undefined ? { reference: dto.reference } : {}),
            ...(dto.publishedOn !== undefined ? { publishedOn: day(dto.publishedOn) } : {}),
            ...(dto.assessment ? this.assessmentData(staffId, dto.assessment) : {}),
          },
        });
        const changed = (['title', 'publisher', 'edition', 'reference', 'publishedOn', 'assessment'] as const).filter((field) => dto[field] !== undefined);
        await this.audit(tx, staffId, id, AuditAction.UPDATE, dto.assessment ? 'evidence_source_assessed' : 'evidence_source_updated', dto.reason, {
          changedFields: [...changed].sort(),
        });
        return source;
      }),
    );
  }

  retire(staffId: string, id: string, reason: string) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, id);
        if (current.status === 'RETIRED') throw retired();
        const source = await tx.evidenceSource.update({
          where: { id },
          data: { status: 'RETIRED', retiredAt: new Date(), retiredById: staffId, retiredReason: reason },
        });
        await this.audit(tx, staffId, id, AuditAction.UPDATE, 'evidence_source_retired', reason);
        return source;
      }),
    );
  }

  // ------------------------------------------------------------------ internals

  private assessmentData(staffId: string, assessment: AssessmentDto) {
    return {
      reliability: assessment.reliability,
      relevance: assessment.relevance,
      applicability: assessment.applicability,
      nextAssessmentDue: day(assessment.nextAssessmentDue),
      assessedById: staffId,
      assessedAt: new Date(),
    };
  }

  private async lock(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<Array<{ status: 'ACTIVE' | 'RETIRED' }>>`SELECT "status" FROM "EvidenceSource" WHERE "id" = ${id} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException('Evidence source not found');
    return rows[0];
  }

  private audit(
    tx: Tx,
    staffId: string,
    resourceId: string,
    action: AuditAction,
    operation: string,
    reason: string,
    extra: Prisma.InputJsonObject = {},
  ) {
    return this.auditService.record(
      { subjectId: null, staffActorId: staffId, action, resourceType: 'EVIDENCE_SOURCE', resourceId, metadata: { operation, reason, ...extra } },
      tx,
    );
  }
}

function retired() {
  return new ConflictException({
    statusCode: HttpStatus.CONFLICT,
    error: 'EVIDENCE_SOURCE_RETIRED',
    message: 'A retired evidence source cannot change.',
  });
}
