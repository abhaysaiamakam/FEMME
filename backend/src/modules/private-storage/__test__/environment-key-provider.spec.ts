import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { EnvironmentKeyProvider, type StorageKeyEnvironment } from '../encryption/environment-key-provider.js';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const load = (env: StorageKeyEnvironment) => EnvironmentKeyProvider.fromEnvironment(env);

describe('EnvironmentKeyProvider', () => {
  it('is absent when nothing is configured', () => {
    expect(load({})).toBeNull();
    expect(load({ FEMME_STORAGE_MASTER_KEYS: '   ' })).toBeNull();
  });

  it('takes the only key as active, and the named one among several', () => {
    expect(load({ FEMME_STORAGE_MASTER_KEYS: `a:${key(1)}` })!.activeKeyId).toBe('a');
    const two = ` a : ${key(1)} , b:${key(2)} `;
    expect(load({ FEMME_STORAGE_MASTER_KEYS: two, FEMME_STORAGE_ACTIVE_KEY_ID: 'b' })!.activeKeyId).toBe('b');
  });

  it.each([
    ['no name', key(1)],
    ['an empty name', `:${key(1)}`],
    ['a name with a space', `a b:${key(1)}`],
    ['a name too long', `${'a'.repeat(33)}:${key(1)}`],
    ['a key too short', `a:${Buffer.alloc(16, 1).toString('base64')}`],
    ['a key too long', `a:${Buffer.alloc(33, 1).toString('base64')}`],
    ['a key with stray characters', `a:${key(1).slice(0, 20)}!${key(1).slice(20)}`],
    ['a trailing comma', `a:${key(1)},`],
    ['a repeated name', `a:${key(1)},a:${key(2)}`],
    ['a repeated key', `a:${key(1)},b:${key(1)}`],
  ])('refuses %s', (_case, value) => {
    expect(() => load({ FEMME_STORAGE_MASTER_KEYS: value, FEMME_STORAGE_ACTIVE_KEY_ID: 'a' })).toThrow(/FEMME_STORAGE_MASTER_KEYS/);
  });

  it('refuses an unclear or unknown active key', () => {
    const two = `a:${key(1)},b:${key(2)}`;
    expect(() => load({ FEMME_STORAGE_MASTER_KEYS: two })).toThrow(/FEMME_STORAGE_ACTIVE_KEY_ID/);
    expect(() => load({ FEMME_STORAGE_MASTER_KEYS: two, FEMME_STORAGE_ACTIVE_KEY_ID: 'c' })).toThrow(/FEMME_STORAGE_ACTIVE_KEY_ID/);
    expect(() => load({ FEMME_STORAGE_ACTIVE_KEY_ID: 'a' })).toThrow(/FEMME_STORAGE_MASTER_KEYS is not/);
  });

  it('refuses the MFA key as a storage key', () => {
    expect(() => load({ FEMME_STORAGE_MASTER_KEYS: `a:${key(1)}`, MFA_ENCRYPTION_KEY: key(1) })).toThrow(/MFA_ENCRYPTION_KEY/);
    expect(load({ FEMME_STORAGE_MASTER_KEYS: `a:${key(1)}`, MFA_ENCRYPTION_KEY: key(2) })).not.toBeNull();
  });

  it('never puts a key in an error', () => {
    const secret = randomBytes(32).toString('base64');
    for (const env of [
      { FEMME_STORAGE_MASTER_KEYS: `a:${secret},a:${secret}` },
      { FEMME_STORAGE_MASTER_KEYS: `bad name:${secret}` },
      { FEMME_STORAGE_MASTER_KEYS: `a:${secret}`, MFA_ENCRYPTION_KEY: secret },
      { FEMME_STORAGE_MASTER_KEYS: `a:${secret}`, FEMME_STORAGE_ACTIVE_KEY_ID: secret },
    ]) {
      expect(() => load(env)).toThrow(expect.objectContaining({ message: expect.not.stringContaining(secret.slice(0, 12)) }));
    }
  });

  it('wraps under the active key, bound to the context, differently each time', async () => {
    const provider = load({ FEMME_STORAGE_MASTER_KEYS: `a:${key(1)}` })!;
    const dataKey = randomBytes(32);
    const context = (id: string) => Buffer.from(`here:${id}`);
    const first = await provider.wrap(dataKey, context);
    const second = await provider.wrap(dataKey, context);

    expect(first.keyId).toBe('a');
    expect(first.wrapped.equals(second.wrapped)).toBe(false);
    expect(first.wrapped.includes(dataKey)).toBe(false);
    await expect(provider.unwrap(first, context('a'))).resolves.toEqual(dataKey);
    await expect(provider.unwrap(first, Buffer.from('elsewhere'))).rejects.toThrow('STORED_FILE_KEY_UNWRAP_FAILED');
    await expect(provider.unwrap({ keyId: 'a', wrapped: first.wrapped.subarray(1) }, context('a'))).rejects.toThrow('STORED_FILE_KEY_UNWRAP_FAILED');
  });
});
