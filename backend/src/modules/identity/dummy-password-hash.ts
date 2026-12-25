// Kept free of runtime imports so it can be used wherever argon2 is mocked.
// Created with PASSWORD_HASH_OPTIONS from ./password-hashing.ts.

/**
 * argon2id hash of a random, discarded password, created with
 * PASSWORD_HASH_OPTIONS. Verifying against it makes "unknown email" take the
 * same time as "wrong password", so login timing does not reveal whether an
 * account exists (SEC-010). It can never match a real password.
 */
export const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$/YRlFJf+wZLNzDL2go4+Dw$d7baBf5tI+yMIC3Z7N0Q2OfJPIrfWTzHAmD5pjkjXH8';
