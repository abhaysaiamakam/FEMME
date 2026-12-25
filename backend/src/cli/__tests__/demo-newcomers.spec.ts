import { describe, expect, it, vi } from 'vitest';

import { ensureNewcomers } from '../demo-newcomers.js';

const DB = 'postgresql://u:p@localhost:5432/femme_demo';
function setup(existing: Record<string, string | null>) {
  const users = new Map(Object.entries(existing).map(([email, onboarding]) => [email, { id: email, status: 'ACTIVE', onboarding }]));
  const prisma = {
    user: { findUnique: async ({ where }: any) => users.get(where.email) ?? null, update: vi.fn(async () => ({})) },
  };
  const setupOf = async (id: string) => ({ status: users.get(id)?.onboarding ?? 'NOT_STARTED' });
  const call = vi.fn(async (_path: string, body: any) => { users.set(body.email, { id: body.email, status: 'ACTIVE', onboarding: null }); return { ok: true, status: 201 }; });
  return { prisma: prisma as any, setupOf, call };
}

describe('accounts nobody has used yet', () => {
  it('makes three, and nothing more the next time', async () => {
    const { prisma, setupOf, call } = setup({});
    expect(await ensureNewcomers(prisma, setupOf, call, 'a-long-password', DB)).toEqual(['new1@example.com', 'new2@example.com', 'new3@example.com']);
    await ensureNewcomers(prisma, setupOf, call, 'a-long-password', DB);
    expect(call).toHaveBeenCalledTimes(3);
  });
  it('leaves one that was used alone and adds another', async () => {
    const { prisma, setupOf, call } = setup({ 'new1@example.com': 'COMPLETED', 'new2@example.com': 'NOT_STARTED', 'new3@example.com': 'IN_PROGRESS' });
    expect(await ensureNewcomers(prisma, setupOf, call, 'a-long-password', DB)).toEqual(['new2@example.com', 'new4@example.com', 'new5@example.com']);
    expect(prisma.user.update).toHaveBeenCalledTimes(2);
  });
  it('refuses a database that is not a demonstration one', async () => {
    const { prisma, setupOf, call } = setup({});
    await expect(ensureNewcomers(prisma, setupOf, call, 'a-long-password', 'postgresql://u:p@localhost:5432/femme')).rejects.toThrow();
    expect(call).not.toHaveBeenCalled();
  });
});
