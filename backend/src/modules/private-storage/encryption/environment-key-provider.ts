import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

import type { StorageKeyProvider, WrappedDataKey } from './storage-key-provider.js';
import { StoredFileError } from './stored-file.errors.js';

const KEY_ID = /^[A-Za-z0-9._-]{1,32}$/;
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{43}=$/;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const DATA_KEY_BYTES = 32;

export interface StorageKeyEnvironment {
  /** `id:base64[,id:base64…]`, each key 32 random bytes (`openssl rand -base64 32`). */
  FEMME_STORAGE_MASTER_KEYS?: string;
  /** Which of them wraps new files. Needed only when there is more than one. */
  FEMME_STORAGE_ACTIVE_KEY_ID?: string;
  MFA_ENCRYPTION_KEY?: string;
}

/** Master keys from the environment (M5.1 D4). Errors name the variable and never a value. */
export class EnvironmentKeyProvider implements StorageKeyProvider {
  private constructor(
    private readonly keys: ReadonlyMap<string, Buffer>,
    readonly activeKeyId: string,
  ) {}

  /** `null` when no key is configured; throws when something is configured and wrong. */
  static fromEnvironment(env: StorageKeyEnvironment): EnvironmentKeyProvider | null {
    const configured = env.FEMME_STORAGE_MASTER_KEYS?.trim();
    const active = env.FEMME_STORAGE_ACTIVE_KEY_ID?.trim();

    if (!configured) {
      if (active) throw new Error('FEMME_STORAGE_ACTIVE_KEY_ID is set but FEMME_STORAGE_MASTER_KEYS is not.');
      return null;
    }

    const keys = new Map<string, Buffer>();
    const mfaKey = env.MFA_ENCRYPTION_KEY?.trim() ? Buffer.from(env.MFA_ENCRYPTION_KEY.trim(), 'base64') : null;

    for (const entry of configured.split(',')) {
      const separator = entry.indexOf(':');
      const id = entry.slice(0, Math.max(separator, 0)).trim();
      const value = entry.slice(separator + 1).trim();

      if (separator < 0 || !KEY_ID.test(id) || !BASE64_32_BYTES.test(value)) {
        throw new Error('FEMME_STORAGE_MASTER_KEYS must be id:key entries, each key 32 base64-encoded bytes.');
      }

      const key = Buffer.from(value, 'base64');

      if (keys.has(id) || [...keys.values()].some((other) => timingSafeEqual(other, key))) {
        throw new Error('FEMME_STORAGE_MASTER_KEYS must not repeat an id or a key.');
      }
      if (mfaKey?.length === key.length && timingSafeEqual(mfaKey, key)) {
        throw new Error('FEMME_STORAGE_MASTER_KEYS must not reuse MFA_ENCRYPTION_KEY.');
      }

      keys.set(id, key);
    }

    const activeKeyId = active || (keys.size === 1 ? [...keys.keys()][0] : '');

    if (!keys.has(activeKeyId)) {
      throw new Error('FEMME_STORAGE_ACTIVE_KEY_ID must name one of the keys in FEMME_STORAGE_MASTER_KEYS.');
    }

    return new EnvironmentKeyProvider(keys, activeKeyId);
  }

  async wrap(dataKey: Buffer, context: (keyId: string) => Buffer): Promise<WrappedDataKey> {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.keys.get(this.activeKeyId)!, nonce);
    cipher.setAAD(context(this.activeKeyId));
    const sealed = Buffer.concat([cipher.update(dataKey), cipher.final()]);

    return { keyId: this.activeKeyId, wrapped: Buffer.concat([nonce, sealed, cipher.getAuthTag()]) };
  }

  async unwrap({ keyId, wrapped }: WrappedDataKey, context: Buffer): Promise<Buffer> {
    const master = this.keys.get(keyId);
    if (!master) throw new StoredFileError('UNKNOWN_KEY');
    if (wrapped.length !== NONCE_BYTES + DATA_KEY_BYTES + TAG_BYTES) throw new StoredFileError('KEY_UNWRAP_FAILED');

    const decipher = createDecipheriv('aes-256-gcm', master, wrapped.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAAD(context);
    decipher.setAuthTag(wrapped.subarray(-TAG_BYTES));

    try {
      return Buffer.concat([decipher.update(wrapped.subarray(NONCE_BYTES, -TAG_BYTES)), decipher.final()]);
    } catch {
      throw new StoredFileError('KEY_UNWRAP_FAILED');
    }
  }
}
