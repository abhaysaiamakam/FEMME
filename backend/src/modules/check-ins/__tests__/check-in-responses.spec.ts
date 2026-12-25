import { describe, expect, it, vi } from 'vitest';

import { CheckInResponsesService } from '../check-in-responses.service.js';

/** The answer to a wellbeing check-in makes its record in the transaction that marks it answered (M8.3 stage C). */
describe('an answer and its record stand or fall together', () => {
  it('asks the wellbeing service to make the record inside this very transaction', async () => {
    const tx = {
      $queryRaw: vi.fn(async () => []),
      checkInOccurrence: {
        findFirst: vi.fn(async () => ({ id: 'o1', scheduleId: 's1', scheduledFor: new Date(), status: 'SENT', reason: null, answeredAt: null, deferUntil: null, deferCount: 0, wellbeingCheckInId: null, schedule: { kind: 'WELLBEING', trackingKind: null } })),
        update: vi.fn(async () => ({ id: 'o1', scheduleId: 's1', scheduledFor: new Date(), status: 'ANSWERED', reason: null, answeredAt: new Date(), deferUntil: null, deferCount: 0, wellbeingCheckInId: 'w1', schedule: { kind: 'WELLBEING', trackingKind: null } })),
      },
    };
    const prisma = { $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)) };
    const create = vi.fn(async () => ({ id: 'w1' }));
    const record = vi.fn(async () => undefined);
    const service = new CheckInResponsesService(prisma as never, { record } as never, { create } as never, {} as never);

    await service.answer('u1', 'o1', { kind: 'MOOD', rating: 4 });

    expect(create).toHaveBeenCalledTimes(1);
    const [owner, , channel, claim, within] = create.mock.calls[0] as unknown as [string, unknown, string, unknown, unknown];
    expect([owner, channel, claim]).toEqual(['u1', 'QUICK_LOG', undefined]);
    expect(within).toBe(tx);
    expect(record).toHaveBeenCalledWith(expect.anything(), tx);
  });

  it('marks nothing answered when the record cannot be made', async () => {
    const tx = {
      $queryRaw: vi.fn(async () => []),
      checkInOccurrence: { findFirst: vi.fn(async () => ({ id: 'o1', status: 'SENT', deferCount: 0, schedule: { kind: 'WELLBEING', trackingKind: null } })), update: vi.fn() },
    };
    const prisma = { $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)) };
    const service = new CheckInResponsesService(prisma as never, { record: vi.fn() } as never, { create: vi.fn(async () => { throw new Error('refused'); }) } as never, {} as never);
    await expect(service.answer('u1', 'o1', { kind: 'MOOD', rating: 4 })).rejects.toThrow('refused');
    expect(tx.checkInOccurrence.update).not.toHaveBeenCalled();
  });
});
