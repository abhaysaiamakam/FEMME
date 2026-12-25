import { Module } from '@nestjs/common';

import { DocumentProcessingModule } from '../document-processing/document-processing.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';
import { HealthController } from './health.controller.js';
import { IntelligenceHealth } from './intelligence-health.js';
import { ReadinessService } from './readiness.service.js';

@Module({
  imports: [DocumentProcessingModule, PrivateStorageModule],
  controllers: [HealthController],
  providers: [ReadinessService, IntelligenceHealth],
})
export class PlatformHealthModule {}
