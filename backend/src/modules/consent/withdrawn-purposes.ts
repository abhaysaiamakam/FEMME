import type { Prisma } from '../../generated/prisma/client.js';

/**
 * The purposes whose latest decision of hers is a withdrawal (DD-055, M2.7 D20). Results already made under them stay
 * visible to her and are marked; nothing new is made (each analysis checks consent when it runs).
 */
export async function withdrawnPurposes(client: Pick<Prisma.TransactionClient, '$queryRaw'>, userId: string): Promise<Set<string>> {
  const rows = await client.$queryRaw<Array<{ purposeKey: string; status: string }>>`
    SELECT DISTINCT ON ("purposeKey") "purposeKey", "status"::text AS "status" FROM "HealthConsent"
    WHERE "userId" = ${userId} ORDER BY "purposeKey", "createdAt" DESC, "id" DESC`;
  return new Set(rows.filter((row) => row.status === 'WITHDRAWN').map((row) => row.purposeKey));
}
