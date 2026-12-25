import { describe, expect, it, vi } from 'vitest';

import { IdempotencyService } from '../idempotency.service.js';

/** M2.9: a change that goes through without writing its memory must never be reported as protected. */
describe('offline change without a record', () => {
  const request = {
    method: 'PATCH',
    baseUrl: '',
    route: { path: '/health/symptoms/:id' },
    params: { id: 'synthetic' },
    body: { expectedRevision: 1 },
    headers: {},
    user: { userId: 'synthetic-user' },
    offlineOperation: 'synthetic-operation-id',
    offlineBaseRevision: 1,
  } as never;
  const prisma = { idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null) } };

  it('fails instead of answering as if it were protected', async () => {
    const service = new IdempotencyService(prisma as never);
    await expect(service.change(request, 'SymptomEntry', 'synthetic', async () => ({ ok: true }), () => ({ ok: true }))).rejects.toThrow(/was not recorded/);
  });
});
