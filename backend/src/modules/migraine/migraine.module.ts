import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { FindingsModule } from '../findings/findings.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { SymptomEntriesModule } from '../symptom-entries/symptom-entries.module.js';
import { MigraineAccessService } from './migraine-access.service.js';
import { MigraineController } from './migraine.controller.js';
import { MigraineEpisodesService } from './migraine-episodes.service.js';
import { MigraineMedicinesService } from './migraine-medicines.service.js';
import { MigraineSummaryService } from './migraine-summary.service.js';

/** The migraine module's own records (M10.3). Its page and report come from the condition framework. */
@Module({
  imports: [AuthenticationModule, AuditModule, ConditionCatalogueModule, FindingsModule, OnboardingModule, SymptomEntriesModule],
  controllers: [MigraineController],
  providers: [MigraineAccessService, MigraineEpisodesService, MigraineMedicinesService, MigraineSummaryService],
  exports: [MigraineEpisodesService, MigraineMedicinesService],
})
export class MigraineModule {}
