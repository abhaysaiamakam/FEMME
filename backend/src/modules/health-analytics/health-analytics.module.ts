import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { ComparisonController } from './comparison.controller.js';
import { ComparisonService } from './comparison.service.js';

/** Views of her own recorded values (M11.4, stage D). No table, no stored result. */
@Module({
  imports: [AccessControlModule],
  controllers: [ComparisonController],
  providers: [ComparisonService],
})
export class HealthAnalyticsModule {}
