import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type DeletionKind, type DeletionRequest } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { EmailService } from '../../email/email.service.js';
import { recordIdempotency, type IdempotencyClaim } from '../../idempotency/idempotency.service.js';
import { EXPORT_LIFETIME_MS } from '../export/export.constants.js';
import { IdentityConfirmationService } from '../export/identity-confirmation.service.js';
import { CONFIRMATION_PHRASE, GRACE_PERIOD_MS, OPEN_STATUSES, REMINDER_BEFORE_MS } from './deletion.constants.js';
import { ErasureService, subjectHash } from './erasure.service.js';

const response = (row: DeletionRequest) => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  effectiveAt: row.effectiveAt,
  createdAt: row.createdAt,
  cancelledAt: row.cancelledAt,
  /** She may cancel until the erasure starts. */
  cancellable: ['SCHEDULED', 'BLOCKED'].includes(row.status) || (row.status === 'FAILED' && row.userId !== null && row.erasedSubjectId === null),
});

/** What asking returns, and what a retried request returns. */
const accepted = (row: DeletionRequest) => ({ ...response(row), export: { recommended: true, route: 'POST /data-rights/exports' }, backups: 'Copies in backups are removed when the backups expire.' });

/**
 * Her request to delete or close her account (M2.7 stage D; D7, D8, DD-050, DD-057). Nothing is removed for seven days,
 * during which she can still use the account, take an export and cancel. The erasure itself is ErasureService.
 */
@Injectable()
export class DeletionService {
  private readonly logger = new Logger(DeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly identity: IdentityConfirmationService,
    private readonly email: EmailService,
    private readonly erasure: ErasureService,
  ) {}

  async request(actorId: string, subjectId: string, input: { kind: DeletionKind; confirm: string; password?: string }, claim?: IdempotencyClaim) {
    this.assertOwner(actorId, subjectId);
    if (input.confirm !== CONFIRMATION_PHRASE) throw new BadRequestException(`To confirm, send exactly: ${CONFIRMATION_PHRASE}`);
    await this.identity.confirm(actorId, input.password, 'account_deletion', 'ACCOUNT');
    const effectiveAt = new Date(Date.now() + GRACE_PERIOD_MS);

    let row: DeletionRequest;
    try {
      row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.deletionRequest.create({
          data: { userId: subjectId, requestedById: actorId, subjectHash: subjectHash(subjectId), kind: input.kind, status: 'SCHEDULED', effectiveAt },
        });
        // IDN-076: an export she takes now stays downloadable until the erasure
        await tx.exportRequest.updateMany({ where: { userId: subjectId, status: 'READY', expiresAt: { gt: new Date(), lt: effectiveAt } }, data: { expiresAt: effectiveAt } });
        await this.record(tx, actorId, subjectId, created, 'deletion_scheduled');
        await recordIdempotency(tx, claim, created.id);
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'DELETION_ALREADY_REQUESTED', message: 'A deletion is already scheduled for this account.' });
      }
      throw error;
    }
    await this.notify(subjectId, (address) => this.email.sendDeletionScheduledEmail(address, effectiveAt));
    return accepted(row);
  }

  async get(actorId: string, subjectId: string, id: string) {
    this.assertOwner(actorId, subjectId);
    const row = await this.prisma.deletionRequest.findFirst({ where: { id, userId: subjectId } });
    if (!row) throw new NotFoundException('No deletion is scheduled');
    return accepted(row);
  }

  async current(actorId: string, subjectId: string) {
    this.assertOwner(actorId, subjectId);
    const row = await this.prisma.deletionRequest.findFirst({ where: { userId: subjectId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return { data: row ? response(row) : null };
  }

  /** Cancelling needs no more than being signed in: it only keeps things. */
  async cancel(actorId: string, subjectId: string) {
    this.assertOwner(actorId, subjectId);
    return this.prisma.$transaction(async (tx) => {
      const open = await tx.deletionRequest.findFirst({ where: { userId: subjectId, status: { in: [...OPEN_STATUSES] } } });
      if (!open) throw new NotFoundException('No deletion is scheduled');
      const changed = await tx.deletionRequest.updateMany({
        where: { id: open.id, status: { in: ['SCHEDULED', 'BLOCKED', 'FAILED'] }, userId: subjectId, erasedSubjectId: null },
        data: { status: 'CANCELLED', cancelledAt: new Date(), requestedById: null },
      });
      if (changed.count !== 1) throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'DELETION_IN_PROGRESS', message: 'The deletion has started and cannot be cancelled.' });
      // exports kept alive for the deletion go back to their usual lifetime
      const usual = new Date(Date.now() + EXPORT_LIFETIME_MS);
      await tx.exportRequest.updateMany({ where: { userId: subjectId, status: 'READY', expiresAt: { gt: usual } }, data: { expiresAt: usual } });
      const row = await tx.deletionRequest.findUniqueOrThrow({ where: { id: open.id } });
      await this.record(tx, actorId, subjectId, row, 'deletion_cancelled');
      return response(row);
    });
  }

  /** The scheduled pass: the day-before notices, then every erasure that is due. Safe to run at any time. */
  async sweep(now = new Date()): Promise<{ reminded: number; outcomes: Record<string, number> }> {
    const soon = await this.prisma.deletionRequest.findMany({
      // only those not yet reminded, so that already reminded ones never fill the pass
      where: { status: 'SCHEDULED', effectiveAt: { gt: now, lte: new Date(now.getTime() + REMINDER_BEFORE_MS) }, userId: { not: null }, progress: { equals: {} } },
      take: 100,
    });
    let reminded = 0;
    for (const row of soon) {
      await this.prisma.deletionRequest.update({ where: { id: row.id }, data: { progress: { reminderSent: true } } });
      await this.notify(row.userId!, (address) => this.email.sendDeletionReminderEmail(address, row.effectiveAt));
      reminded += 1;
    }

    const due = await this.prisma.deletionRequest.findMany({
      where: { status: { in: ['SCHEDULED', 'BLOCKED', 'FAILED', 'EXECUTING'] }, effectiveAt: { lte: now } },
      // least recently attempted first: a blocked or failing request goes to the back and cannot starve the others
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
      take: 20,
    });
    const outcomes: Record<string, number> = {};
    for (const row of due) {
      const outcome = await this.erasure.execute(row.id, now);
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    }
    return { reminded, outcomes };
  }

  private assertOwner(actorId: string, subjectId: string): void {
    if (actorId !== subjectId) throw new ForbiddenException('Only she can delete her account');
  }

  private async notify(userId: string, send: (address: string) => Promise<void>): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user) await send(user.email).catch(() => this.logger.warn({ msg: 'deletion notice not delivered', userId }));
  }

  private record(tx: Prisma.TransactionClient, actorId: string, subjectId: string, row: DeletionRequest, operation: string) {
    return this.audit.record({ subjectId, actorId, action: AuditAction.UPDATE, resourceType: 'ACCOUNT_DELETION', resourceId: row.id, metadata: { operation, kind: row.kind } }, tx);
  }
}
