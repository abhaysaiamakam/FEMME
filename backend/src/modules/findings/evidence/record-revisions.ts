import type { Prisma } from '../../../generated/prisma/client.js';
import { REVISIONED_INPUT_TABLES, UNREVISIONED_INPUT_TABLES } from '../findings.constants.js';

const KNOWN: ReadonlySet<string> = new Set([...REVISIONED_INPUT_TABLES, ...UNREVISIONED_INPUT_TABLES]);
const REVISIONED: ReadonlySet<string> = new Set(REVISIONED_INPUT_TABLES);

/**
 * The revision each of her records has now, by `table:id`; a table that keeps no revisions gives 0 for a record that
 * exists. A record that is not there is absent. Table names come only from the fixed input lists.
 */
export async function recordRevisions(tx: Prisma.TransactionClient, userId: string, records: ReadonlyArray<{ table?: string; recordTable?: string; recordId: string }>): Promise<Map<string, number>> {
  const byTable = new Map<string, Set<string>>();
  for (const record of records) {
    const table = (record.table ?? record.recordTable)!;
    if (KNOWN.has(table)) byTable.set(table, (byTable.get(table) ?? new Set()).add(record.recordId));
  }
  const found = new Map<string, number>();
  for (const [table, ids] of byTable) {
    const column = REVISIONED.has(table) ? '"revision"' : '0';
    const rows = await tx.$queryRawUnsafe<Array<{ id: string; revision: number }>>(`SELECT "id", ${column} AS "revision" FROM "${table}" WHERE "userId" = $1 AND "id" = ANY($2::text[])`, userId, [...ids]);
    for (const row of rows) found.set(`${table}:${row.id}`, Number(row.revision));
  }
  return found;
}
