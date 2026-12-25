import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, DocumentStatus, type DocumentTagKind, type Prisma } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { DOCUMENT_LIFE_STAGES, MAX_TAGS_PER_DOCUMENT, MAX_TAGS_PER_PERSON } from './document-tag.constants.js';
import type { AddDocumentTagDto } from './dto/add-document-tag.dto.js';
import { recordDocumentEvent } from '../document-events.js';

type Tx = Prisma.TransactionClient;

const SHOWN = { id: true, kind: true, conditionId: true, lifeStage: true, label: true, condition: { select: { name: true } } } as const;
type Shown = Prisma.DocumentTagGetPayload<{ select: typeof SHOWN }>;

const view = (tag: Shown) => ({
  id: tag.id,
  kind: tag.kind,
  ...(tag.kind === 'CONDITION' ? { conditionId: tag.conditionId, name: tag.condition?.name ?? null } : {}),
  ...(tag.kind === 'LIFE_STAGE' ? { lifeStage: tag.lifeStage } : {}),
  ...(tag.kind === 'PROVIDER' || tag.kind === 'CUSTOM' ? { label: tag.label } : {}),
});

/**
 * Her filing labels on her own documents (M5.2, DOC-006, ADR-076).
 *
 * This is the only place that reads or writes them, besides her data export and deletion (plan A1); a
 * test holds that list. Every method takes the owner from the session: there is no way to ask about
 * anyone else's. Tag text goes into no audit entry, log or error (A4), and filters use opaque ids so that
 * it never appears in an address.
 */
