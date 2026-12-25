import type { Prisma } from '../../generated/prisma/client.js';
import type { OutboxService } from '../outbox/outbox.service.js';

export const AI_VENDOR_DELETE_EVENT = 'ai.vendor-delete';

/** Notes that a request went to a provider which keeps what it receives. Written before the call, so the pointer exists even if the call fails. */
export async function noteVendorRequest(tx: Pick<Prisma.TransactionClient, 'aiVendorRequest'>, entry: { userId: string; conversationId: string | null; requestId: string; provider: string }): Promise<void> {
  await tx.aiVendorRequest.create({ data: entry });
}

/**
 * Hands the deletion of what a provider kept to the outbox, and drops the pointers, in the same transaction as the removal that
 * causes it (M13.1 D9, DAT-026). The event holds the request id and nothing else, and is delivered at least once and retried until the
 * provider confirms. Call it before deleting a conversation or an account.
 */
export async function releaseVendorRequests(tx: Prisma.TransactionClient, outbox: OutboxService, where: { userId?: string; conversationId?: string }): Promise<number> {
  const rows = await tx.aiVendorRequest.findMany({ where, select: { id: true, requestId: true } });
  for (const row of rows) await outbox.enqueue(tx, { type: AI_VENDOR_DELETE_EVENT, dedupeKey: row.requestId, payload: { requestId: row.requestId } });
  if (rows.length > 0) await tx.aiVendorRequest.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  return rows.length;
}
