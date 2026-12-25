import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { createEncryptStream } from '../../src/modules/private-storage/encryption/encrypted-file.format.js';
import { StorageKeys } from '../../src/modules/private-storage/storage-keys.service.js';

/** Puts a file into a storage root the way private storage keeps it, under a key of the test's choosing. */
export async function writeStoredDocument(root: string, storageKey: string, content: Buffer): Promise<void> {
  const encrypt = await createEncryptStream(new StorageKeys().require(), storageKey);
  await pipeline(Readable.from([content]), encrypt, createWriteStream(path.join(root, storageKey), { mode: 0o600 }));
}
