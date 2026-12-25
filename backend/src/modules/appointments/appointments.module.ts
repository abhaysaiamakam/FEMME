import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { AppointmentNotesController } from './appointment-notes.controller.js';
import { AppointmentNotesService } from './appointment-notes.service.js';
import { VisitPreparationController } from './visit-preparation.controller.js';
import { VisitPreparationService } from './visit-preparation.service.js';

/** Notes about an appointment and the preparation brief for the visit ahead (H4 stage A, M9.6). The appointment itself is in pregnancy-tools. */
@Module({
  imports: [AuditModule, AuthenticationModule, IdempotencyModule],
  controllers: [AppointmentNotesController, VisitPreparationController],
  providers: [AppointmentNotesService, VisitPreparationService],
})
export class AppointmentsModule {}
