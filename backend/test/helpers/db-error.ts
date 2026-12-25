import { expect } from 'vitest';

/**
 * The database's own error message, or null when the error did not come from
 * the database.
 *
 * Why: a Prisma error's `message` quotes the test's source line, so a regex
 * asserted on `message` (`rejects.toThrow(/x/)` on the same line) can match
 * the test's own text instead of the database error (found in the M1.5
 * review, 2026-12-05). This helper reads only the message PostgreSQL sent:
 * - Prisma (driver adapter): `meta.driverAdapterError.cause.originalMessage`;
 * - node-postgres (scratch databases): the `DatabaseError` message itself.
 */
export function databaseMessage(error: unknown): string | null {
  const meta = (error as { meta?: { driverAdapterError?: { cause?: { originalMessage?: unknown } } } })?.meta;
  const original = meta?.driverAdapterError?.cause?.originalMessage;
  if (typeof original === 'string') {
    return original;
  }

  if ((error as { constructor?: { name?: string } })?.constructor?.name === 'DatabaseError') {
    return String((error as Error).message);
  }

  return null;
}

/**
 * Asserts that `operation` is refused by the database with a message matching
 * `pattern`. Fails when it succeeds, or when it fails for a non-database
 * reason, so a test can't pass because the wrong guard (or no guard) acted.
 */
export async function expectDbError(operation: Promise<unknown>, pattern: RegExp): Promise<string> {
  let caught: unknown;
  let failed = false;

  try {
    await operation;
  } catch (error) {
    caught = error;
    failed = true;
  }

  if (!failed) {
    throw new Error(`Expected the database to refuse the operation with ${pattern}, but it succeeded`);
  }

  const message = databaseMessage(caught);

  if (message === null) {
    const summary = String((caught as Error)?.message ?? caught).replace(/\s+/g, ' ').slice(-200);
    throw new Error(`Expected a database error matching ${pattern}, got a non-database error: ${summary}`);
  }

  expect(message, 'database error message').toMatch(pattern);
  return message;
}
