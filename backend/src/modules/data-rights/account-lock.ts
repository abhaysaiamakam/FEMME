import type { Prisma } from '../../generated/prisma/client.js';

const name = (userId: string) => `account-data:${userId}`;

/**
 * One lock per account for what must not pass each other: placing a legal hold and deleting a finding take it alone;
 * an export claiming its build takes it shared, so that no build starts from before a deletion that is committing.
 */
export async function lockAccountData(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name(userId)}, 0))`;
}

export async function shareAccountData(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${name(userId)}, 0))`;
}
