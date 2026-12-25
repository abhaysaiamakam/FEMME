import * as argon2 from 'argon2';

/** argon2id parameters for account passwords (OWASP minimum profile). */
export const PASSWORD_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
