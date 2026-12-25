import { Readable, type PassThrough } from 'node:stream';

import { Injectable, Logger } from '@nestjs/common';
import { ZipFile } from 'yazl';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type ExportRequest } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { ConditionRecordsService } from '../../condition-modules/condition-records.service.js';
import { HealthTimelineService } from '../../health-timeline/health-timeline.service.js';
import { ListHealthTimelineDto } from '../../health-timeline/dto/list-health-timeline.dto.js';
import { isDamagedFile } from '../../private-storage/encryption/stored-file.errors.js';
import { LocalPrivateStorageService } from '../../private-storage/local-private-storage.service.js';
import { DATA_RIGHTS_REGISTRY } from '../data-rights.registry.js';
import { EXPORT_LIFETIME_MS, EXPORT_PAGE, EXPORT_SCHEMA_VERSION, EXPORT_TRANSACTION_TIMEOUT_MS } from './export.constants.js';
import { csvLine, digested, extensionFor, type FileDigest } from './export-format.js';
import { EXPORT_TABLES, MEDICATION_REVISIONS, MEDICATION_TABLES, neverPadded } from './export-tables.js';
import { shareAccountData } from '../account-lock.js';

/** A stable reason for a failed export; never any of her content. */
export class ExportFailure extends Error {
  constructor(readonly code: 'DOCUMENT_UNAVAILABLE' | 'DOCUMENT_CHECKSUM_MISMATCH' | 'EXPORT_BUILD_FAILED') {
    super(code);
  }
}

type Tx = Prisma.TransactionClient;
type StoredArchive = Awaited<ReturnType<LocalPrivateStorageService['storeExport']>>;

interface ManifestFile extends FileDigest {
  path: string;
  records?: number;
}

/**
 * Builds one export archive (M2.7 stage B; DAT-003 to DAT-006): everything the registry says is hers, as JSON and CSV,
 * her original documents byte for byte, and a manifest with a hash of every file. All database reads use one snapshot.
 */
@Injectable()
export class ExportBuilderService {
  private readonly logger = new Logger(ExportBuilderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LocalPrivateStorageService,
    private readonly timeline: HealthTimelineService,
    private readonly audit: AuditService,
    private readonly conditionModules: ConditionRecordsService,
  ) {}

  /** Safe to run again for the same request: only a requested or interrupted one is built. */
  async build(exportId: string): Promise<'READY' | 'NOTHING_TO_DO'> {
    // M11.4 Amendment 1, A5: the claim waits for a deletion of hers that is committing, so the build reads after it.
    const claimed = await this.prisma.$transaction(async (tx) => {
      const owner = await tx.exportRequest.findUnique({ where: { id: exportId }, select: { userId: true } });
      if (!owner) return 0;
      await shareAccountData(tx, owner.userId);
      const changed = await tx.exportRequest.updateMany({
        where: { id: exportId, status: { in: ['REQUESTED', 'RUNNING'] } },
        data: { status: 'RUNNING', attempts: { increment: 1 } },
      });
      return changed.count;
    });
    if (claimed !== 1) return 'NOTHING_TO_DO';
    const request = await this.prisma.exportRequest.findUniqueOrThrow({ where: { id: exportId } });

    const stored = await this.archive(request);
    const ready = await this.prisma.$transaction(async (tx) => {
      // D6, IDN-076: while a deletion is pending, the export stays until the erasure.
      const pending = await tx.deletionRequest.findFirst({ where: { userId: request.userId, status: { in: ['SCHEDULED', 'BLOCKED'] } }, select: { effectiveAt: true } });
      const expiresAt = new Date(Math.max(Date.now() + EXPORT_LIFETIME_MS, pending?.effectiveAt.getTime() ?? 0));
      const changed = await tx.exportRequest.updateMany({
        where: { id: exportId, status: 'RUNNING' },
        data: { status: 'READY', artefactKey: stored.storageKey, artefactSha256: stored.checksum, sizeBytes: BigInt(stored.size), expiresAt, failureCode: null },
      });
      if (changed.count !== 1) return false;
      await this.audit.record(
        { subjectId: request.userId, actorId: null, action: AuditAction.EXPORT, resourceType: 'DATA_EXPORT', resourceId: exportId, metadata: { operation: 'export_ready', scope: request.scope } },
        tx,
      );
      return true;
    });
    // She cancelled it while it was being built: nothing of it stays.
    if (!ready) await this.storage.deleteExport(stored.storageKey);
    return ready ? 'READY' : 'NOTHING_TO_DO';
  }

