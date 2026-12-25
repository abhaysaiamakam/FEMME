import type { Prisma } from '../../generated/prisma/client.js';
import type { UnitPreferences } from './unit-display.js';
import { NO_UNIT_PREFERENCES } from './unit-display.js';

/** Her stored unit preferences (owner-only; they are not a health record and are never shared). No row means no preference. */
export async function loadUnitPreferences(tx: Prisma.TransactionClient, userId: string): Promise<UnitPreferences> {
  const stored = await tx.userPreferences.findUnique({
    where: { userId },
    select: { weightUnit: true, heightUnit: true, temperatureUnit: true, glucoseUnit: true },
  });
  return stored ?? NO_UNIT_PREFERENCES;
}
