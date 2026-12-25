
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Coordinates policy activation, retirement, grants and checks
 * for a particular consent type and purpose.
 *
 * Every policy lifecycle operation and consent authorization
 * operation must use this exact lock key.
 */
export async function lockConsentPolicyKey(
  tx: Prisma.TransactionClient,
  type: string,
  purposeKey: string,
): Promise<void> {
  const lockKey = JSON.stringify([
    'femme:consent-policy',
    type,
    purposeKey,
  ]);

  await tx.$queryRaw<{ acquired: number }[]>`
    WITH lock_acquisition AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(
        hashtextextended(${lockKey}, 0)
      )
    )
    SELECT 1::int AS acquired
    FROM lock_acquisition
  `;
}
