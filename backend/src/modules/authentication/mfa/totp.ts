import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * TOTP (RFC 6238) on HOTP (RFC 4226) with HMAC-SHA-1, 6 digits and a 30 s
 * step: the parameters every mainstream authenticator app supports.
 * Implemented on node:crypto to avoid a dependency (ADR-028).
 */
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous and next step to tolerate clock skew (±30 s). */
export const TOTP_WINDOW = 1;
/** 160-bit secrets, as recommended by RFC 4226 §4. */
export const TOTP_SECRET_BYTES = 20;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);

    if (index === -1) {
      throw new Error('Invalid base32 input');
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpSecret(): Buffer {
  return randomBytes(TOTP_SECRET_BYTES);
}

/** HOTP value for one counter (RFC 4226 §5.3 dynamic truncation). */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));

  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];

  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

/**
 * Returns the time step a code matches, or null. Steps at or below
 * `lastUsedStep` are rejected so a code (or an older one) cannot be replayed.
 * Every candidate is compared in constant time.
 */
export function matchTotp(
  secret: Buffer,
  code: string,
  nowMs: number,
  lastUsedStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code)) {
    return null;
  }

  const current = totpStep(nowMs);
  const submitted = Buffer.from(code);
  let matched: number | null = null;

  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step += 1) {
    const expected = Buffer.from(hotp(secret, step));

    if (timingSafeEqual(expected, submitted) && matched === null) {
      matched = step;
    }
  }

  if (matched === null || (lastUsedStep !== null && matched <= lastUsedStep)) {
    return null;
  }

  return matched;
}

export function otpauthUri(secret: Buffer, accountName: string, issuer = 'FEMME'): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams({
    secret: base32Encode(secret),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });

  return `otpauth://totp/${label}?${params.toString()}`;
}

// ------------------------------------------------------------------
// Recovery codes
// ------------------------------------------------------------------

export const RECOVERY_CODE_COUNT = 10;
/** No 0/o, 1/l/i: 31 symbols x 10 characters = ~49.5 bits per code. */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const RECOVERY_CODE_LENGTH = 10;

/** Codes are shown as `xxxxx-xxxxx`; generation uses unbiased randomInt. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    let code = '';

    for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1) {
      code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    }

    return `${code.slice(0, 5)}-${code.slice(5)}`;
  });
}

/** Lower-cases and strips separators; returns null for anything malformed. */
export function normaliseRecoveryCode(input: string): string | null {
  const clean = input.toLowerCase().replace(/[\s-]/g, '');

  if (clean.length !== RECOVERY_CODE_LENGTH) {
    return null;
  }

  for (const char of clean) {
    if (!RECOVERY_ALPHABET.includes(char)) {
      return null;
    }
  }

  return clean;
}
