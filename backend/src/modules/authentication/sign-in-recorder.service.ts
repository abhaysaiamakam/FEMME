import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../outbox/outbox.service.js';

/** D6: a signature not seen for this long counts as new again, and is removed by retention. */
export const KNOWN_DEVICE_MS = 90 * 24 * 60 * 60_000;
export const NEW_DEVICE_EVENT = 'notification.new-device';

/** A hash of her id with the browser or app signature, so that the same signature cannot be linked across accounts. */
const signature = (userId: string, userAgent: string | undefined) => createHash('sha256').update(`${userId}\n${userAgent ?? ''}`).digest('hex');

/**
 * What happens, inside the sign-in's own transaction, when a session is issued (M8.1 stage C; IDN-041): the sign-in is
 * written to the audit log, and a sign-in from a signature not seen lately asks for a notice. The first sign-in an account
 * ever makes is not "new". The signature is a heuristic: a browser update can look like another device.
 */
@Injectable()
export class SignInRecorderService {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async record(
    tx: Prisma.TransactionClient,
    input: { userId: string; sessionFamilyId: string; userAgent?: string; ipAddress?: string },
    now = new Date(),
  ): Promise<void> {
    const { userId } = input;
    await this.audit.record(
      { subjectId: userId, actorId: userId, action: AuditAction.LOGIN, resourceType: 'AUTH_SESSION', resourceId: input.sessionFamilyId, ipAddress: input.ipAddress, userAgent: input.userAgent, metadata: { operation: 'signed_in' } },
      tx,
    );

    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { lastLoginAt: true } });
    const signatureHash = signature(userId, input.userAgent);
    // an insert that does nothing on conflict: two sign-ins at once must never fail each other
    const added = await tx.knownDevice.createMany({ data: [{ userId, signatureHash, firstSeenAt: now, lastSeenAt: now }], skipDuplicates: true });
    const device = await tx.knownDevice.findUniqueOrThrow({ where: { userId_signatureHash: { userId, signatureHash } } });
    const unseen = added.count === 1 || device.lastSeenAt.getTime() < now.getTime() - KNOWN_DEVICE_MS;
    await tx.knownDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } });

    if (unseen && user.lastLoginAt) {
      await this.outbox.enqueue(tx, {
        type: NEW_DEVICE_EVENT,
        dedupeKey: `${device.id}:${now.toISOString().slice(0, 10)}`,
        payload: { userId, subjectRef: device.id, occurredAt: now.toISOString() },
      });
    }
  }
}
