import type { PrismaClient } from '../../generated/prisma/client.js';

/** The two-letter country she stated in her profile, or null. Read here so the profile stays with its module (IDN-001). */
export async function statedRegion(db: Pick<PrismaClient, 'healthProfile'>, userId: string): Promise<string | null> {
  const profile = await db.healthProfile.findUnique({ where: { userId }, select: { countryCode: true } });
  const stated = profile?.countryCode?.toLowerCase();
  return stated && /^[a-z]{2}$/.test(stated) ? stated : null;
}