  /** If the snapshot fails after the archive reached storage, it belongs to nothing and goes. */
  private async archive(request: ExportRequest): Promise<StoredArchive> {
    let stored: StoredArchive | undefined;
    try {
      await this.writeArchive(request, (archive) => (stored = archive));
    } catch (error) {
      if (stored) await this.storage.deleteExport(stored.storageKey);
      throw error;
    }
    return stored!;
  }

  async fail(exportId: string, code: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.exportRequest.updateMany({ where: { id: exportId, status: { in: ['REQUESTED', 'RUNNING'] } }, data: { status: 'FAILED', failureCode: code } });
      if (changed.count !== 1) return;
      const request = await tx.exportRequest.findUniqueOrThrow({ where: { id: exportId } });
      await this.audit.record(
        { subjectId: request.userId, actorId: null, action: AuditAction.EXPORT, resourceType: 'DATA_EXPORT', resourceId: exportId, metadata: { operation: 'export_failed', failureCode: code } },
        tx,
      );
    });
  }

  /** The archive is encrypted into private storage as it is produced; `keep` is told as soon as it is there. */
  private async writeArchive(request: ExportRequest, keep: (archive: StoredArchive) => void): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        // No single read of the export may run away with the database server.
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '60s'`);
        const zip = new ZipFile();
        const files: ManifestFile[] = [];
        const output = zip.outputStream as PassThrough;
        let failure: unknown;
        // A failed entry ends the output, so that storage drops what it has written.
        zip.once('error', (error) => {
          failure = error;
          output.destroy(error);
        });
        const written = this.storage.storeExport(output);
        // Awaited below; this only keeps an early failure from counting as unhandled.
        written.catch(() => undefined);

        /** Entries are produced one after another, each only when the archive reaches it. */
        const add = (path: string, source: () => AsyncIterable<string | Buffer>, records?: () => number) => {
          zip.addReadStreamLazy(path, {}, (callback) => {
            const stream = Readable.from(digested(source(), (digest) => files.push({ path, ...digest, ...(records ? { records: records() } : {}) })), { objectMode: false });
            stream.on('error', (error) => zip.emit('error', error));
            callback(null, stream);
          });
        };

        if (request.scope === 'TIMELINE') this.addTimeline(tx, request, add);
        else await this.addTables(tx, request, add);
        if (request.scope === 'ALL') {
          await this.addDocuments(tx, request, add);
          await this.addPhotos(tx, request, add);
        }
        // DAT-007: her report for each condition module she uses, built from the same records as data/.
        if (request.scope === 'ALL') {
          for (const key of await this.conditionModules.reportKeys(tx, request.userId)) {
            add(`reports/${key}.json`, () => this.conditionModules.exportReport(tx, request.userId, key));
          }
        }

        add('SCHEMA.md', async function* () {
          yield schemaText(request.scope);
        });
        // Last, so that it lists every file before it.
        add('manifest.json', async function* () {
          yield `${JSON.stringify({ schemaVersion: EXPORT_SCHEMA_VERSION, scope: request.scope, filters: request.filters ?? null, generatedAt: new Date().toISOString(), files }, null, 2)}\n`;
        });
        zip.end();
        try {
          keep(await written);
        } catch (error) {
          throw failure ?? error;
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: EXPORT_TRANSACTION_TIMEOUT_MS, maxWait: 30_000 },
    );
  }

  private async addTables(tx: Tx, request: ExportRequest, add: (path: string, source: () => AsyncIterable<string>, records?: () => number) => void) {
    const columns = await tx.$queryRawUnsafe<Array<{ table: string; column: string }>>(
      `SELECT table_name::text AS "table", column_name::text AS "column" FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
    );
    const columnsOf = (table: string) => columns.filter((value) => value.table === table).map((value) => value.column);
    const tables = request.scope === 'MEDICATIONS' ? [...MEDICATION_TABLES] : Object.keys(EXPORT_TABLES);

    for (const table of tables) {
      const spec = EXPORT_TABLES[table];
      const where = request.scope === 'MEDICATIONS' && table === 'RecordRevision' ? MEDICATION_REVISIONS : spec.rows;
      let object = spec.shape ?? 'to_jsonb(t)';
      if (spec.omit) object = `(${object}) - ARRAY[${spec.omit.map((name) => `'${name}'`).join(', ')}]`;
      // The earlier versions of a record hold the same date columns.
      if (table === 'RecordRevision') object = `jsonb_set(${object}, '{snapshot}', (t."snapshot" || ${neverPadded('t."snapshot"')}) - 'actorId')`;
      else if (columnsOf(table).some((name) => name.endsWith('Precision'))) object = `(${object}) || ${neverPadded('to_jsonb(t)')}`;

      const read = () => this.rows(tx, table, object, where, request.userId);
      let count = 0;
      add(`data/${table}.json`, async function* () {
        yield '[';
        for await (const row of read()) {
          yield `${count === 0 ? '\n' : ',\n'}${row}`;
          count += 1;
        }
        yield '\n]\n';
      }, () => count);

      const header = spec.header ? spec.header(columnsOf(table)) : columnsOf(table).filter((name) => !spec.omit?.includes(name));
      let rows = 0;
      add(`data/${table}.csv`, async function* () {
        yield csvLine(header);
        for await (const row of read()) {
          const value = JSON.parse(row) as Record<string, unknown>;
          rows += 1;
          yield csvLine(header.map((name) => value[name]));
        }
      }, () => rows);
    }
  }

  /** Her rows of one table as JSON text exactly as the database writes it, in pages by id. */
  private async *rows(tx: Tx, table: string, object: string, where: string, userId: string): AsyncGenerator<string> {
    let after = '';
    for (;;) {
      const page = await tx.$queryRawUnsafe<Array<{ id: string; row: string }>>(
        `SELECT t."id" AS "id", (${object})::text AS "row" FROM "${table}" t WHERE (${where}) AND t."id" > $2 ORDER BY t."id" LIMIT ${EXPORT_PAGE}`,
        userId,
        after,
      );
      for (const value of page) yield value.row;
      if (page.length < EXPORT_PAGE) return;
      after = page[page.length - 1].id;
    }
  }

  /** DAT-005: the timeline she chose, filtered exactly as the timeline itself filters. */
  private addTimeline(tx: Tx, request: ExportRequest, add: (path: string, source: () => AsyncIterable<string>, records?: () => number) => void) {
    const filters = Object.assign(new ListHealthTimelineDto(), (request.filters ?? {}) as Record<string, unknown>);
    const items = () => this.timeline.itemsForExport(tx, request.userId, filters);
    let count = 0;
    add('timeline.json', async function* () {
      yield '[';
      for await (const item of items()) {
        yield `${count === 0 ? '\n' : ',\n'}${JSON.stringify(item)}`;
        count += 1;
      }
      yield '\n]\n';
    }, () => count);
    let rows = 0;
    const header = ['id', 'type', 'date', 'datePrecision', 'title', 'summary', 'source', 'verification', 'inputChannel', 'recordType', 'recordId'];
    add('timeline.csv', async function* () {
      yield csvLine(header);
      for await (const item of items()) {
        rows += 1;
        yield csvLine([item.id, item.type, item.date?.value ?? null, item.datePrecision, item.title, item.summary, item.provenance.source, item.provenance.verification, item.provenance.inputChannel, item.provenance.sourceType, item.provenance.sourceId]);
      }
    }, () => rows);
  }

  /** M12.2: the photographs she kept in a pregnancy, as stored (without the location data removed on upload), checked against their hash. */
  private async addPhotos(tx: Tx, request: ExportRequest, add: (path: string, source: () => AsyncIterable<Buffer>) => void) {
    const photos = await tx.pregnancyPhoto.findMany({ where: { userId: request.userId }, select: { id: true, mimeType: true, storageKey: true, checksum: true }, orderBy: { id: 'asc' } });
    const storage = this.storage;
    const logger = this.logger;
    for (const photo of photos) {
      add(`photos/${photo.id}.${extensionFor(photo.mimeType)}`, async function* () {
        const failure = (error: unknown) => {
          if (!isDamagedFile(error)) return new ExportFailure('DOCUMENT_UNAVAILABLE');
          logger.error({ msg: 'stored photograph differs from its upload', photoId: photo.id });
          return new ExportFailure('DOCUMENT_CHECKSUM_MISMATCH');
        };
        const source = await storage.openReadStream(photo.storageKey).catch((error: unknown) => {
          throw failure(error);
        });
        let digest: FileDigest | undefined;
        try {
          yield* digested(source, (value) => (digest = value));
        } catch (error) {
          throw failure(error);
        }
        if (digest!.sha256 !== photo.checksum) {
          logger.error({ msg: 'stored photograph differs from its upload', photoId: photo.id });
          throw new ExportFailure('DOCUMENT_CHECKSUM_MISMATCH');
        }
      });
    }
  }

  /** DAT-004: her originals, byte for byte, checked against the hash taken when she uploaded them. */
  private async addDocuments(tx: Tx, request: ExportRequest, add: (path: string, source: () => AsyncIterable<Buffer>) => void) {
    const documents = await tx.medicalDocument.findMany({ where: { userId: request.userId }, select: { id: true, mimeType: true, storageKey: true, checksum: true }, orderBy: { id: 'asc' } });
    const storage = this.storage;
    const logger = this.logger;
    for (const document of documents) {
      add(`documents/${document.id}.${extensionFor(document.mimeType)}`, async function* () {
        // A damaged file differs from its upload; anything else means it cannot be had.
        const failure = (error: unknown) => {
          if (!isDamagedFile(error)) return new ExportFailure('DOCUMENT_UNAVAILABLE');
          logger.error({ msg: 'stored document differs from its upload', documentId: document.id });
          return new ExportFailure('DOCUMENT_CHECKSUM_MISMATCH');
        };
        const source = await storage.openReadStream(document.storageKey).catch((error: unknown) => {
          throw failure(error);
        });
        let digest: FileDigest | undefined;
        try {
          yield* digested(source, (value) => (digest = value));
        } catch (error) {
          throw failure(error);
        }
        if (document.checksum && digest!.sha256 !== document.checksum) {
          logger.error({ msg: 'stored document differs from its upload', documentId: document.id });
          throw new ExportFailure('DOCUMENT_CHECKSUM_MISMATCH');
        }
      });
    }
  }
}

