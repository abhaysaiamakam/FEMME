import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';

import { HealthTimelineController } from './health-timeline.controller.js';
import { HealthTimelineService } from './health-timeline.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
  ],
  controllers: [
    HealthTimelineController,
  ],
  providers: [
    HealthTimelineService,
  ],
  exports: [
    HealthTimelineService,
  ],
})
export class HealthTimelineModule {}
