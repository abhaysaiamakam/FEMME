import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type AiRetention, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { releaseVendorRequests } from './ai-vendor-requests.js';
import { DEFAULT_AI_RETENTION, RETENTION_PERIOD_MS } from './ai-retention.js';

const BATCH = 500;
const MAX_BATCHES = 40;

/**
 * Removes conversations her choice no longer keeps (M13.1 D3, AI-092). Idempotent. A user with no setting has the default. The audit
 * event holds a count and nothing else. Deleting a conversation removes its messages with it.
 */
@Injectable()
export class AiRetentionService {
  private readonly logger = new Logger(AiRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Every account's expired conversations. Returns how many were removed. */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    let total = 0;
    for (const [retention, period] of Object.entries(RETENTION_PERIOD_MS) as Array<[AiRetention, number | null]>) {
      if (period === null) continue;
      const cutoff = new Date(now.getTime() - period);
      const owner: Prisma.UserWhereInput =
        retention === DEFAULT_AI_RETENTION ? { OR: [{ aiSetting: null }, { aiSetting: { retention } }] } : { aiSetting: { retention } };
      total += await this.remove({ lastMessageAt: { lt: cutoff }, user: owner });
      // what FEMME AI was given for a question is kept no longer than the conversations themselves (M13.2 D12)
      total += (await this.prisma.aiTrace.deleteMany({ where: { createdAt: { lt: cutoff }, user: owner } })).count;
    }
    if (total > 0) await this.audits.record({ subjectId: null, actorId: null, action: AuditAction.DELETE, resourceType: 'AI_RETENTION_PURGE', resourceId: null, metadata: { removed: total } });
    this.logger.log({ msg: 'ai retention purge finished', removed: total });
    return total;
  }

  /** One woman's, straight after she shortens her choice. */
  async purgeForUser(userId: string, now: Date = new Date()): Promise<number> {
    const setting = await this.prisma.aiSetting.findUnique({ where: { userId }, select: { retention: true } });
    const period = RETENTION_PERIOD_MS[setting?.retention ?? DEFAULT_AI_RETENTION];
    if (period === null) return 0;
    const cutoff = new Date(now.getTime() - period);
    const removed = (await this.remove({ userId, lastMessageAt: { lt: cutoff } })) + (await this.prisma.aiTrace.deleteMany({ where: { userId, createdAt: { lt: cutoff } } })).count;
    if (removed > 0) await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'AI_RETENTION_PURGE', resourceId: null, metadata: { removed } });
    return removed;
  }

  private async remove(where: Prisma.AiConversationWhereInput): Promise<number> {
    let removed = 0;
    for (let round = 0; round < MAX_BATCHES; round += 1) {
      const ids = (await this.prisma.aiConversation.findMany({ where, select: { id: true }, take: BATCH })).map((row) => row.id);
      if (ids.length === 0) break;
      removed += await this.prisma.$transaction(async (tx) => {
        for (const id of ids) await releaseVendorRequests(tx, this.outbox, { conversationId: id });
        return (await tx.aiConversation.deleteMany({ where: { id: { in: ids } } })).count;
      });
      if (ids.length < BATCH) break;
    }
    return removed;
  }
}
