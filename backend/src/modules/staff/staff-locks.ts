import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Transaction-scoped advisory locks for staff administration. Role changes
 * on one staff account are serialised; anything touching the set of active
 * administrators also takes the admin-set lock (last-admin protection).
 * Order: admin set first, then staff account.
 */
export async function lockStaffAdministration(
  tx: Prisma.TransactionClient,
  staffId: string,
  touchesAdmins: boolean,
): Promise<void> {
  if (touchesAdmins) {
    await advisoryLock(tx, JSON.stringify(['femme:staff-admin-set']));
  }

  await advisoryLock(tx, JSON.stringify(['femme:staff-account', staffId]));
}

async function advisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
  await tx.$queryRaw`
    WITH lock_acquisition AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))
    )
    SELECT 1::int AS acquired FROM lock_acquisition
  `;
}
