import { randomBytes } from 'node:crypto';
import { Readable, type Transform } from 'node:stream';

import { describe, expect, it } from 'vitest';

import {
  buildHeader,
  CHUNK_BYTES,
  createDecryptStream,
  createEncryptStream,
  parseHeader,
  startsAsEncryptedFile,
} from '../encryption/encrypted-file.format.js';
import { EnvironmentKeyProvider } from '../encryption/environment-key-provider.js';
import { StoredFileError } from '../encryption/stored-file.errors.js';

const TAG = 16;
const SEALED = CHUNK_BYTES + TAG;
const STORAGE_KEY = 'documents/ab/abcdef';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const provider = (keys: string, active?: string) =>
  EnvironmentKeyProvider.fromEnvironment({ FEMME_STORAGE_MASTER_KEYS: keys, FEMME_STORAGE_ACTIVE_KEY_ID: active })!;
const keys = provider(`k1:${key(1)}`);

/** Everything a stream produced before it ended or failed. */
async function drain(transform: Transform, input: Buffer, pieceSize = 64 * 1024) {
  const pieces: Buffer[] = [];
  for (let at = 0; at < input.length; at += pieceSize) pieces.push(input.subarray(at, at + pieceSize));
  const source = Readable.from(pieces, { objectMode: false });
  const output: Buffer[] = [];
  return new Promise<{ output: Buffer; error?: unknown }>((resolve) => {
    transform.on('data', (piece: Buffer) => output.push(piece));
    transform.on('end', () => resolve({ output: Buffer.concat(output) }));
    transform.on('error', (error) => resolve({ output: Buffer.concat(output), error }));
    source.pipe(transform);
  });
}

const encrypt = async (content: Buffer, storageKey = STORAGE_KEY, using = keys, pieceSize?: number) => {
  const result = await drain(await createEncryptStream(using, storageKey), content, pieceSize);
  expect(result.error).toBeUndefined();
  return result.output;
};
const decrypt = (sealed: Buffer, storageKey = STORAGE_KEY, using = keys, pieceSize?: number) =>
  drain(createDecryptStream(using, storageKey), sealed, pieceSize);

const faultOf = (result: { error?: unknown }) => (result.error instanceof StoredFileError ? result.error.fault : result.error);

/** Header, then the sealed chunks, so a test can rearrange them. */
function split(sealed: Buffer) {
  const header = sealed.subarray(0, parseHeader(sealed)!.length);
  const chunks: Buffer[] = [];
  for (let at = header.length; at < sealed.length; at += SEALED) chunks.push(sealed.subarray(at, at + SEALED));
  return { header, chunks };
}

const flip = (buffer: Buffer, at: number) => {
  const copy = Buffer.from(buffer);
  copy[at] ^= 0x01;
  return copy;
};

describe('encrypted file format: round trip', () => {
  const sizes = [0, 1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 2 * CHUNK_BYTES - 1, 2 * CHUNK_BYTES, 2 * CHUNK_BYTES + 1, 3 * CHUNK_BYTES + 5];

  it.each(sizes)('returns %i bytes exactly, with the expected number of chunks', async (size) => {
    const content = randomBytes(size);
    const sealed = await encrypt(content);
    const result = await decrypt(sealed);

    expect(result.error).toBeUndefined();
    expect(result.output.equals(content)).toBe(true);
    const chunks = Math.max(1, Math.ceil(size / CHUNK_BYTES));
    expect(sealed.length).toBe(parseHeader(sealed)!.length + size + chunks * TAG);
  });

  it.each([1, 7, 4096, CHUNK_BYTES + 3, 1 << 20])('does not depend on how the bytes arrive (pieces of %i)', async (pieceSize) => {
    const content = randomBytes(pieceSize === 1 ? 300 : 2 * CHUNK_BYTES + 100);
    const sealed = await encrypt(content, STORAGE_KEY, keys, pieceSize);
    const result = await decrypt(sealed, STORAGE_KEY, keys, pieceSize);

    expect(result.error).toBeUndefined();
    expect(result.output.equals(content)).toBe(true);
  });

  it('handles a document at the default size limit', async () => {
    const content = randomBytes(25 * 1024 * 1024);
    const result = await decrypt(await encrypt(content));

    expect(result.error).toBeUndefined();
    expect(result.output.equals(content)).toBe(true);
  });

  it('never writes the content, and never writes the same bytes twice', async () => {
    const content = Buffer.from('SYNTHETIC REPORT TSH 4.2 mIU/L\n'.repeat(5000));
    const [first, second] = [await encrypt(content), await encrypt(content)];

    expect(startsAsEncryptedFile(first)).toBe(true);
    expect(first.includes(Buffer.from('SYNTHETIC'))).toBe(false);
    expect(first.includes(Buffer.from('mIU/L'))).toBe(false);
    expect(split(first).chunks[0].equals(split(second).chunks[0])).toBe(false);
  });

  it('seals equal chunks of one file differently', async () => {
    const { chunks } = split(await encrypt(Buffer.alloc(2 * CHUNK_BYTES + 1)));
    expect(chunks[0].equals(chunks[1])).toBe(false);
  });

  it('opens a file wrapped by an older key while a newer one is active', async () => {
    const content = randomBytes(1000);
    const sealed = await encrypt(content);
    const rotated = provider(`k1:${key(1)},k2:${key(2)}`, 'k2');

    expect((await decrypt(sealed, STORAGE_KEY, rotated)).output.equals(content)).toBe(true);
    expect(parseHeader(await encrypt(content, STORAGE_KEY, rotated))!.keyId).toBe('k2');
  });

  /** Written once by version 1. A change that stops this opening would strand every stored file. */
  it('still opens a file written when the format was introduced', async () => {
    const stored = Buffer.from('46454d4d45454e4301026b31003c9da12ec25c9fbbf301a13b77f4148c8f3ecae485c2ccacad40a2962f9f43cfcb4bd1321442f6d91c5cb8eb28637c45ebef71be91aac033e122acc9cf965704bb37789938c273de0d7285570a46f9e12b93213d62f8eb7799c9484e80f86aa2a84450a1190e9d2eecd5713a4d620ec6dc6fef19', 'hex');
    const result = await decrypt(stored, 'documents/aa/golden');

    expect(result.error).toBeUndefined();
    expect(result.output.toString('utf8')).toBe('FEMME encrypted file format, version 1\n');
  });
});

