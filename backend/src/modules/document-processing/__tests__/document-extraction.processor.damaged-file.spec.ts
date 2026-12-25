import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';

import { UnrecoverableError } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { StoredFileError, type StoredFileFault } from '../../private-storage/encryption/stored-file.errors.js';
import { DocumentExtractionProcessor } from '../document-extraction.processor.js';

/** M5.1: a stored file that fails to decrypt is a document that differs from its upload, wherever the damage is. */
describe('DocumentExtractionProcessor with a damaged stored file', () => {
  let server: Server;
  /** What reached the intelligence service as a finished request. */
  let completed = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      request.on('data', () => undefined);
      request.on('end', () => {
        completed += 1;
        response.writeHead(503).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    process.env.FEMME_INTELLIGENCE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.FEMME_INTELLIGENCE_TOKEN = 'synthetic-service-token';
  });
  afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

  const call = (openReadStream: () => Promise<Readable>) => {
    const processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, { openReadStream } as never);
    return (processor as unknown as { callIntelligenceService: (context: unknown) => Promise<unknown> }).callIntelligenceService({
      extractionId: 'extraction-1',
      documentId: 'document-1',
      storageKey: 'documents/synthetic',
      mimeType: 'application/pdf',
      checksum: 'a'.repeat(64),
    });
  };
  const partWay = (fault: StoredFileFault) => async () =>
    Readable.from(
      (async function* () {
        yield Buffer.alloc(200_000, 1);
        await new Promise((resolve) => setTimeout(resolve, 50));
        throw new StoredFileError(fault);
      })(),
      { objectMode: false },
    );

  it('does not retry a file that cannot be opened', async () => {
    const result = call(async () => {
      throw new StoredFileError('INTEGRITY_FAILED');
    });
    await expect(result).rejects.toThrow(UnrecoverableError);
    await expect(result).rejects.toThrow('PRIVATE_DOCUMENT_CHECKSUM_MISMATCH');
  });

  it('never completes the request for a file that fails part way, and does not retry it', async () => {
    const result = call(partWay('INTEGRITY_FAILED'));
    await expect(result).rejects.toThrow(UnrecoverableError);
    await expect(result).rejects.toThrow('PRIVATE_DOCUMENT_CHECKSUM_MISMATCH');
    expect(completed).toBe(0);
  });

  it('retries when the key is not there, which configuration can mend', async () => {
    const result = call(async () => {
      throw new StoredFileError('UNKNOWN_KEY');
    });
    await expect(result).rejects.toThrow('STORED_FILE_UNKNOWN_KEY');
    await expect(result).rejects.not.toThrow(UnrecoverableError);
  });
});
