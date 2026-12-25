import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';

import type { StorageKeyProvider, WrappedDataKey } from './storage-key-provider.js';
import { StoredFileError } from './stored-file.errors.js';

/*
 * The encrypted file format, version 1 (ADR-075).
 *
 *   header  = "FEMMEENC" | version (1 byte) | key id length (1) | key id (UTF-8)
 *             | wrapped data key length (2, big endian) | wrapped data key
 *   content = chunk*    each chunk = AES-256-GCM ciphertext | 16-byte tag
 *
 * - Every file has its own random 32-byte data key, so a chunk nonce is simply the chunk's number
 *   (11 bytes, big endian) followed by 1 for the last chunk and 0 otherwise.
 * - Every chunk holds 65536 bytes of content except the last, which holds 0 to 65536.
 * - The storage key is the additional data of every chunk, and (after the magic, version and key
 *   id) of the wrapped data key, so a file moved to another storage key does not open.
 * - Re-wrapping under a new master key replaces the header only; the content is unchanged.
 *
 * Decryption releases a chunk only after it is verified. A file cut short therefore yields its
 * verified beginning and then fails: a reader must treat the stream's error as the whole file failing.
 */

const MAGIC = Buffer.from('FEMMEENC', 'ascii');
const VERSION = 1;
export const CHUNK_BYTES = 64 * 1024;
const TAG_BYTES = 16;
const DATA_KEY_BYTES = 32;
const MAX_WRAPPED_BYTES = 1024;

export interface EncryptedFileHeader extends WrappedDataKey {
  /** Bytes the header occupies at the start of the file. */
  length: number;
}

export function startsAsEncryptedFile(beginning: Buffer): boolean {
  return beginning.length >= MAGIC.length && beginning.subarray(0, MAGIC.length).equals(MAGIC);
}

/** What the wrapped data key is bound to. Fields are length-prefixed so no two inputs read alike. */
export function wrappingContext(storageKey: string, keyId: string): Buffer {
  const id = Buffer.from(keyId, 'utf8');
  return Buffer.concat([MAGIC, Buffer.from([VERSION, id.length]), id, Buffer.from(storageKey, 'utf8')]);
}

export function buildHeader({ keyId, wrapped }: WrappedDataKey): Buffer {
  const id = Buffer.from(keyId, 'utf8');
  if (id.length < 1 || id.length > 255 || wrapped.length < 1 || wrapped.length > MAX_WRAPPED_BYTES) {
    throw new StoredFileError('HEADER_INVALID');
  }
  const wrappedLength = Buffer.alloc(2);
  wrappedLength.writeUInt16BE(wrapped.length);
  return Buffer.concat([MAGIC, Buffer.from([VERSION, id.length]), id, wrappedLength, wrapped]);
}

/** The header, or `null` while `beginning` is too short to hold it. Throws as soon as it cannot be one. */
export function parseHeader(beginning: Buffer): EncryptedFileHeader | null {
  const compared = Math.min(beginning.length, MAGIC.length);
  if (!beginning.subarray(0, compared).equals(MAGIC.subarray(0, compared))) throw new StoredFileError('NOT_ENCRYPTED');
  if (beginning.length < MAGIC.length + 2) return null;
  if (beginning[MAGIC.length] !== VERSION) throw new StoredFileError('UNSUPPORTED_VERSION');

  const idLength = beginning[MAGIC.length + 1];
  const idStart = MAGIC.length + 2;
  if (idLength === 0) throw new StoredFileError('HEADER_INVALID');
  if (beginning.length < idStart + idLength + 2) return null;

  const wrappedLength = beginning.readUInt16BE(idStart + idLength);
  const wrappedStart = idStart + idLength + 2;
  if (wrappedLength === 0 || wrappedLength > MAX_WRAPPED_BYTES) throw new StoredFileError('HEADER_INVALID');
  if (beginning.length < wrappedStart + wrappedLength) return null;

  return {
    keyId: beginning.toString('utf8', idStart, idStart + idLength),
    wrapped: Buffer.from(beginning.subarray(wrappedStart, wrappedStart + wrappedLength)),
    length: wrappedStart + wrappedLength,
  };
}

function chunkNonce(index: number, last: boolean): Buffer {
  const nonce = Buffer.alloc(12);
  nonce.writeUIntBE(index, 5, 6);
  nonce[11] = last ? 1 : 0;
  return nonce;
}