describe('encrypted file format: anything altered fails', () => {
  const content = randomBytes(2 * CHUNK_BYTES + 100);

  /** The reader may have received verified chunks before the fault, and nothing else. */
  const expectRefused = async (sealed: Buffer, fault: string, verifiedChunks = 0, storageKey = STORAGE_KEY, using = keys) => {
    const result = await decrypt(sealed, storageKey, using);
    expect(faultOf(result)).toBe(fault);
    expect(result.output.equals(content.subarray(0, verifiedChunks * CHUNK_BYTES))).toBe(true);
  };

  it('refuses a flip of every single byte of a small file', async () => {
    const sealed = await encrypt(Buffer.from('short synthetic content'));
    for (let at = 0; at < sealed.length; at++) {
      const result = await decrypt(flip(sealed, at));
      expect(result.error, `byte ${at}`).toBeInstanceOf(StoredFileError);
      expect(result.output.length, `byte ${at}`).toBe(0);
    }
  });

  it('refuses a file cut short at every possible point of a small file', async () => {
    const sealed = await encrypt(Buffer.from('short synthetic content'));
    for (let length = 0; length < sealed.length; length++) {
      const result = await decrypt(sealed.subarray(0, length));
      expect(result.error, `length ${length}`).toBeInstanceOf(StoredFileError);
      expect(result.output.length, `length ${length}`).toBe(0);
    }
  });

  it('refuses a flip in the first, a middle and the last chunk, releasing only what came before', async () => {
    const sealed = await encrypt(content);
    const start = parseHeader(sealed)!.length;
    await expectRefused(flip(sealed, start + 10), 'INTEGRITY_FAILED', 0);
    await expectRefused(flip(sealed, start + SEALED + 10), 'INTEGRITY_FAILED', 1);
    await expectRefused(flip(sealed, sealed.length - 1), 'INTEGRITY_FAILED', 2);
  });

  it('refuses truncation, also exactly between chunks', async () => {
    const { header, chunks } = split(await encrypt(content));
    await expectRefused(Buffer.concat([header, chunks[0], chunks[1]]), 'INTEGRITY_FAILED', 1);
    await expectRefused(Buffer.concat([header, chunks[0]]), 'INTEGRITY_FAILED', 0);
    await expectRefused(header, 'INTEGRITY_FAILED', 0);
    await expectRefused(Buffer.concat([header, ...chunks]).subarray(0, -1), 'INTEGRITY_FAILED', 2);
  });

  it('refuses appended, repeated, dropped and reordered chunks', async () => {
    const { header, chunks } = split(await encrypt(content));
    await expectRefused(Buffer.concat([header, ...chunks, Buffer.from([0])]), 'INTEGRITY_FAILED', 2);
    await expectRefused(Buffer.concat([header, ...chunks, chunks[2]]), 'INTEGRITY_FAILED', 2);
    await expectRefused(Buffer.concat([header, chunks[0], chunks[0], chunks[1], chunks[2]]), 'INTEGRITY_FAILED', 1);
    await expectRefused(Buffer.concat([header, chunks[1], chunks[0], chunks[2]]), 'INTEGRITY_FAILED', 0);
    await expectRefused(Buffer.concat([header, chunks[0], chunks[2]]), 'INTEGRITY_FAILED', 1);
  });

  it('refuses a full last chunk presented as if more should follow', async () => {
    const exact = randomBytes(CHUNK_BYTES);
    const sealed = await encrypt(exact);
    const result = await decrypt(Buffer.concat([sealed, Buffer.alloc(TAG)]));
    expect(faultOf(result)).toBe('INTEGRITY_FAILED');
    expect(result.output.length).toBe(0);
  });

  it('refuses a chunk or a header taken from another file', async () => {
    const mine = split(await encrypt(content));
    const other = split(await encrypt(content));
    await expectRefused(Buffer.concat([mine.header, other.chunks[0], mine.chunks[1], mine.chunks[2]]), 'INTEGRITY_FAILED');
    await expectRefused(Buffer.concat([other.header, ...mine.chunks]), 'INTEGRITY_FAILED');
  });

  it('refuses a file moved to another storage key', async () => {
    const sealed = await encrypt(content);
    await expectRefused(sealed, 'KEY_UNWRAP_FAILED', 0, 'documents/ab/another');
    await expectRefused(sealed, 'KEY_UNWRAP_FAILED', 0, 'exports/abcdef.zip');
  });

  it('binds the content to the storage key too, not only the data key', async () => {
    // A provider that ignores the context stands for a header re-made for the new place.
    let held: Buffer;
    const careless = {
      activeKeyId: 'x',
      wrap: async (dataKey: Buffer) => ((held = Buffer.from(dataKey)), { keyId: 'x', wrapped: Buffer.from([1]) }),
      unwrap: async () => Buffer.from(held),
    };
    const sealed = (await drain(await createEncryptStream(careless, STORAGE_KEY), content)).output;
    const result = await drain(createDecryptStream(careless, 'documents/ab/another'), sealed);
    expect(faultOf(result)).toBe('INTEGRITY_FAILED');
    expect(result.output.length).toBe(0);
  });

  it('refuses a wrong master key under the right name, and a name it does not hold', async () => {
    const sealed = await encrypt(content);
    await expectRefused(sealed, 'KEY_UNWRAP_FAILED', 0, STORAGE_KEY, provider(`k1:${key(9)}`));
    await expectRefused(sealed, 'UNKNOWN_KEY', 0, STORAGE_KEY, provider(`k2:${key(1)}`));
  });

  it('refuses a header renamed to another key that holds the same wrapped bytes', async () => {
    const sealed = await encrypt(content);
    const parsed = parseHeader(sealed)!;
    const renamed = Buffer.concat([buildHeader({ keyId: 'k2', wrapped: parsed.wrapped }), sealed.subarray(parsed.length)]);
    await expectRefused(renamed, 'KEY_UNWRAP_FAILED', 0, STORAGE_KEY, provider(`k1:${key(1)},k2:${key(2)}`, 'k2'));
  });

  it('refuses plain files and an unknown version', async () => {
    for (const plain of [Buffer.from('%PDF-1.7 synthetic'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('PK\u0003\u0004zip')]) {
      expect(startsAsEncryptedFile(plain)).toBe(false);
      await expectRefused(plain, 'NOT_ENCRYPTED');
    }
    const sealed = await encrypt(content);
    await expectRefused(flip(sealed, 8), 'UNSUPPORTED_VERSION');
  });

  it('refuses impossible header lengths without waiting for the bytes', () => {
    const start = Buffer.concat([Buffer.from('FEMMEENC'), Buffer.from([1])]);
    expect(() => parseHeader(Buffer.concat([start, Buffer.from([0])]))).toThrow('STORED_FILE_HEADER_INVALID');
    expect(() => parseHeader(Buffer.concat([start, Buffer.from([1, 0x6b, 0xff, 0xff])]))).toThrow('STORED_FILE_HEADER_INVALID');
    expect(() => parseHeader(Buffer.concat([start, Buffer.from([1, 0x6b, 0, 0])]))).toThrow('STORED_FILE_HEADER_INVALID');
    expect(parseHeader(start)).toBeNull();
  });

  it('says nothing but a code when it fails', async () => {
    const result = await decrypt(flip(await encrypt(content), 200));
    expect((result.error as Error).message).toBe('STORED_FILE_INTEGRITY_FAILED');
  });
});