@Injectable()
export class DocumentTagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Narrows her own document list to one tag. Another person's tag id matches nothing of hers. */
  listFilter(ownerId: string, tagId: string): Prisma.MedicalDocumentWhereInput {
    return { tagLinks: { some: { tagId, userId: ownerId } } };
  }

  /** All her tags, with how many documents carry each, and the life stages she may choose. */
  async mine(ownerId: string) {
    const tags = await this.prisma.documentTag.findMany({
      where: { userId: ownerId },
      select: { ...SHOWN, _count: { select: { links: true } } },
      orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return { tags: tags.map(({ _count, ...tag }) => ({ ...view(tag), documents: _count.links })), lifeStages: DOCUMENT_LIFE_STAGES };
  }

  async onDocument(ownerId: string, documentId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.ownDocument(tx, ownerId, documentId, false);
      return this.shown(tx, documentId);
    });
  }

  /** Adding a tag that is already there changes and records nothing. */
  async add(ownerId: string, documentId: string, dto: AddDocumentTagDto) {
    const value = tagValue(dto);
    return this.prisma.$transaction(async (tx) => {
      // Locks in one order everywhere: the document, then the condition, then her tags.
      const document = await this.ownDocument(tx, ownerId, documentId, true);
      if (document.status === DocumentStatus.ARCHIVED) throw new ConflictException('An archived document cannot be tagged');
      if (value.conditionId) {
        const found = await tx.$queryRaw<unknown[]>`SELECT "id" FROM "MedicalCondition" WHERE "id" = ${value.conditionId} AND "userId" = ${ownerId} FOR KEY SHARE`;
        if (!found.length) throw new BadRequestException('conditionId must name one of your recorded conditions');
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-tags:${ownerId}`}))`;

      const key = { userId: ownerId, kind: dto.kind, valueKey: value.valueKey };
      let tag = await tx.documentTag.findUnique({ where: { userId_kind_valueKey: key }, select: { id: true } });
      if (tag && (await tx.documentTagLink.count({ where: { documentId, tagId: tag.id } }))) return this.shown(tx, documentId);
      if ((await tx.documentTagLink.count({ where: { documentId } })) >= MAX_TAGS_PER_DOCUMENT) {
        throw new ConflictException(`A document can have at most ${MAX_TAGS_PER_DOCUMENT} tags`);
      }
      if (!tag) {
        if ((await tx.documentTag.count({ where: { userId: ownerId } })) >= MAX_TAGS_PER_PERSON) {
          throw new ConflictException(`You can have at most ${MAX_TAGS_PER_PERSON} different tags`);
        }
        tag = await tx.documentTag.create({
          data: { ...key, conditionId: value.conditionId ?? null, lifeStage: value.lifeStage ?? null, label: value.label ?? null },
          select: { id: true },
        });
      }
      await tx.documentTagLink.create({ data: { documentId, tagId: tag.id, userId: ownerId } });
      await this.record(tx, ownerId, documentId, 'medical_document_tag_added', dto.kind);
      return this.shown(tx, documentId);
    });
  }

  async remove(ownerId: string, documentId: string, tagId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.ownDocument(tx, ownerId, documentId, true);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-tags:${ownerId}`}))`;
      const link = await tx.documentTagLink.findUnique({
        where: { documentId_tagId: { documentId, tagId } },
        select: { tag: { select: { kind: true } } },
      });
      if (!link) throw new NotFoundException('Tag not found on this document');
      await tx.documentTagLink.delete({ where: { documentId_tagId: { documentId, tagId } } });
      await this.record(tx, ownerId, documentId, 'medical_document_tag_removed', link.tag.kind);
      return this.shown(tx, documentId);
    });
  }

  /**
   * New words for one of her provider or custom tags, on every document that carries it (DOC-006). A condition tag
   * follows its condition and a life stage is a fixed choice: those are removed and added instead.
   */
  async rename(ownerId: string, tagId: string, label: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-tags:${ownerId}`}))`;
      const tag = await tx.documentTag.findFirst({ where: { id: tagId, userId: ownerId }, select: SHOWN });
      if (!tag) throw new NotFoundException('Tag not found');
      if (tag.kind !== 'PROVIDER' && tag.kind !== 'CUSTOM') throw new BadRequestException('Only a provider or custom tag can be renamed');
      if (tag.label === label) return view(tag);

      const valueKey = label.toLowerCase();
      if (await tx.documentTag.count({ where: { userId: ownerId, kind: tag.kind, valueKey, id: { not: tagId } } })) {
        throw new ConflictException('You already have that tag');
      }
      const renamed = await tx.documentTag.update({ where: { id: tagId }, data: { label, valueKey }, select: SHOWN });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'DOCUMENT_TAG', resourceId: tagId, metadata: { operation: 'document_tag_renamed', tagKind: tag.kind } },
        tx,
      );
      return view(renamed);
    });
  }

  /** Another person's document answers as a missing one, whatever she has been given access to. */
  private async ownDocument(tx: Tx, ownerId: string, documentId: string, lock: boolean) {
    if (lock) await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} AND "userId" = ${ownerId} FOR UPDATE`;
    const document = await tx.medicalDocument.findFirst({ where: { id: documentId, userId: ownerId }, select: { id: true, status: true } });
    if (!document) throw new NotFoundException('Medical document not found');
    return document;
  }

  private async shown(tx: Tx, documentId: string) {
    const links = await tx.documentTagLink.findMany({
      where: { documentId },
      select: { tag: { select: SHOWN } },
      orderBy: [{ createdAt: 'asc' }, { tagId: 'asc' }],
    });
    return { documentId, tags: links.map((link) => view(link.tag)) };
  }

  private async record(tx: Tx, ownerId: string, documentId: string, operation: string, kind: DocumentTagKind) {
    await recordDocumentEvent(tx, { userId: ownerId, documentId, kind: operation === 'medical_document_tag_added' ? 'TAG_ADDED' : 'TAG_REMOVED', detail: { tagKind: kind } });
    return this.audit.record(
      { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'MEDICAL_DOCUMENT', resourceId: documentId, metadata: { operation, tagKind: kind } },
      tx,
    );
  }
}

/** The one value the kind calls for; sending another with it is refused. */
function tagValue(dto: AddDocumentTagDto): { valueKey: string; conditionId?: string; lifeStage?: string; label?: string } {
  const wanted = dto.kind === 'CONDITION' ? 'conditionId' : dto.kind === 'LIFE_STAGE' ? 'lifeStage' : 'label';
  const given = (['conditionId', 'lifeStage', 'label'] as const).filter((field) => dto[field] !== undefined);
  if (given.length !== 1 || given[0] !== wanted) throw new BadRequestException(`A ${dto.kind} tag takes ${wanted} and nothing else`);
  const value = dto[wanted] as string;
  return { [wanted]: value, valueKey: wanted === 'label' ? value.toLowerCase() : value };
}
