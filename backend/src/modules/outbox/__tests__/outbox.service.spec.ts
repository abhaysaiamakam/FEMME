import { describe, expect, it, vi } from 'vitest';

import type { Prisma } from '../../../generated/prisma/client.js';
import { OutboxPublisherRegistry } from '../outbox-publisher.registry.js';
import { OutboxService } from '../outbox.service.js';

const tx = () => {
  const createMany = vi.fn(async () => ({ count: 1 }));
  return { client: { outboxEvent: { createMany } } as unknown as Prisma.TransactionClient, createMany };
};

describe('outbox writer (TD-22)', () => {
  const service = new OutboxService();

  it('writes an identifier-only event with duplicate prevention', async () => {
    const { client, createMany } = tx();
    await expect(service.enqueue(client, { type: 'finding.stale', dedupeKey: 'f-1', payload: { findingId: 'f-1' }, correlationId: 'req-1' })).resolves.toEqual({ created: true });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ type: 'finding.stale', dedupeKey: 'f-1', payload: { findingId: 'f-1' }, correlationId: 'req-1' }],
      skipDuplicates: true,
    });
  });

  it('reports a duplicate as not created', async () => {
    const { client, createMany } = tx();
    createMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.enqueue(client, { type: 'finding.stale', dedupeKey: 'f-1', payload: { findingId: 'f-1' } })).resolves.toEqual({ created: false });
  });

  it('refuses anything that is not an identifier payload, before sending a statement', async () => {
    const { client, createMany } = tx();
    const bad = [
      { type: 'Bad Type', dedupeKey: 'k', payload: { a: 'b' } },
      { type: 'ok.type', dedupeKey: 'has space', payload: { a: 'b' } },
      { type: 'ok.type', dedupeKey: 'k', payload: {} },
      { type: 'ok.type', dedupeKey: 'k', payload: { a: 'headache since morning' } },
      { type: 'ok.type', dedupeKey: 'k', payload: { a: 'x@y.z extra' } },
      { type: 'ok.type', dedupeKey: 'k', payload: { 'bad field': 'b' } },
      { type: 'ok.type', dedupeKey: 'k', payload: { a: 1 as unknown as string } },
      { type: 'ok.type', dedupeKey: 'k', payload: { a: 'x'.repeat(201) } },
      { type: 'ok.type', dedupeKey: 'k', payload: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}`, 'v'])) },
    ];
    for (const command of bad) await expect(service.enqueue(client, command), JSON.stringify(command).slice(0, 60)).rejects.toThrow(TypeError);
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe('outbox publisher registry', () => {
  it('registers one publisher per type and lists them', () => {
    const registry = new OutboxPublisherRegistry();
    const publisher = async () => undefined;
    registry.register('a.event', publisher);
    expect(registry.get('a.event')).toBe(publisher);
    expect(registry.get('b.event')).toBeUndefined();
    expect(registry.types()).toEqual(['a.event']);
    expect(() => registry.register('a.event', publisher)).toThrow(/already has a publisher/);
  });
});
