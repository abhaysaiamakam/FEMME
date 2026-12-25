import type { Prisma } from '../../generated/prisma/client.js';

/**
 * How many times she has deleted findings of one analysis (M11.4 Amendment 2, B3). Whatever starts a calculation reads it
 * first; the writer reads it again under the slot lock and writes nothing when it has moved.
 */
export async function deletionGeneration(db: Pick<Prisma.TransactionClient, 'findingDeletionGeneration'>, userId: string, analysisKey: string): Promise<number> {
  const row = await db.findingDeletionGeneration.findUnique({ where: { userId_analysisKey: { userId, analysisKey } }, select: { generation: true } });
  return row?.generation ?? 0;
}

/** Thrown inside the write transaction, so that nothing of the calculation is kept. */
export class DeletedSinceStarted extends Error {
  constructor() {
    super('findings of this analysis were deleted after this calculation started');
    this.name = 'DeletedSinceStarted';
  }
}

/** The same lock for writing a finding of a slot and for deleting the slot. */
export const findingSlotLock = (userId: string, analysisKey: string, findingType: string, subjectKey: string) => `finding-slot:${userId}:${analysisKey}:${findingType}:${subjectKey}`;
