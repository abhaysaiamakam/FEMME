import { Injectable } from '@nestjs/common';

export interface OutboxDelivery {
  id: string;
  type: string;
  dedupeKey: string;
  payload: Record<string, string>;
  correlationId: string | null;
  attempts: number;
}

export type OutboxPublisher = (event: OutboxDelivery) => Promise<void>;

/**
 * Maps an event type to the function that delivers it (for example by adding a queue job). A publisher
 * must be idempotent: the relay delivers at least once. An event type with no publisher is retried and
 * eventually dead-lettered, never silently dropped.
 */
@Injectable()
export class OutboxPublisherRegistry {
  private readonly publishers = new Map<string, OutboxPublisher>();

  register(type: string, publisher: OutboxPublisher): void {
    if (this.publishers.has(type)) throw new Error(`Outbox type ${type} already has a publisher`);
    this.publishers.set(type, publisher);
  }

  get(type: string): OutboxPublisher | undefined {
    return this.publishers.get(type);
  }

  types(): string[] {
    return [...this.publishers.keys()];
  }
}
