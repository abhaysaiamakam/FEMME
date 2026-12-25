import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { LifeStageModule } from '../life-stage/life-stage.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { ExperienceContextService } from './experience-context.service.js';
import { PreferenceStoreService } from './preference-store.service.js';

/**
 * The shared experience context (M14.5). Exported on purpose: the home, FEMME AI, voice and education read her experience here. It
 * reads only what she chose or accepted, never use counts (those stay in the unexported personalisation module, PAH-012).
 */
@Module({ imports: [AuditModule, ConsentModule, HealthProfileModule, LifeStageModule, OnboardingModule], providers: [ExperienceContextService, PreferenceStoreService], exports: [ExperienceContextService, PreferenceStoreService] })
export class ExperienceModule {}
