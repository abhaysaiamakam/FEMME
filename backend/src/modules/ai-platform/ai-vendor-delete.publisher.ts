import { Injectable, type OnModuleInit } from '@nestjs/common';

import { OutboxPublisherRegistry } from '../outbox/outbox-publisher.registry.js';
import { AiGateway } from './ai-gateway.service.js';
import { AI_VENDOR_DELETE_EVENT } from './ai-vendor-requests.js';

/** Asks the provider to delete what it kept for a removed conversation or account, after the removal has committed, retried until it answers (DAT-026). */
@Injectable()
export class AiVendorDeletePublisher implements OnModuleInit {
  constructor(
    private readonly publishers: OutboxPublisherRegistry,
    private readonly gateway: AiGateway,
  ) {}

  onModuleInit(): void {
    this.publishers.register(AI_VENDOR_DELETE_EVENT, async (event) => {
      const { requestId } = event.payload;
      if (typeof requestId !== 'string') throw new TypeError('A provider deletion names its request');
      // her account may be gone by now: the event and the audit entry name the request only
      await this.gateway.deleteVendorData(null, requestId);
    });
  }
}
