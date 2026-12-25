
import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { MedicationsController } from './medications.controller.js';
import { MedicationsService } from './medications.service.js';

import { MedicationSchedulesController } from './medication-schedules.controller.js';
import { MedicationSchedulesService } from './medication-schedules.service.js';

import { MedicationDosesController } from './medication-doses.controller.js';
import { MedicationDosesService } from './medication-doses.service.js';

import { MedicationReactionsController } from './medication-reactions.controller.js';
import { MedicationReactionsService } from './medication-reactions.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [
    MedicationsController,
    MedicationSchedulesController,
    MedicationDosesController,
    MedicationReactionsController,
  ],
  providers: [
    MedicationsService,
    MedicationSchedulesService,
    MedicationDosesService,
    MedicationReactionsService,
  ],
  exports: [
    MedicationsService,
    MedicationSchedulesService,
    MedicationDosesService,
    MedicationReactionsService,
  ],
})
export class MedicationsModule {}
