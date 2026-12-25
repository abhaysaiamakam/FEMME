import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { PregnancyBodyChangesController } from './pregnancy-body-changes.controller.js';
import { PregnancyBodyChangesService } from './pregnancy-body-changes.service.js';
import { PregnancyDatingController } from './pregnancy-dating.controller.js';
import { PregnancyJournalController } from './pregnancy-journal.controller.js';
import { PregnancyJournalService } from './pregnancy-journal.service.js';
import { PregnancyPhotosController } from './pregnancy-photos.controller.js';
import { PregnancyPhotosService } from './pregnancy-photos.service.js';
import { PregnancyMilestonesController } from './pregnancy-milestones.controller.js';
import { PregnancyMilestonesService } from './pregnancy-milestones.service.js';
import { PregnancySummaryController } from './pregnancy-summary.controller.js';
import { PregnancyDatingService } from './pregnancy-dating.service.js';

/** The basis she gives for dating a pregnancy (M12.2). The week, trimester and due date are worked out from it in stage B. */
@Module({
  imports: [AuditModule, AuthenticationModule, IdempotencyModule, WellbeingModule, PrivateStorageModule, OutboxModule],
  controllers: [PregnancyDatingController, PregnancySummaryController, PregnancyMilestonesController, PregnancyBodyChangesController, PregnancyJournalController, PregnancyPhotosController],
  providers: [PregnancyDatingService, PregnancyMilestonesService, PregnancyBodyChangesService, PregnancyJournalService, PregnancyPhotosService],
  exports: [PregnancyDatingService, PregnancyMilestonesService, PregnancyBodyChangesService],
})
export class PregnancyDatingModule {}
