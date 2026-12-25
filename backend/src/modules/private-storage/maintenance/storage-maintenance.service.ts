import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import {
  buildHeader,
  createDecryptStream,
  createEncryptStream,
  parseHeader,
  startsAsEncryptedFile,
  wrappingContext,
  type EncryptedFileHeader,
} from '../encryption/encrypted-file.format.js';
import { getPrivateStorageRoot, getPrivateStorageStagingDirectory } from '../private-storage.constants.js';
import { StorageKeys } from '../storage-keys.service.js';

/** An export about to expire is left to its removal, so that a command cannot bring its file back. */
const EXPIRY_MARGIN_MS = 5 * 60_000;
/** A newer file without a record may be an upload or export that is still being recorded. */
const ORPHAN_AGE_MS = 24 * 3_600_000;
/** More than any header this format writes. */
const HEADER_PROBE_BYTES = 2048;

export interface StorageStatus {
  activeKeyId: string;
  encryptedByKey: Record<string, number>;
  unencrypted: number;
  unreadableHeader: number;
}

export interface MaintenanceResult {
  changed: number;
  /** Already as wanted. */
  unchanged: number;
  /** No record points to it (or its export is about to expire): left as it is. */
  leftAlone: number;
  /** Differs from the checksum recorded at upload: left as it is. */
  mismatched: number;
  failed: number;
}

export interface OrphanResult {
  /** Files a record points to. */
  referenced: number;
  /** Files no record points to, old enough to be certain of it. */
  orphaned: number;
  /** Files no record points to yet, too new to judge. */
  tooRecent: number;
  removed: number;
  failed: number;
  /** Why nothing was removed when removal was asked for. */
  refused?: 'LEGAL_HOLD' | 'NOTHING_REFERENCED';
}

interface StoredFile {
  storageKey: string;
  filePath: string;
}

/** What a record says about a file; `null` when nothing refers to it. */
type Reference = { checksum: string | null } | null;

/**
 * Converts files stored before encryption and moves files to the active master key (M5.1). A file is
 * replaced only after its new form has been read back in full, and only while a record still points
 * to it: deletion removes the record first, so a deleted file is never brought back. Running either
 * command again, or after an interruption, is safe. Nothing here prints a path, a key or an id.
 */
