import { Prisma } from '../../generated/prisma/client.js';
import { PREGNANCY_NOT_ONGOING, PREGNANCY_TYPES } from './notification-kinds.js';

type Tx = Prisma.TransactionClient;

/**
 * The creation guard (M12.1 stage C): whether an ongoing pregnancy record exists, read under a shared row lock and re-read
 * under it, so that ending the pregnancy and creating a notification cannot pass each other. The creator holding the lock
 * makes the ending wait, and the ending's later closing statement then sees what was created; the ending committed first
 * makes this read find nothing. Nothing here reads her life stage.
 */
export async function ongoingPregnancyLocked(tx: Tx, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Pregnancy" WHERE "userId" = ${userId} AND "status" = 'ONGOING' FOR SHARE`;
  return rows.length > 0;
}

/** The dispatch guard's read: no lock, because the guard runs again at every attempt and the cancellation closes what is waiting. */
export async function ongoingPregnancy(db: Pick<Tx, '$queryRaw'>, userId: string): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Pregnancy" WHERE "userId" = ${userId} AND "status" = 'ONGOING' LIMIT 1`;
  return rows.length > 0;
}

/**
 * Cancellation (M12.1 stage C): run after a pregnancy record changed or was removed, in the same transaction. When no ongoing
 * record remains, every pregnancy-tagged delivery still waiting (scheduled, queued, retrying or delayed: all SCHEDULED, whatever
 * its next attempt) is closed as suppressed, so a worker that already holds one finds it closed. Her own reminders are not
 * pregnancy-tagged and are not touched. A message already accepted by an outside provider cannot be recalled.
 */
export async function cancelPregnancyDeliveriesIfNone(tx: Tx, userId: string): Promise<number> {
  if (PREGNANCY_TYPES.size === 0) return 0;
  if ((await tx.pregnancy.count({ where: { userId, status: 'ONGOING' } })) > 0) return 0;
  return tx.$executeRaw`
    UPDATE "NotificationDelivery" SET "status" = 'SUPPRESSED', "failureCode" = ${PREGNANCY_NOT_ONGOING}, "nextAttemptAt" = NULL
    WHERE "userId" = ${userId} AND "status" = 'SCHEDULED'
      AND "notificationId" IN (SELECT "id" FROM "Notification" WHERE "userId" = ${userId} AND "type" = ANY(${[...PREGNANCY_TYPES]}::text[]))`;
}
