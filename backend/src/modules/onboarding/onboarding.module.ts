import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { ConsentModule } from '../consent/consent.module.js';
import { MedicalConditionsModule } from '../medical-conditions/medical-conditions.module.js';
import { ModuleOfferInterceptor } from './module-offer.js';
import { ModuleSelectionService } from './module-selection.service.js';
import { OnboardingController, ProfileModulesController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';

/** Adaptive onboarding (M1.6): journeys, modules, intake progress, prompts. */
@Module({
  imports: [AuthenticationModule, AuditModule, ConsentModule, MedicalConditionsModule, ConditionCatalogueModule],
  controllers: [OnboardingController, ProfileModulesController],
  providers: [OnboardingService, ModuleSelectionService, { provide: APP_INTERCEPTOR, useClass: ModuleOfferInterceptor }],
  exports: [ModuleSelectionService],
})
export class OnboardingModule {}
