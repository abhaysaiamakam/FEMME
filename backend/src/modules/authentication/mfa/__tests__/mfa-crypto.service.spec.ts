import { ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { MfaCryptoService } from '../mfa-crypto.service.js';

function serviceWith(env: Record<string, string | undefined>) {
  const config = { get: (key: string) => env[key] };
  return new MfaCryptoService(config as never);
}

const KEY = randomBytes(32).toString('base64');

describe('MfaCryptoService', () => {
  it('round-trips a TOTP secret and never stores it in clear', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const secret = randomBytes(20);

    const payload = service.encryptSecret(secret, 'user-1');

    expect(payload).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(payload).not.toContain(secret.toString('base64url'));
    expect(service.decryptSecret(payload, 'user-1').equals(secret)).toBe(true);
  });

  it('uses a fresh IV for every encryption', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const secret = randomBytes(20);

    expect(service.encryptSecret(secret, 'user-1')).not.toBe(service.encryptSecret(secret, 'user-1'));
  });

  it('binds the ciphertext to its user (moving it to another account fails)', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const payload = service.encryptSecret(randomBytes(20), 'user-1');

    expect(() => service.decryptSecret(payload, 'user-2')).toThrow();
  });

  it('detects tampering', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const [version, iv, tag, ciphertext] = service.encryptSecret(randomBytes(20), 'user-1').split('.');
    const flipped = Buffer.from(ciphertext, 'base64url');
    flipped[0] ^= 0xff;

    expect(() =>
      service.decryptSecret([version, iv, tag, flipped.toString('base64url')].join('.'), 'user-1'),
    ).toThrow();
  });

  it('refuses a truncated integrity tag, and stores the full 16 bytes (M6.1 F-05)', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const secret = randomBytes(20);
    const [version, iv, tag, ciphertext] = service.encryptSecret(secret, 'user-1').split('.');

    expect(Buffer.from(tag, 'base64url')).toHaveLength(16);
    for (const length of [0, 4, 8, 12, 15]) {
      const shortened = Buffer.from(tag, 'base64url').subarray(0, length).toString('base64url');
      expect(() => service.decryptSecret([version, iv, shortened, ciphertext].join('.'), 'user-1'), `${length} bytes`).toThrow();
    }
    expect(service.decryptSecret([version, iv, tag, ciphertext].join('.'), 'user-1').equals(secret)).toBe(true);
  });

  it('cannot decrypt with a different key', () => {
    const payload = serviceWith({ MFA_ENCRYPTION_KEY: KEY }).encryptSecret(randomBytes(20), 'user-1');
    const other = serviceWith({ MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64') });

    expect(() => other.decryptSecret(payload, 'user-1')).toThrow();
  });

  it('hashes recovery codes with a key, per user', () => {
    const service = serviceWith({ MFA_ENCRYPTION_KEY: KEY });
    const other = serviceWith({ MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64') });

    const hash = service.hashRecoveryCode('user-1', 'abcdefghjk');

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(service.hashRecoveryCode('user-1', 'abcdefghjk')).toBe(hash);
    expect(service.hashRecoveryCode('user-2', 'abcdefghjk')).not.toBe(hash);
    expect(other.hashRecoveryCode('user-1', 'abcdefghjk')).not.toBe(hash);
  });

  it('answers 503 for MFA operations when no key is configured (non-production)', () => {
    const service = serviceWith({ NODE_ENV: 'development' });

    expect(() => service.onModuleInit()).not.toThrow();
    expect(() => service.encryptSecret(randomBytes(20), 'user-1')).toThrow(ServiceUnavailableException);
  });

  it('refuses to start in production without a key', () => {
    expect(() => serviceWith({ NODE_ENV: 'production' }).onModuleInit()).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it('rejects keys that are not exactly 32 bytes', () => {
    expect(() =>
      serviceWith({ MFA_ENCRYPTION_KEY: randomBytes(16).toString('base64') }).onModuleInit(),
    ).toThrow(/32 bytes/);
  });
});
