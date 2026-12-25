import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { resolveBudget } from './ai-budget.js';
import { resolveProvider } from './ai-config.js';
import { AI_BREAKER, AI_BUDGET, AI_PROVIDER, AiGateway } from './ai-gateway.service.js';
import { AiMetrics } from './ai-metrics.service.js';
import { AiConversationsController } from './ai-conversations.controller.js';
import { AiConversationsService } from './ai-conversations.service.js';
import { AI_RETENTION_QUEUE, AiRetentionProcessor } from './ai-retention.processor.js';
import { AiRetentionService } from './ai-retention.service.js';
import { AiVendorDeletePublisher } from './ai-vendor-delete.publisher.js';
import { AiMemoryService } from './ai-memory.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import { AiStatusController, StaffAiController } from './ai-platform.controller.js';
import { CircuitBreaker } from './circuit-breaker.js';

/**
 * The AI platform (M13.1). The provider is chosen by configuration and is **disabled** unless set. Only this module may import a
 * provider; the rest of FEMME can reach a model only through {@link AiGateway}. It is deliberately not a dependency of readiness.
 */
@Module({
  imports: [AuditModule, AuthenticationModule, ConsentModule, OutboxModule, StaffModule, BullModule.registerQueue({ name: AI_RETENTION_QUEUE })],
  controllers: [AiStatusController, AiConversationsController, StaffAiController],
  providers: [
    { provide: AI_PROVIDER, useFactory: () => resolveProvider().provider },
    { provide: AI_BUDGET, useFactory: () => resolveBudget(resolveProvider().provider.key) },
    { provide: AI_BREAKER, useFactory: () => new CircuitBreaker() },
    AiMetrics,
    AiGateway,
    AiSettingsService,
    AiMemoryService,
    AiConversationsService,
    AiRetentionService,
    AiRetentionProcessor,
    AiVendorDeletePublisher,
  ],
  exports: [AiGateway, AiConversationsService, AiSettingsService, AiMemoryService],
})
export class AiPlatformModule {}
