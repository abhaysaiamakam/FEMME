import { Module } from '@nestjs/common';

import { OutboxPublisherRegistry } from './outbox-publisher.registry.js';
import { OutboxRelayService } from './outbox-relay.service.js';
import { OutboxService } from './outbox.service.js';

/** Generic transactional outbox (TD-22). Modules register a publisher per event type. */
@Module({
  providers: [OutboxService, OutboxPublisherRegistry, OutboxRelayService],
  exports: [OutboxService, OutboxPublisherRegistry, OutboxRelayService],
})
export class OutboxModule {}
