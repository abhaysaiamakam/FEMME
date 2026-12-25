import { describe, expect, it, vi } from 'vitest';

import type { CxiDataset } from '../dataset.types.js';

const malformed = vi.hoisted(() => ({ value: null as unknown as CxiDataset }));
vi.mock('../alignment.js', () => ({ align: () => malformed.value }));

const { CrossConditionDataLayer } = await import('../cross-condition-data-layer.service.js');

describe('CrossConditionDataLayer.build refuses to hand on a dataset that fails the contract', () => {
  it('throws, and the message carries no record content', async () => {
    const authorize = async () => ({ authorized: true, reason: 'RESOURCE_OWNER' });
    const readTable = async (_owner: string, table: string) => ({ table, fingerprint: 'f', rows: [] });
    const layer = new CrossConditionDataLayer({ $transaction: async (work: (tx: unknown) => unknown) => work({}) } as never, { authorize } as never, { readTable } as never);
    malformed.value = {
      header: { contract: 'something-else', layerVersion: 1, window: { from: '2026-01-01', to: '2026-02-01' }, evaluationDate: '2026-03-01', versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null },
      observations: [], spans: [],
      quality: { domains: [], placement: {}, effectiveWindow: { from: '2026-01-01', to: '2026-02-01' }, duplicates: { excludedByReader: true, counted: false }, truncated: false, unusableDates: 0 },
    };
    await expect(layer.build('owner', { from: '2026-01-01', to: '2026-02-01' }, '2026-03-01')).rejects.toThrow(/failed its own checks \(1 problems/);
  });
});
