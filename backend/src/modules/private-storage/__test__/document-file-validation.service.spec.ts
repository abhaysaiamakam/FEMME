
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import path from 'node:path';

import { BadRequestException } from '@nestjs/common';

import {
  DocumentFileValidationService,
} from '../document-file-validation.service.js';

import type {
  SupportedDocumentMimeType,
} from '../private-storage.types.js';

describe('DocumentFileValidationService', () => {
  let root: string;
  let previousLimit: string | undefined;

  const storage = {
    store: vi.fn(),
  };

  let service: DocumentFileValidationService;

  beforeEach(async () => {
    // These cases are about the file's type; scanning has its own tests.
    vi.stubEnv('FEMME_UPLOAD_SCANNING', 'off');
    previousLimit = process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;

    root = await mkdtemp(
      path.join(tmpdir(), 'femme-file-validation-'),
    );

    process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES = '1024';

    vi.clearAllMocks();

    storage.store.mockImplementation(
      async (
        sourcePath: string,
        mimeType: SupportedDocumentMimeType,
      ) => {
        const { stat } = await import('node:fs/promises');
        const info = await stat(sourcePath);

        return {
          storageKey: 'documents/test/test-key',
          checksum: 'a'.repeat(64),
          size: info.size,
          mimeType,
        };
      },
    );

    service = new DocumentFileValidationService(
      storage as never,
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });

    if (previousLimit === undefined) {
      delete process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;
    } else {
      process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES = previousLimit;
    }
  });

  async function createUploadedFile(
    filename: string,
    content: Buffer,
    claimedMimeType = 'application/pdf',
  ): Promise<Express.Multer.File> {
    const filePath = path.join(root, filename);
    await writeFile(filePath, content);

    return {
      fieldname: 'file',
      originalname: filename,
      encoding: '7bit',
      mimetype: claimedMimeType,
      destination: root,
      filename,
      path: filePath,
      size: content.length,
      stream: undefined,
      buffer: content,
    } as unknown as Express.Multer.File;
  }

  it.each([
    {
      name: 'PDF',
      mime: 'application/pdf' as const,
      bytes: Buffer.from('%PDF-1.7\nfixture'),
    },
    {
      name: 'JPEG',
      mime: 'image/jpeg' as const,
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    },
    {
      name: 'PNG',
      mime: 'image/png' as const,
      bytes: Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ]),
    },
    {
      name: 'WebP',
      mime: 'image/webp' as const,
      bytes: Buffer.from([
        0x52, 0x49, 0x46, 0x46,
        0x00, 0x00, 0x00, 0x00,
        0x57, 0x45, 0x42, 0x50,
      ]),
    },
  ])('accepts a $name signature', async ({ name, mime, bytes }) => {
    const file = await createUploadedFile(
      `${name.toLowerCase()}.bin`,
      bytes,
    );

    const result = await service.validateAndStore(file);

    expect(result.mimeType).toBe(mime);
    expect(result.size).toBe(bytes.length);

    expect(storage.store).toHaveBeenCalledWith(
      file.path,
      mime,
    );

    await expect(readFile(file.path)).rejects.toThrow();
  });

  it('trusts file bytes rather than the client MIME type', async () => {
    const file = await createUploadedFile(
      'image.bin',
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      'application/pdf',
    );

    const result = await service.validateAndStore(file);

    expect(result.mimeType).toBe('image/jpeg');
  });

  it('rejects an unsupported file signature', async () => {
    const file = await createUploadedFile(
      'fake.pdf',
      Buffer.from('This is not a PDF'),
    );

    await expect(
      service.validateAndStore(file),
    ).rejects.toThrow(BadRequestException);

    expect(storage.store).not.toHaveBeenCalled();
    await expect(readFile(file.path)).rejects.toThrow();
  });

  it('refuses a kind of file the caller did not allow, and stores nothing (M12.2: a photograph is only an image)', async () => {
    const pdf = await createUploadedFile('scan.pdf', Buffer.from('%PDF-1.7 synthetic\n'));

    await expect(service.validateAndStore(pdf, ['image/jpeg', 'image/png', 'image/webp'])).rejects.toThrow(BadRequestException);

    expect(storage.store).not.toHaveBeenCalled();
    await expect(readFile(pdf.path)).rejects.toThrow();

    const jpeg = await createUploadedFile('photo.bin', Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    expect((await service.validateAndStore(jpeg, ['image/jpeg'])).mimeType).toBe('image/jpeg');
  });

  it('rejects an empty upload', async () => {
    const file = await createUploadedFile(
      'empty.pdf',
      Buffer.alloc(0),
    );

    await expect(
      service.validateAndStore(file),
    ).rejects.toThrow(BadRequestException);

    expect(storage.store).not.toHaveBeenCalled();
  });

  it('rejects an upload exceeding the configured size limit', async () => {
    const file = await createUploadedFile(
      'large.pdf',
      Buffer.from('%PDF-' + 'x'.repeat(1100)),
    );

    await expect(
      service.validateAndStore(file),
    ).rejects.toThrow(BadRequestException);

    expect(storage.store).not.toHaveBeenCalled();
  });

  it('removes the staged file if storage fails', async () => {
    const file = await createUploadedFile(
      'failure.pdf',
      Buffer.from('%PDF-1.7\nfixture'),
    );

    storage.store.mockRejectedValueOnce(
      new Error('Simulated storage failure'),
    );

    await expect(
      service.validateAndStore(file),
    ).rejects.toThrow('Simulated storage failure');

    await expect(readFile(file.path)).rejects.toThrow();
  });
});
