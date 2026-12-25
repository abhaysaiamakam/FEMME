import { ConflictException, HttpStatus } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client.js';

/**
 * A document she linked as her partner's (M7.5, D4, R4) is kept and shown, and nothing in it ever enters her records.
 * Every route that would read it or take a value from it asks here. The document row is locked first, so that marking and
 * reading cannot pass each other; a caller that already holds a lock on the row says so, because taking a stronger one
 * on top of a shared lock can deadlock.
 */
export async function isPartnerDocument(tx: Prisma.TransactionClient, documentId: string, options: { alreadyLocked?: boolean } = {}): Promise<boolean> {
  if (!options.alreadyLocked) await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} FOR UPDATE`;
  return (await tx.fertilityDocument.count({ where: { documentId, aboutPartner: true } })) > 0;
}

export async function assertNotPartnerDocument(tx: Prisma.TransactionClient, documentId: string, options: { alreadyLocked?: boolean } = {}): Promise<void> {
  if (await isPartnerDocument(tx, documentId, options)) {
    throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'PARTNER_DOCUMENT', message: 'This document is marked as your partner\'s. Nothing is read from it into your records.' });
  }
}
