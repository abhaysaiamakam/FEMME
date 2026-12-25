import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PregnancyPhotosController } from '../pregnancy-photos.controller.js';
import { PregnancyPhotosService } from '../pregnancy-photos.service.js';

/** The checks that sit one behind another in the photograph route, each shown on its own (M12.2 stage D). */
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
const stored = { storageKey: 'documents/ab/obj1', mimeType: 'image/jpeg', size: 10, checksum: 'a'.repeat(64) };

describe('PregnancyPhotosService, one check at a time', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'femme-photo-unit-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const staged = async (bytes: Buffer) => {
    const file = path.join(dir, 'upload.bin');
    await writeFile(file, bytes);
    return { path: file } as Express.Multer.File;
  };
  const build = (over: { pregnancy?: unknown; transaction?: () => Promise<unknown> } = {}) => {
    const prisma = {
      pregnancy: { findFirst: vi.fn().mockResolvedValue('pregnancy' in over ? over.pregnancy : { id: 'p1' }) },
      pregnancyPhoto: { count: vi.fn().mockResolvedValue(0) },
      $transaction: vi.fn(over.transaction ?? (async () => ({ id: 'photo' }))),
    };
    const validation = { validateAndStore: vi.fn().mockResolvedValue(stored) };
    const storage = { delete: vi.fn().mockResolvedValue(undefined) };
    const service = new PregnancyPhotosService(prisma as never, {} as never, validation as never, storage as never, {} as never);
    return { service, prisma, validation, storage };
  };
  const today = new Date().toISOString().slice(0, 10);

  it('refuses a file that is not a JPEG, PNG or WebP before anything is stored', async () => {
    const { service, validation } = build();
    await expect(service.create('u1', 'p1', { day: today }, await staged(Buffer.from('%PDF-1.7 synthetic')))).rejects.toThrow(BadRequestException);
    expect(validation.validateAndStore).not.toHaveBeenCalled();
  });

  it('stores only after asking for images alone', async () => {
    const { service, validation } = build();
    await service.create('u1', 'p1', { day: today }, await staged(jpeg));
    expect(validation.validateAndStore).toHaveBeenCalledTimes(1);
    expect(validation.validateAndStore.mock.calls[0][1]).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });

  it("refuses another woman's pregnancy before anything is stored", async () => {
    const { service, validation } = build({ pregnancy: null });
    await expect(service.create('u1', 'p1', { day: today }, await staged(jpeg))).rejects.toThrow(NotFoundException);
    expect(validation.validateAndStore).not.toHaveBeenCalled();
  });

  it('takes the stored file out again when the record cannot be saved', async () => {
    const { service, storage } = build({
      transaction: async () => {
        throw new ConflictException('This photograph is already in this pregnancy');
      },
    });
    await expect(service.create('u1', 'p1', { day: today }, await staged(jpeg))).rejects.toThrow(ConflictException);
    expect(storage.delete).toHaveBeenCalledWith(stored.storageKey);
  });
});

describe('PregnancyPhotosController file route', () => {
  it('sends the file privately: never cached, never sniffed, never run', async () => {
    const photos = { file: vi.fn().mockResolvedValue({ stream: Readable.from([jpeg]), mimeType: 'image/jpeg', fileSize: '10', filename: 'pregnancy-photo-x.jpg' }) };
    const controller = new PregnancyPhotosController(photos as never);
    const set = vi.fn();
    await controller.file({ user: { userId: 'u1' } } as never, 'p1', 'x', { set } as never);
    const headers = set.mock.calls[0][0] as Record<string, string>;
    expect(headers['Cache-Control']).toContain('no-store');
    expect(headers['Cache-Control']).toContain('private');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Type']).toBe('image/jpeg');
    expect(headers['Content-Security-Policy']).toContain("default-src 'none'");
    expect(photos.file).toHaveBeenCalledWith('u1', 'p1', 'x');
  });
});
