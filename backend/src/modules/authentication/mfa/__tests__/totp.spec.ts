import { describe, expect, it } from 'vitest';

import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hotp,
  matchTotp,
  normaliseRecoveryCode,
  otpauthUri,
  totpStep,
} from '../totp.js';

const RFC_SECRET = Buffer.from('12345678901234567890');

describe('HOTP / TOTP (RFC 4226, RFC 6238)', () => {
  it('matches the RFC 4226 Appendix D HOTP vectors', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];

    expected.forEach((code, counter) => expect(hotp(RFC_SECRET, counter)).toBe(code));
  });

  it('matches the RFC 6238 Appendix B SHA-1 TOTP vectors (8 digits)', () => {
    const vectors: Array<[number, string]> = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
      [20000000000, '65353130'],
    ];

    for (const [seconds, code] of vectors) {
      expect(hotp(RFC_SECRET, totpStep(seconds * 1000), 8)).toBe(code);
    }
  });

  it('accepts the current, previous and next step only', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);

    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step), now, null)).toBe(step);
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step - 1), now, null)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step + 1), now, null)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step - 2), now, null)).toBeNull();
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step + 2), now, null)).toBeNull();
  });

  it('rejects replays: a step at or below the last accepted one', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    const code = hotp(RFC_SECRET, step);

    expect(matchTotp(RFC_SECRET, code, now, step)).toBeNull();
    expect(matchTotp(RFC_SECRET, code, now, step + 1)).toBeNull();
    expect(matchTotp(RFC_SECRET, code, now, step - 1)).toBe(step);
  });

  it('rejects malformed codes without evaluating them', () => {
    const now = Date.now();

    for (const code of ['', '12345', '1234567', '12a456', ' 123456', '١٢٣٤٥٦']) {
      expect(matchTotp(RFC_SECRET, code, now, null)).toBeNull();
    }
  });

  it('generates 160-bit secrets', () => {
    expect(generateTotpSecret()).toHaveLength(20);
    expect(generateTotpSecret().equals(generateTotpSecret())).toBe(false);
  });
});

describe('base32 (RFC 4648)', () => {
  it('encodes the RFC 4648 test vectors (unpadded)', () => {
    const vectors: Array<[string, string]> = [
      ['', ''],
      ['f', 'MY'],
      ['fo', 'MZXQ'],
      ['foo', 'MZXW6'],
      ['foob', 'MZXW6YQ'],
      ['fooba', 'MZXW6YTB'],
      ['foobar', 'MZXW6YTBOI'],
    ];

    for (const [plain, encoded] of vectors) {
      expect(base32Encode(Buffer.from(plain))).toBe(encoded);
      expect(base32Decode(encoded).toString()).toBe(plain);
    }
  });

  it('round-trips secrets and tolerates padding, spaces and lower case', () => {
    const secret = generateTotpSecret();
    const encoded = base32Encode(secret);

    expect(base32Decode(encoded).equals(secret)).toBe(true);
    expect(base32Decode(`${encoded.toLowerCase().replace(/(.{4})/g, '$1 ')}====`).equals(secret)).toBe(true);
    expect(() => base32Decode('MZXW1')).toThrow();
  });

  it('builds an otpauth URI authenticator apps understand', () => {
    const uri = new URL(otpauthUri(RFC_SECRET, 'her@femme.test'));

    expect(uri.protocol).toBe('otpauth:');
    expect(uri.host).toBe('totp');
    expect(decodeURIComponent(uri.pathname)).toBe('/FEMME:her@femme.test');
    expect(Object.fromEntries(uri.searchParams)).toEqual({
      secret: base32Encode(RFC_SECRET),
      issuer: 'FEMME',
      algorithm: 'SHA1',
      digits: '6',
      period: '30',
    });
  });
});

describe('recovery codes', () => {
  it('generates 10 distinct xxxxx-xxxxx codes from the unambiguous alphabet', () => {
    const codes = generateRecoveryCodes();

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);

    for (const code of codes) {
      expect(code).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
    }
  });

  it('normalises case and separators and rejects anything else', () => {
    expect(normaliseRecoveryCode('ABCDE-FGHJK')).toBe('abcdefghjk');
    expect(normaliseRecoveryCode(' abcde fghjk ')).toBe('abcdefghjk');
    expect(normaliseRecoveryCode('abcde-fghj')).toBeNull();
    expect(normaliseRecoveryCode('abcde-fghj0')).toBeNull();
    expect(normaliseRecoveryCode('abcde-fghjl')).toBeNull();
    expect(normaliseRecoveryCode("abcde'fghjk")).toBeNull();
  });
});