/** What the files mean. Table descriptions come from the registry. */
function schemaText(scope: string): string {
  const tables = scope === 'TIMELINE' ? [] : scope === 'MEDICATIONS' ? [...MEDICATION_TABLES] : Object.keys(EXPORT_TABLES);
  return [
    '# Your FEMME data export',
    '',
    '`manifest.json` lists every file with its size and SHA-256. `data/` holds one table per file, as JSON (exact values) and CSV (for spreadsheets; a cell that a spreadsheet would run as a formula starts with an apostrophe). `documents/` holds your original files. `reports/`, when present, holds one summary for each condition module you use, made from the records in `data/`.',
    '',
    'Times are UTC. A date you know only to the month or year is written as `YYYY-MM` or `YYYY`. `source`, `verification` and `inputChannel` say where a value came from. Earlier versions of a record are in `RecordRevision`. A record with `duplicateOfId` is one you set aside as a duplicate; it is still yours and still here.',
    '',
    'Not included: passwords, sign-in tokens and sessions, other people’s identities and FEMME staff data.',
    '',
    ...(tables.length ? ['| File | What it holds |', '|---|---|', ...tables.map((table) => `| data/${table} | ${DATA_RIGHTS_REGISTRY[table].holds} |`)] : ['`timeline.json` and `timeline.csv` hold the timeline entries matching the filters in the manifest.']),
    '',
  ].join('\n');
}
