import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { isValidRequestId, runWithRequestContext } from '../../observability/request-context.js';
import { OUTBOX_BATCH_SIZE, OUTBOX_LEASE_MS, OUTBOX_MAX_ATTEMPTS, OUTBOX_POLL_INTERVAL_MS, OUTBOX_PUBLISH_TIMEOUT_MS } from './outbox.constants.js';
import { OutboxPublisherRegistry, type OutboxDelivery } from './outbox-publisher.registry.js';

interface Claimed extends OutboxDelivery {
  lockToken: string;
}

export interface RelayRun {
  claimed: number;
  delivered: number;
  retried: number;
  dead: number;
}

/**
 * Delivers outbox events at least once (TD-22). Claiming is one atomic statement with `FOR UPDATE SKIP LOCKED`
 * and a lease, so two relays never hold one event and a crashed relay's events are reclaimed after the lease.
 * Every state change is fenced by the lock token, so a relay that lost its lease cannot overwrite a newer one.
 * Failures back off exponentially and become DEAD after the attempt limit (counted by the metrics, never dropped).
 */
@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private interval: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<RelayRun> | undefined;
  private shuttingDown = false;
  /** Overridable in tests only. */
  publishTimeoutMs = OUTBOX_PUBLISH_TIMEOUT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly publishers: OutboxPublisherRegistry,
  ) {}

  onModuleInit(): void {
    this.interval = setInterval(() => void this.runOnce().catch(() => undefined), OUTBOX_POLL_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.interval) clearInterval(this.interval);
    await this.inFlight?.catch(() => undefined);
  }

  /** One relay pass; overlapping calls share the pass in flight. */
  runOnce(): Promise<RelayRun> {
    if (this.shuttingDown) return Promise.resolve({ claimed: 0, delivered: 0, retried: 0, dead: 0 });
    if (this.inFlight) return this.inFlight;
    const pass = this.pass().finally(() => {
      this.inFlight = undefined;
    });
    this.inFlight = pass;
    return pass;
  }

  private async pass(): Promise<RelayRun> {
    const run: RelayRun = { claimed: 0, delivered: 0, retried: 0, dead: 0 };
    let events: Claimed[];
    try {
      events = await this.claimBatch();
    } catch (error) {
      this.logger.error({ msg: 'outbox claim failed', err: error });
      return run;
    }
    run.claimed = events.length;
    for (const event of events) {
      const deliver = () => this.deliver(event);
      try {
        const outcome = await (isValidRequestId(event.correlationId) ? runWithRequestContext({ requestId: event.correlationId }, deliver) : deliver());
        run[outcome] += 1;
      } catch (error) {
        this.logger.error({ msg: 'outbox bookkeeping failed', outboxId: event.id, err: error });
      }
    }
    return run;
  }

  private claimBatch(): Promise<Claimed[]> {
    const lockToken = randomUUID();
    const leaseSeconds = Math.ceil(OUTBOX_LEASE_MS / 1000);
    return this.prisma.$queryRaw<Claimed[]>`
      WITH candidates AS (
        SELECT "id" FROM "OutboxEvent"
        WHERE ("status" = 'PENDING' AND "availableAt" <= NOW())
           OR ("status" = 'PROCESSING' AND "lockedAt" <= NOW() - (${leaseSeconds} * INTERVAL '1 second'))
        ORDER BY "availableAt" ASC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${OUTBOX_BATCH_SIZE}
      )
      UPDATE "OutboxEvent" AS e
      SET "status" = 'PROCESSING', "attempts" = e."attempts" + 1, "lockedAt" = NOW(), "lockToken" = ${lockToken}, "updatedAt" = NOW()
      FROM candidates
      WHERE e."id" = candidates."id"
      RETURNING e."id", e."type", e."dedupeKey", e."payload", e."correlationId", e."attempts", e."lockToken"
    `;
  }

  private async deliver(event: Claimed): Promise<'delivered' | 'retried' | 'dead'> {
    try {
      const publisher = this.publishers.get(event.type);
      if (!publisher) throw new Error('NO_PUBLISHER');
      await this.withTimeout(publisher(event));
    } catch (error) {
      return this.markFailed(event, error);
    }
    await this.markDelivered(event);
    return 'delivered';
  }

  /** Fails with PUBLISH_TIMEOUT if the publisher has not finished in time; its late result is ignored. */
  private withTimeout(work: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('PUBLISH_TIMEOUT')), this.publishTimeoutMs);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  private async markDelivered(event: Claimed): Promise<void> {
    const done = await this.prisma.outboxEvent.updateMany({
      where: { id: event.id, lockToken: event.lockToken, status: 'PROCESSING' },
      data: { status: 'DELIVERED', deliveredAt: new Date(), lockedAt: null, lockToken: null, lastError: null },
    });
    if (done.count !== 1) this.logger.warn({ msg: 'outbox lease lost before completion', outboxId: event.id });
  }

  private async markFailed(event: Claimed, error: unknown): Promise<'retried' | 'dead'> {
    const terminal = event.attempts >= OUTBOX_MAX_ATTEMPTS;
    const category = error instanceof Error ? error.name.slice(0, 100) : 'UNKNOWN_ERROR';
    const code = error instanceof Error && (error.message === 'NO_PUBLISHER' || error.message === 'PUBLISH_TIMEOUT') ? error.message : category;
    const backoffMs = Math.min(1_000 * 2 ** Math.min(event.attempts, 10), 15 * 60 * 1_000);
    this.logger.warn({ msg: terminal ? 'outbox event dead-lettered' : 'outbox delivery failed; will retry', outboxId: event.id, type: event.type, attempts: event.attempts, terminal, errorCategory: code });
    await this.prisma.outboxEvent.updateMany({
      where: { id: event.id, lockToken: event.lockToken, status: 'PROCESSING' },
      data: {
        status: terminal ? 'DEAD' : 'PENDING',
        availableAt: terminal ? new Date() : new Date(Date.now() + backoffMs),
        lockedAt: null,
        lockToken: null,
        lastError: code,
      },
    });
    return terminal ? 'dead' : 'retried';
  }
}
