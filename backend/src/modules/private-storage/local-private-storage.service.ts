import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  createReadStream,
  createWriteStream,
} from 'node:fs';

import {
  chmod,
  lstat,
  mkdir,
  rename,
  unlink,
} from 'node:fs/promises';

import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pipeline, Readable, Transform } from 'node:stream';
import { pipeline as pipelineDone } from 'node:stream/promises';

import { createDecryptStream, createEncryptStream } from './encryption/encrypted-file.format.js';
import { StorageKeys } from './storage-keys.service.js';

import {
  getPrivateStorageRoot,
  getPrivateStorageStagingDirectory,
} from './private-storage.constants.js';

import type {
  PrivateDocumentStorage,
  StoredPrivateDocument,
  SupportedDocumentMimeType,
} from './private-storage.types.js';

@Injectable()
export class LocalPrivateStorageService
  implements PrivateDocumentStorage
{
  private readonly root = getPrivateStorageRoot();

  constructor(private readonly keys: StorageKeys = new StorageKeys()) {}

  private async ensurePrivateDirectory(
    directory: string,
  ): Promise<void> {
    await mkdir(directory, {
      recursive: true,
      mode: 0o700,
    });

    // Restrict access to the application account.
    await chmod(directory, 0o700);
  }

  private resolveStoragePath(storageKey: string, prefix: 'documents/' | 'exports/' | 'reports/' = 'documents/'): string {
    if (
      !storageKey ||
      storageKey.includes('\0') ||
      storageKey.includes('\\') ||
      path.isAbsolute(storageKey) ||
      !storageKey.startsWith(prefix)
    ) {
      throw new NotFoundException('Document not found');
    }

    const resolved = path.resolve(this.root, storageKey);
    const relative = path.relative(this.root, resolved);

    if (
      !relative ||
      relative.startsWith('..') ||
      path.isAbsolute(relative)
    ) {
      throw new NotFoundException('Document not found');
    }

    return resolved;
  }

  /**
   * Writes `source` encrypted under `storageKey`. The bytes go to a temporary file first, so the
   * final place only ever holds a whole file. The checksum and size describe the original.
   */
  private async writeEncrypted(
    source: Readable,
    storageKey: string,
    prefix: 'documents/' | 'exports/' | 'reports/',
    temporaryName: string,
  ): Promise<{ checksum: string; size: number }> {
    const destination = this.resolveStoragePath(storageKey, prefix);
    const staging = getPrivateStorageStagingDirectory();
    const temporary = path.join(staging, temporaryName);
    const hash = createHash('sha256');
    let size = 0;

    try {
      const encrypt = await createEncryptStream(this.keys.require(), storageKey);
      await this.ensurePrivateDirectory(staging);
      await this.ensurePrivateDirectory(path.dirname(destination));

      const measure = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          hash.update(chunk);
          size += chunk.length;
          done(null, chunk);
        },
      });

      await pipelineDone(
        source,
        measure,
        encrypt,
        createWriteStream(temporary, { flags: 'wx', mode: 0o600, flush: true }),
      );
      if (size === 0) throw new Error('Nothing to store');
      await rename(temporary, destination);
    } catch (error) {
      source.destroy();
      await unlink(temporary).catch(() => undefined);
      throw error;
    }

    return { checksum: hash.digest('hex'), size };
  }

  /**
   * A stream of the original bytes. It resolves only once the beginning has been verified, so a file
   * that cannot be opened fails here. A fault further in makes the stream fail: whoever reads it must
   * then treat the whole file as failed.
   */
  private async readEncrypted(filePath: string, storageKey: string): Promise<Readable> {
    const decrypt = createDecryptStream(this.keys.require(), storageKey);
    pipeline(createReadStream(filePath), decrypt, () => undefined);

    const pieces: AsyncIterator<Buffer> = decrypt[Symbol.asyncIterator]();
    const first = await pieces.next();
    const stream = Readable.from(
      (async function* () {
        for (let next = first; !next.done; next = await pieces.next()) yield next.value;
      })(),
      { objectMode: false },
    );
    // Also when it is dropped before anything is read.
    stream.once('close', () => decrypt.destroy());
    return stream;
  }

  async store(
    sourcePath: string,
    mimeType: SupportedDocumentMimeType,
  ): Promise<StoredPrivateDocument> {
    const sourceInfo = await lstat(sourcePath);

    if (
      !sourceInfo.isFile() ||
      sourceInfo.isSymbolicLink() ||
      sourceInfo.size <= 0
    ) {
      throw new Error('Invalid staged document');
    }

    const storageId = randomUUID();

    const storageKey =
      `documents/${storageId.slice(0, 2)}/${storageId}`;

    const { checksum, size } = await this.writeEncrypted(
      createReadStream(sourcePath),
      storageKey,
      'documents/',
      `document-${storageId}.part`,
    );

    // The staged original is the last unencrypted copy.
    await unlink(sourcePath);

    return {
      storageKey,
      checksum,
      size,
      mimeType,
    };
  }

  /** Encrypts an export archive as it is produced: no unencrypted archive reaches the disk (M5.1). Export keys never open as documents, nor the reverse. */
  async storeExport(source: Readable): Promise<{ storageKey: string; checksum: string; size: number }> {
    const id = randomUUID();
    const storageKey = `exports/${id}.zip`;
    const { checksum, size } = await this.writeEncrypted(source, storageKey, 'exports/', `export-${id}.part`);
    return { storageKey, checksum, size };
  }

  async openExportStream(storageKey: string): Promise<Readable> {
    const filePath = this.resolveStoragePath(storageKey, 'exports/');
    const info = await lstat(filePath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) throw new NotFoundException('Export not found');
    return this.readEncrypted(filePath, storageKey);
  }

  async deleteExport(storageKey: string): Promise<void> {
    await unlink(this.resolveStoragePath(storageKey, 'exports/')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  /** A report she approved, encrypted as it is written under its own area: report keys never open as documents or exports, nor the reverse (M9.3). */
  async storeReport(source: Readable): Promise<{ storageKey: string; checksum: string; size: number }> {
    const id = randomUUID();
    const storageKey = `reports/${id}.pdf`;
    const { checksum, size } = await this.writeEncrypted(source, storageKey, 'reports/', `report-${id}.part`);
    return { storageKey, checksum, size };
  }

  async openReportStream(storageKey: string): Promise<Readable> {
    const filePath = this.resolveStoragePath(storageKey, 'reports/');
    const info = await lstat(filePath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) throw new NotFoundException('Report not found');
    return this.readEncrypted(filePath, storageKey);
  }

  async deleteReport(storageKey: string): Promise<void> {
    await unlink(this.resolveStoragePath(storageKey, 'reports/')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  async openReadStream(
    storageKey: string,
  ): Promise<Readable> {
    const filePath =
      this.resolveStoragePath(storageKey);

    let info;

    try {
      info = await lstat(filePath);
    } catch {
      throw new NotFoundException('Document not found');
    }

    if (!info.isFile() || info.isSymbolicLink()) {
      throw new NotFoundException('Document not found');
    }

    return this.readEncrypted(filePath, storageKey);
  }

  async delete(storageKey: string): Promise<void> {
    const filePath =
      this.resolveStoragePath(storageKey);

    try {
      const info = await lstat(filePath);

      if (!info.isFile() || info.isSymbolicLink()) {
        throw new NotFoundException('Document not found');
      }

      await unlink(filePath);
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return;
      }

      throw error;
    }
  }
}