@Injectable()
export class StorageMaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: StorageKeys,
  ) {}

  async status(): Promise<StorageStatus> {
    const status: StorageStatus = { activeKeyId: this.keys.require().activeKeyId, encryptedByKey: {}, unencrypted: 0, unreadableHeader: 0 };
    for await (const file of this.files()) {
      try {
        const header = await this.header(file);
        if (!header) status.unencrypted += 1;
        else status.encryptedByKey[header.keyId] = (status.encryptedByKey[header.keyId] ?? 0) + 1;
      } catch {
        status.unreadableHeader += 1;
      }
    }
    return status;
  }

  async encryptExisting(): Promise<MaintenanceResult> {
    const keys = this.keys.require();
    return this.each(async (file, reference, temporary) => {
      if (await this.header(file)) return 'unchanged';
      if (!reference) return 'leftAlone';
      const original = await digest(createReadStream(file.filePath));
      if (reference.checksum && reference.checksum !== original) return 'mismatched';
      await pipeline(createReadStream(file.filePath), await createEncryptStream(keys, file.storageKey), privateFile(temporary));
      if ((await this.readBack(temporary, file.storageKey)) !== original) return 'failed';
      return 'replace';
    });
  }

  async rewrap(): Promise<MaintenanceResult> {
    const keys = this.keys.require();
    return this.each(async (file, reference, temporary) => {
      const header = await this.header(file);
      // An unencrypted file is a job for encryptExisting.
      if (!header) return 'failed';
      if (header.keyId === keys.activeKeyId) return 'unchanged';
      if (!reference) return 'leftAlone';
      const dataKey = await keys.unwrap(header, wrappingContext(file.storageKey, header.keyId));
      const renewed = buildHeader(await keys.wrap(dataKey, (keyId) => wrappingContext(file.storageKey, keyId)));
      dataKey.fill(0);
      const content = createReadStream(file.filePath, { start: header.length });
      await pipeline(
        Readable.from(
          (async function* () {
            yield renewed;
            yield* content;
          })(),
          { objectMode: false },
        ),
        privateFile(temporary),
      );
      // Reading it back authenticates every byte, so a damaged file is not carried over.
      const original = await this.readBack(temporary, file.storageKey);
      if (reference.checksum && reference.checksum !== original) return 'mismatched';
      return 'replace';
    });
  }

  /**
   * Stored files that no record points to, left by a crash between storing and recording (TD-110).
   * Reports them; removes them only when asked. Nothing is removed while any legal hold is active,
   * because such a file cannot be told apart from a held one, nor when no file at all is referenced,
   * which means the database is not the one these files belong to. Only `documents/` and `exports/`
   * are looked at: anything new that keeps files there must be added to `isReferenced`.
   */
  async orphans(remove: boolean): Promise<OrphanResult> {
    const result: OrphanResult = { referenced: 0, orphaned: 0, tooRecent: 0, removed: 0, failed: 0 };
    const cutoff = Date.now() - ORPHAN_AGE_MS;
    const found: StoredFile[] = [];
    for await (const file of this.files()) {
      if (await this.isReferenced(file.storageKey)) result.referenced += 1;
      else if ((await lstat(file.filePath)).mtimeMs > cutoff) result.tooRecent += 1;
      else found.push(file);
    }
    result.orphaned = found.length;
    if (!remove || !found.length) return result;

    if (await this.prisma.legalHold.count({ where: { releasedAt: null } })) return { ...result, refused: 'LEGAL_HOLD' };
    if (!result.referenced) return { ...result, refused: 'NOTHING_REFERENCED' };
    for (const file of found) {
      try {
        // Asked again at the last moment.
        if (await this.isReferenced(file.storageKey)) continue;
        await unlink(file.filePath);
        result.removed += 1;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  }

  /** Any record at all, whatever its state: removing a referenced file is another job's decision. */
  private async isReferenced(storageKey: string): Promise<boolean> {
    if (storageKey.startsWith('exports/')) return (await this.prisma.exportRequest.count({ where: { artefactKey: storageKey } })) > 0;
    // M12.2: a photograph she keeps in a pregnancy is stored beside her documents and is referenced by its own row
    return (await this.prisma.medicalDocument.count({ where: { storageKey } })) > 0 || (await this.prisma.pregnancyPhoto.count({ where: { storageKey } })) > 0;
  }

  private async each(
    work: (file: StoredFile, reference: Reference, temporary: string) => Promise<keyof MaintenanceResult | 'replace'>,
  ): Promise<MaintenanceResult> {
    const result: MaintenanceResult = { changed: 0, unchanged: 0, leftAlone: 0, mismatched: 0, failed: 0 };
    const staging = getPrivateStorageStagingDirectory();
    await mkdir(staging, { recursive: true, mode: 0o700 });
    for await (const file of this.files()) {
      const temporary = path.join(staging, `maintenance-${randomUUID()}.part`);
      try {
        const outcome = await work(file, await this.reference(this.prisma, file.storageKey, false), temporary);
        if (outcome === 'replace') result[(await this.replace(file, temporary)) ? 'changed' : 'leftAlone'] += 1;
        else result[outcome] += 1;
      } catch {
        result.failed += 1;
      } finally {
        await unlink(temporary).catch(() => undefined);
      }
    }
    return result;
  }

  /** Holds the record while the file is swapped, so a deletion waits and then removes the new file. */
  private replace(file: StoredFile, temporary: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.reference(tx, file.storageKey, true))) return false;
      if (!(await lstat(file.filePath).catch(() => null))) return false;
      await rename(temporary, file.filePath);
      return true;
    });
  }

  private async reference(db: Pick<PrismaService, '$queryRaw'>, storageKey: string, lock: boolean): Promise<Reference> {
    const soon = new Date(Date.now() + EXPIRY_MARGIN_MS);
    let rows: Array<{ checksum: string | null }>;
    if (storageKey.startsWith('exports/')) {
      rows = lock
        ? await db.$queryRaw`SELECT "artefactSha256" AS checksum FROM "ExportRequest" WHERE "artefactKey" = ${storageKey} AND "expiresAt" > ${soon} FOR UPDATE`
        : await db.$queryRaw`SELECT "artefactSha256" AS checksum FROM "ExportRequest" WHERE "artefactKey" = ${storageKey} AND "expiresAt" > ${soon}`;
    } else {
      rows = lock
        ? await db.$queryRaw`SELECT "checksum" FROM "MedicalDocument" WHERE "storageKey" = ${storageKey} FOR UPDATE`
        : await db.$queryRaw`SELECT "checksum" FROM "MedicalDocument" WHERE "storageKey" = ${storageKey}`;
      if (rows.length === 0) {
        // M12.2: or a pregnancy photograph
        rows = lock
          ? await db.$queryRaw`SELECT "checksum" FROM "PregnancyPhoto" WHERE "storageKey" = ${storageKey} FOR UPDATE`
          : await db.$queryRaw`SELECT "checksum" FROM "PregnancyPhoto" WHERE "storageKey" = ${storageKey}`;
      }
    }
    return rows[0] ?? null;
  }

  private async *files(): AsyncGenerator<StoredFile> {
    const root = getPrivateStorageRoot();
    for (const area of ['documents', 'exports']) {
      const entries = await readdir(path.join(root, area), { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const entry of entries) {
        // Links are never followed.
        if (!entry.isFile()) continue;
        const filePath = path.join(entry.parentPath, entry.name);
        yield { filePath, storageKey: path.relative(root, filePath).split(path.sep).join('/') };
      }
    }
  }

  /** `null` for an unencrypted file. Throws for a header that cannot be read. */
  private async header(file: StoredFile): Promise<EncryptedFileHeader | null> {
    const handle = await open(file.filePath, 'r');
    try {
      const probe = Buffer.alloc(HEADER_PROBE_BYTES);
      const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
      const beginning = probe.subarray(0, bytesRead);
      if (!startsAsEncryptedFile(beginning)) return null;
      const header = parseHeader(beginning);
      if (!header) throw new Error('Cut-off header');
      return header;
    } finally {
      await handle.close();
    }
  }

  private async readBack(filePath: string, storageKey: string): Promise<string> {
    let checksum = '';
    await pipeline(createReadStream(filePath), createDecryptStream(this.keys.require(), storageKey), async (source: AsyncIterable<Buffer>) => {
      checksum = await digest(source);
    });
    return checksum;
  }
}

const privateFile = (filePath: string) => createWriteStream(filePath, { flags: 'wx', mode: 0o600, flush: true });

async function digest(source: AsyncIterable<Buffer>): Promise<string> {
  const hash = createHash('sha256');
  for await (const piece of source) hash.update(piece);
  return hash.digest('hex');
}
