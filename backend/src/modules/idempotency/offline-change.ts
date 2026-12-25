import { AsyncLocalStorage } from 'node:async_hooks';

import { ConflictException, HttpStatus } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client.js';
import type { IdempotencyClaim } from './idempotency.service.js';
import { recordIdempotency } from './idempotency.service.js';

/**
 * An offline update or delete being carried out (M2.9 stage B; PLT-017, PLT-018). The claim is written by the change's own
 * transaction, so that the change and its memory commit or fail together.
 */
export interface OfflineChange {
  claim: IdempotencyClaim & { operation: 'UPDATE' | 'DELETE' };
  /** The revision her offline copy was based on; a delete is checked against it here, an update by the revision rule. */
  baseRevision: number;
  recorded: boolean;
}

export const offlineChange = new AsyncLocalStorage<OfflineChange>();

/**
 * Called inside the change's transaction, after the record is locked and authorised. Does nothing for an ordinary request.
 */
export async function recordOfflineChange(tx: Prisma.TransactionClient, operation: 'UPDATE' | 'DELETE', existing: { id: string; revision: number }): Promise<void> {
  const change = offlineChange.getStore();
  if (!change || change.claim.operation !== operation) return;
  if (operation === 'DELETE' && existing.revision !== change.baseRevision) {
    throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'REVISION_CONFLICT', message: 'This record changed since you last loaded it. Reload and try again.' });
  }
  await recordIdempotency(tx, { ...change.claim, resultRevision: operation === 'UPDATE' ? existing.revision + 1 : null }, existing.id);
  change.recorded = true;
}
