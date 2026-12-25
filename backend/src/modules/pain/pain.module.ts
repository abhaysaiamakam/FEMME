import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { FindingsModule } from '../findings/findings.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { PainAccessService } from './pain-access.service.js';
import { PainDetailsService } from './pain-details.service.js';
import { PainMedicinesService } from './pain-medicines.service.js';
import { PainSummaryController } from './pain-summary.controller.js';
import { PainSummaryService } from './pain-summary.service.js';
import { PainController } from './pain.controller.js';

/** Records shared by the endometriosis and adenomyosis modules (M10.6, M10.7). */
@Module({
  imports: [AuthenticationModule, AuditModule, ConditionCatalogueModule, FindingsModule, OnboardingModule],
  controllers: [PainController, PainSummaryController],
  providers: [PainAccessService, PainDetailsService, PainMedicinesService, PainSummaryService],
  exports: [PainDetailsService, PainMedicinesService],
})
export class PainModule {}