/** Collects stream pieces and hands out exact lengths without copying more than it must. */
class ByteQueue {
  private pieces: Buffer[] = [];
  length = 0;

  push(piece: Buffer): void {
    this.pieces.push(piece);
    this.length += piece.length;
  }

  peek(): Buffer {
    if (this.pieces.length !== 1) this.pieces = [Buffer.concat(this.pieces)];
    return this.pieces[0];
  }

  take(count: number): Buffer {
    const all = this.peek();
    this.pieces = [all.subarray(count)];
    this.length -= count;
    return all.subarray(0, count);
  }
}

/** A stream that encrypts one file for `storageKey`. Use it once. */
export async function createEncryptStream(keys: StorageKeyProvider, storageKey: string): Promise<Transform> {
  const dataKey = randomBytes(DATA_KEY_BYTES);
  const header = buildHeader(await keys.wrap(dataKey, (keyId) => wrappingContext(storageKey, keyId)));
  const additionalData = Buffer.from(storageKey, 'utf8');
  const pending = new ByteQueue();
  let index = 0;
  let headerSent = false;

  const sendHeader = (stream: Transform) => {
    if (!headerSent) stream.push(header);
    headerSent = true;
  };
  const sendChunk = (stream: Transform, content: Buffer, last: boolean) => {
    const cipher = createCipheriv('aes-256-gcm', dataKey, chunkNonce(index++, last), { authTagLength: TAG_BYTES });
    cipher.setAAD(additionalData);
    const sealed = Buffer.concat([cipher.update(content), cipher.final()]);
    stream.push(Buffer.concat([sealed, cipher.getAuthTag()]));
  };

  return new Transform({
    transform(piece: Buffer, _encoding, done: TransformCallback) {
      try {
        sendHeader(this);
        pending.push(piece);
        // A full chunk waits until more arrives, because only then is it known not to be the last.
        while (pending.length > CHUNK_BYTES) sendChunk(this, pending.take(CHUNK_BYTES), false);
        done();
      } catch (error) {
        done(error as Error);
      }
    },
    flush(done: TransformCallback) {
      try {
        sendHeader(this);
        sendChunk(this, pending.take(pending.length), true);
        dataKey.fill(0);
        done();
      } catch (error) {
        done(error as Error);
      }
    },
  });
}

/** A stream that verifies and decrypts one file stored under `storageKey`. Use it once. */
export function createDecryptStream(keys: StorageKeyProvider, storageKey: string): Transform {
  const additionalData = Buffer.from(storageKey, 'utf8');
  const pending = new ByteQueue();
  const sealedChunkBytes = CHUNK_BYTES + TAG_BYTES;
  let dataKey: Buffer | undefined;
  let index = 0;

  const openChunk = (stream: Transform, sealed: Buffer, last: boolean) => {
    if (sealed.length < TAG_BYTES) throw new StoredFileError('INTEGRITY_FAILED');
    const decipher = createDecipheriv('aes-256-gcm', dataKey!, chunkNonce(index++, last), { authTagLength: TAG_BYTES });
    decipher.setAAD(additionalData);
    decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
    let content: Buffer;
    try {
      content = Buffer.concat([decipher.update(sealed.subarray(0, -TAG_BYTES)), decipher.final()]);
    } catch {
      throw new StoredFileError('INTEGRITY_FAILED');
    }
    if (content.length) stream.push(content);
  };

  const consume = async (stream: Transform, piece: Buffer) => {
    pending.push(piece);
    if (!dataKey) {
      const header = parseHeader(pending.peek());
      if (!header) return;
      dataKey = await keys.unwrap(header, wrappingContext(storageKey, header.keyId));
      pending.take(header.length);
    }
    while (pending.length > sealedChunkBytes) openChunk(stream, pending.take(sealedChunkBytes), false);
  };

  return new Transform({
    transform(piece: Buffer, _encoding, done: TransformCallback) {
      consume(this, piece).then(() => done(), (error: Error) => done(error));
    },
    flush(done: TransformCallback) {
      try {
        // No header by the end: an empty or cut-off file.
        if (!dataKey) throw new StoredFileError(pending.length ? 'HEADER_INVALID' : 'NOT_ENCRYPTED');
        openChunk(this, pending.take(pending.length), true);
        dataKey.fill(0);
        done();
      } catch (error) {
        done(error as Error);
      }
    },
  });
}
