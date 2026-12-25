import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client.js';
import { OUTBOX_FIELD_PATTERN, OUTBOX_KEY_PATTERN, OUTBOX_TYPE_PATTERN } from './outbox.constants.js';

export interface OutboxEnqueue {
  type: string;
  /** Unique per type: enqueueing twice is a no-op (duplicate prevention). */
  dedupeKey: string;
  /** Identifiers only (ADR-023): short strings of letters, digits and `_ . : @ -`. Never health data. */
  payload: Record<string, string>;
  correlationId?: string | null;
}

/**
 * Generic transactional outbox writer (TD-22, plan D5). An event is written in the same transaction as
 * the change that causes it; the relay delivers it afterwards, at least once. The database refuses
 * payloads that are not identifiers; this check gives a clear error before the statement is sent.
 */
@Injectable()
export class OutboxService {
  async enqueue(tx: Prisma.TransactionClient, command: OutboxEnqueue): Promise<{ created: boolean }> {
    if (!OUTBOX_TYPE_PATTERN.test(command.type)) throw new TypeError('Malformed outbox event type');
    if (!OUTBOX_KEY_PATTERN.test(command.dedupeKey)) throw new TypeError('Malformed outbox dedupe key');
    const entries = Object.entries(command.payload);
    if (entries.length === 0 || entries.length > 10) throw new TypeError('An outbox payload has one to ten fields');
    for (const [field, value] of entries) {
      if (!OUTBOX_FIELD_PATTERN.test(field) || typeof value !== 'string' || !OUTBOX_KEY_PATTERN.test(value)) {
        throw new TypeError('An outbox payload carries identifiers only');
      }
    }
    const result = await tx.outboxEvent.createMany({
      data: [
        {
          type: command.type,
          dedupeKey: command.dedupeKey,
          payload: command.payload,
          correlationId: command.correlationId ?? null,
        },
      ],
      skipDuplicates: true,
    });
    return { created: result.count === 1 };
  }
}
