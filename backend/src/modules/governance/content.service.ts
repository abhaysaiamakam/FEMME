import { createHash } from 'node:crypto';

import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { guarded } from './governance-errors.js';
import type { ContentQueryDto, CreateContentDto, EditDraftDto, NewVersionDto } from './governance.dto.js';
import { isHealthDomain, isSpecialty } from './governed-lists.js';

type Tx = Prisma.TransactionClient;

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

const include = { versions: { orderBy: { number: 'asc' as const }, include: { evidence: { select: { evidenceSourceId: true } } } } };

/**
 * Governed content registry (M3.1, GOV-020, GOV-022). Staff only. Creates an
 * item with its first DRAFT version, adds new drafts and edits a draft.
 * Review, approval, publication and retirement are M3.2: no route here moves
 * a version past DRAFT, and nothing is served to patients.
 *
 * Integrity rule added in this stage (flagged in the records): only the
 * author may edit their own draft. The database independently enforces
 * everything else (immutability after DRAFT, author != reviewer, evidence).
 */
@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  list(query: ContentQueryDto) {
    return this.prisma.contentItem.findMany({
      where: { ...(query.healthDomain ? { healthDomain: query.healthDomain } : {}), ...(query.contentClass ? { contentClass: query.contentClass } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: (query.limit ?? 200) + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include,
    });
  }

  async get(id: string) {
    const item = await this.prisma.contentItem.findUnique({ where: { id }, include });
    if (!item) throw new NotFoundException('Content item not found');
    return item;
  }

  create(staffId: string, dto: CreateContentDto) {
    this.assertGovernedKeys(dto.healthDomain, dto.specialty);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const item = await tx.contentItem.create({
          data: {
            key: dto.key,
            contentClass: dto.contentClass,
            language: dto.language ?? 'en',
            healthDomain: dto.healthDomain,
            specialty: dto.specialty,
            createdById: staffId,
          },
        });
        const version = await this.insertVersion(tx, staffId, item.id, 1, dto.title, dto.body, dto.evidenceSourceIds);
        await this.audit(tx, staffId, 'CONTENT_ITEM', item.id, AuditAction.CREATE, 'content_item_created', dto.reason, { versionId: version.id, number: 1 });
        return tx.contentItem.findUniqueOrThrow({ where: { id: item.id }, include });
      }),
    );
  }

  newVersion(staffId: string, itemId: string, dto: NewVersionDto) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        // Serialises concurrent new versions of one item; the unique (item, number) is the backstop.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ContentItem" WHERE "id" = ${itemId} FOR UPDATE`;
        if (!locked[0]) throw new NotFoundException('Content item not found');
        const last = await tx.contentVersion.aggregate({ where: { contentItemId: itemId }, _max: { number: true } });
        const number = (last._max.number ?? 0) + 1;
        const version = await this.insertVersion(tx, staffId, itemId, number, dto.title, dto.body, dto.evidenceSourceIds);
        await this.audit(tx, staffId, 'CONTENT_VERSION', version.id, AuditAction.CREATE, 'content_version_drafted', dto.reason, { contentItemId: itemId, number });
        return tx.contentVersion.findUniqueOrThrow({ where: { id: version.id }, include: { evidence: { select: { evidenceSourceId: true } } } });
      }),
    );
  }

  editDraft(staffId: string, itemId: string, versionId: string, dto: EditDraftDto) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string; status: string; authorId: string }>>`
          SELECT "id", "status"::text AS "status", "authorId" FROM "ContentVersion"
          WHERE "id" = ${versionId} AND "contentItemId" = ${itemId} FOR UPDATE`;
        const current = rows[0];
        if (!current) throw new NotFoundException('Content version not found');
        if (current.status !== 'DRAFT') {
          throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'CONTENT_VERSION_NOT_DRAFT', message: 'Only a draft can be edited.' });
        }
        if (current.authorId !== staffId) {
          throw new ForbiddenException({ statusCode: HttpStatus.FORBIDDEN, error: 'CONTENT_DRAFT_AUTHOR_ONLY', message: 'Only the author can edit this draft.' });
        }
        await tx.contentVersionEvidence.deleteMany({ where: { contentVersionId: versionId } });
        await tx.contentVersion.update({ where: { id: versionId }, data: { title: dto.title, body: dto.body, bodySha256: sha256(dto.body) } });
        await this.cite(tx, versionId, dto.evidenceSourceIds);
        await this.audit(tx, staffId, 'CONTENT_VERSION', versionId, AuditAction.UPDATE, 'content_draft_edited', dto.reason, { contentItemId: itemId });
        return tx.contentVersion.findUniqueOrThrow({ where: { id: versionId }, include: { evidence: { select: { evidenceSourceId: true } } } });
      }),
    );
  }

  // ------------------------------------------------------------------ internals

  private assertGovernedKeys(healthDomain: string, specialty: string) {
    if (!isHealthDomain(healthDomain)) throw badRequest('HEALTH_DOMAIN_UNKNOWN', 'Unknown health domain.');
    if (!isSpecialty(specialty)) throw badRequest('SPECIALTY_UNKNOWN', 'Unknown specialty.');
  }

  private async insertVersion(tx: Tx, staffId: string, contentItemId: string, number: number, title: string, body: string, sourceIds?: string[]) {
    const version = await tx.contentVersion.create({
      data: { contentItemId, number, title, body, bodySha256: sha256(body), status: 'DRAFT', authorId: staffId },
    });
    await this.cite(tx, version.id, sourceIds);
    return version;
  }

  private async cite(tx: Tx, contentVersionId: string, sourceIds?: string[]) {
    if (!sourceIds?.length) return;
    await tx.contentVersionEvidence.createMany({ data: sourceIds.map((evidenceSourceId) => ({ contentVersionId, evidenceSourceId })) });
  }

  private audit(
    tx: Tx,
    staffId: string,
    resourceType: string,
    resourceId: string,
    action: AuditAction,
    operation: string,
    reason: string,
    extra: Prisma.InputJsonObject,
  ) {
    // Content-free: IDs and the operation, never the title or body.
    return this.auditService.record({ subjectId: null, staffActorId: staffId, action, resourceType, resourceId, metadata: { operation, reason, ...extra } }, tx);
  }
}

function badRequest(error: string, message: string) {
  return new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error, message });
}
