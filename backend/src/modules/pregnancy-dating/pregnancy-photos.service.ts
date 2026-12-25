import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { readFile, stat, writeFile } from 'node:fs/promises';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DocumentFileValidationService } from '../private-storage/document-file-validation.service.js';
import { ImageStructureError, sniffImage, stripImageMetadata } from '../private-storage/image-metadata.js';
import { PRIVATE_DOCUMENT_STORAGE, getMaximumDocumentSizeBytes } from '../private-storage/private-storage.constants.js';
import type { PrivateDocumentStorage } from '../private-storage/private-storage.types.js';
import type { CreatePregnancyPhotoDto, UpdatePregnancyPhotoDto } from './pregnancy-photos.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;
/** Engineering limits, not clinical values: photographs in one pregnancy, and in all of hers. */
export const MAX_PHOTOS_PER_PREGNANCY = 50;
export const MAX_PHOTOS_PER_WOMAN = 200;
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

interface PhotoRow extends StoredProvenance, RevisionColumns {
  id: string;
  pregnancyId: string;
  day: Date;
  caption: string | null;
  mimeType: string;
  fileSize: number;
  checksum: string;
  createdAt: Date;
}

const response = (row: PhotoRow) =>
  withRevisionMarker({
    id: row.id,
    pregnancyId: row.pregnancyId,
    day: serializeCalendarDate(row.day)!,
    caption: row.caption,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    sha256: row.checksum,
    /** The route that returns the file, to her only. There is no public address. */
    file: `/health/pregnancy/${row.pregnancyId}/photos/${row.id}/file`,
    createdAt: row.createdAt,
    source: row.source,
    verification: row.verification,
    inputChannel: row.inputChannel,
    revision: row.revision,
    lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * Photographs she keeps in a pregnancy (M12.2 stage D, D7, PRG-018): images only, scanned for malware, stripped of the place, time and
 * device the camera wrote into them, stored encrypted in private storage and returned only to her by an authorised route. Never a public
 * address, never on a timeline or a share. At most {@link MAX_PHOTOS_PER_PREGNANCY} to a pregnancy and {@link MAX_PHOTOS_PER_WOMAN} in all.
 */
@Injectable()
export class PregnancyPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly validation: DocumentFileValidationService,
    @Inject(PRIVATE_DOCUMENT_STORAGE) private readonly storage: PrivateDocumentStorage,
    private readonly outbox: OutboxService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(userId: string, pregnancyId: string) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const rows = await this.prisma.pregnancyPhoto.findMany({ where: { userId, pregnancyId }, orderBy: [{ day: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
    return { data: rows.map(response) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.pregnancyPhoto.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return response(row);
  }

  async create(userId: string, pregnancyId: string, dto: CreatePregnancyPhotoDto, file: Express.Multer.File | undefined) {
    const day = this.day(dto.day);
    if (!file?.path) throw new BadRequestException('A photograph is required');
    await this.assertHers(this.prisma, userId, pregnancyId);
    // refused before anything is stored: the counts, then the picture itself
    await this.assertRoom(this.prisma, userId, pregnancyId);
    await this.clean(file.path);
    // stored encrypted after the scan; from here a failure must take the file out again
    const stored = await this.validation.validateAndStore(file, ['image/jpeg', 'image/png', 'image/webp']);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const found = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Pregnancy" WHERE "id" = ${pregnancyId} AND "userId" = ${userId} FOR SHARE`;
        if (found.length === 0) throw new NotFoundException('Record not found');
        await this.assertRoom(tx, userId, pregnancyId);
        if (await tx.pregnancyPhoto.count({ where: { userId, pregnancyId, checksum: stored.checksum } })) throw new ConflictException('This photograph is already in this pregnancy');
        const row = await tx.pregnancyPhoto.create({
          data: {
            userId, pregnancyId, day, caption: dto.caption ?? null, storageKey: stored.storageKey, mimeType: stored.mimeType, fileSize: stored.size, checksum: stored.checksum,
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          },
        });
        await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pregnancy_photo_created');
        return response(row);
      });
    } catch (error) {
      await this.storage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  /** The file, after her ownership is checked: the bytes as they were stored, nothing else about her. */
  async file(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.pregnancyPhoto.findFirst({ where: { id, userId, pregnancyId }, select: { id: true, storageKey: true, mimeType: true, fileSize: true } });
    if (!row) throw new NotFoundException('Record not found');
    return { stream: await this.storage.openReadStream(row.storageKey), mimeType: row.mimeType, fileSize: String(row.fileSize), filename: `pregnancy-photo-${row.id}.${EXTENSIONS[row.mimeType] ?? 'bin'}` };
  }

  async update(userId: string, pregnancyId: string, id: string, dto: UpdatePregnancyPhotoDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changedFields = [...(dto.day != null ? ['day'] : []), ...(dto.caption !== undefined ? ['caption'] : [])];
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const day = dto.day == null ? undefined : this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PregnancyPhoto" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.pregnancyPhoto.findFirst({ where: { id, userId, pregnancyId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      const row = await tx.pregnancyPhoto.update({ where: { id }, data: { ...(day !== undefined ? { day } : {}), ...(dto.caption !== undefined ? { caption: dto.caption } : {}) } });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'pregnancy_photo_updated');
      return response(row);
    });
  }

  /** The record goes, and the file is removed after that commits and retried until it is gone, as for a document. */
  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PregnancyPhoto" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.pregnancyPhoto.findFirst({ where: { id, userId, pregnancyId }, select: { id: true, storageKey: true } });
      if (!existing) throw new NotFoundException('Record not found');
      const [, shard, object] = existing.storageKey.split('/');
      await tx.pregnancyPhoto.delete({ where: { id } });
      await this.outbox.enqueue(tx, { type: 'storage.delete', dedupeKey: id, payload: { shard, object } });
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pregnancy_photo_deleted');
      return { id, deleted: true };
    });
  }

  // ----

  /** Takes the place, time and device out of the staged file, and refuses anything that is not a readable image. */
  private async clean(path: string): Promise<void> {
    const info = await stat(path);
    if (!info.isFile() || info.size <= 0 || info.size > getMaximumDocumentSizeBytes()) throw new BadRequestException('The photograph is empty or too large');
    const bytes = await readFile(path);
    const kind = sniffImage(bytes);
    if (!kind) throw new BadRequestException('Only a JPEG, PNG or WebP photograph is accepted');
    try {
      await writeFile(path, stripImageMetadata(bytes, kind));
    } catch (error) {
      if (error instanceof ImageStructureError) throw new BadRequestException('The photograph could not be read');
      throw error;
    }
  }

  private async assertRoom(db: Tx | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if ((await db.pregnancyPhoto.count({ where: { userId, pregnancyId } })) >= MAX_PHOTOS_PER_PREGNANCY) throw new ConflictException('This pregnancy already holds as many photographs as are allowed');
    if ((await db.pregnancyPhoto.count({ where: { userId } })) >= MAX_PHOTOS_PER_WOMAN) throw new ConflictException('You already keep as many pregnancy photographs as are allowed');
  }

  private async assertHers(db: Tx | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if (!(await db.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth. */
  private day(value: string): Date {
    const day = parseCalendarDate(value, 'day')!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('day must not be before 1900');
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException('day must not be in the future');
    return day;
  }

  /** The act only: no day, caption, file name or location. */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PREGNANCY_PHOTO', resourceId, metadata: { operation } }, tx);
  }
}
