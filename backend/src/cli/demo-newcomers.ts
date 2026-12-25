import type { PrismaService } from '../database/prisma/prisma.service.js';
import { assertDemoDatabase } from '../modules/demo/demo-mode.js';

/**
 * Accounts nobody has used yet, for trying FEMME from its first page: signed in, they still have the whole setup before them. Nothing is
 * recorded in them. An account whose setup was started is somebody's now and is left alone; the next start adds a new one in its place.
 * Their one password is public (README.md), which is no more than what anyone can do by making an account; a demonstration database only.
 */
export const NEWCOMERS = 3;
const MOST = 60;
export const newcomerEmail = (n: number) => `new${n}@example.com`;

type Call = (path: string, body: unknown) => Promise<{ ok: boolean; status: number }>;

/** Makes sure three are unused and gives their emails. */
export async function ensureNewcomers(prisma: Pick<PrismaService, 'user' | 'onboardingState'>, call: Call, password: string, databaseUrl = process.env.DATABASE_URL): Promise<string[]> {
  assertDemoDatabase(databaseUrl);
  const unused: string[] = [];
  for (let n = 1; n <= MOST && unused.length < NEWCOMERS; n += 1) {
    const email = newcomerEmail(n), user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });
    if (!user) {
      const made = await call('/auth/register', { email, password });
      if (!made.ok) throw new Error(`DEMO_STEP_FAILED: a new account answered ${made.status}`);
      await prisma.user.update({ where: { email }, data: { status: 'ACTIVE', emailVerifiedAt: new Date() } });
      unused.push(email);
      continue;
    }
    const setup = await prisma.onboardingState.findUnique({ where: { userId: user.id }, select: { status: true } });
    if (user.status === 'ACTIVE' && (!setup || setup.status === 'NOT_STARTED')) unused.push(email);
  }
  return unused;
}
