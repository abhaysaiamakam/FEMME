import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { HealthProfileController } from './health-profile.controller.js';
import { HealthProfileService } from './health-profile.service.js';
import { ProfileOverviewService } from './overview/profile-overview.service.js';
import { LegacyDataService } from './legacy-data.service.js';
import { PreferencesService } from './preferences.service.js';
import { ProfileSectionsController } from './sections/profile-sections.controller.js';
import { ProfileSectionsService } from './sections/profile-sections.service.js';

@Module({
  imports: [AuthenticationModule, AccessControlModule, AuditModule, OutboxModule],
  controllers: [HealthProfileController, ProfileSectionsController],
  providers: [HealthProfileService, PreferencesService, LegacyDataService, ProfileSectionsService, ProfileOverviewService],
  exports: [HealthProfileService, PreferencesService, ProfileSectionsService],
})
export class HealthProfileModule {}
