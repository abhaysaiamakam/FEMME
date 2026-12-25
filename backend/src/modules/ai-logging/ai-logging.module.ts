import { ExperienceModule } from '../experience/experience.module.js';
import { Module } from '@nestjs/common';

import { BullModule } from '@nestjs/bullmq';

import { AiPlatformModule } from '../ai-platform/ai-platform.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { BleedingDaysModule } from '../bleeding-days/bleeding-days.module.js';
import { CycleRecordsModule } from '../cycle-records/cycle-records.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { MeasurementsModule } from '../measurements/measurements.module.js';
import { MedicationsModule } from '../medications/medications.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { MigraineModule } from '../migraine/migraine.module.js';
import { PainModule } from '../pain/pain.module.js';
import { PcosModule } from '../pcos/pcos.module.js';
import { PmddModule } from '../pmdd/pmdd.module.js';
import { FertilityModule } from '../fertility/fertility.module.js';
import { PregnancyDatingModule } from '../pregnancy-dating/pregnancy-dating.module.js';
import { PatternDiscoveryModule } from '../pattern-discovery/pattern-discovery.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CheckInSchedulesModule } from '../check-ins/check-in-schedules.module.js';
import { MedicationRemindersModule } from '../medication-reminders/medication-reminders.module.js';
import { HealthEventsModule } from '../health-events/health-events.module.js';
import { MedicalConditionsModule } from '../medical-conditions/medical-conditions.module.js';
import { LifeStageModule } from '../life-stage/life-stage.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { ReproductiveObservationsModule } from '../reproductive-observations/reproductive-observations.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { SymptomEntriesModule } from '../symptom-entries/symptom-entries.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { AiActionTokens } from './ai-action-tokens.service.js';
import { AiDraftsController } from './ai-drafts.controller.js';
import { AiDraftsProcessor, AI_DRAFT_QUEUE } from './ai-drafts.processor.js';
import { AiDraftsService } from './ai-drafts.service.js';
import { AiLogExtractor } from './ai-log-extractor.service.js';

/** Conversational logging (M13.5): drafts prepared from what a woman says, confirmed by her, written by the services the forms use. */
@Module({
  imports: [BullModule.registerQueue({ name: AI_DRAFT_QUEUE }), AiPlatformModule, AuditModule, AuthenticationModule, IdempotencyModule, SafetyModule, MedicationsModule, SymptomEntriesModule, CycleRecordsModule, BleedingDaysModule, WellbeingModule, MeasurementsModule, ReproductiveObservationsModule, ConditionCatalogueModule, OnboardingModule, MigraineModule, PainModule, PcosModule, PmddModule, FertilityModule, PregnancyDatingModule, HealthProfileModule, HealthEventsModule, MedicalConditionsModule, LifeStageModule, PatternDiscoveryModule, NotificationsModule, CheckInSchedulesModule, MedicationRemindersModule, ExperienceModule],
  controllers: [AiDraftsController],
  providers: [AiActionTokens, AiDraftsService, AiLogExtractor, AiDraftsProcessor],
  exports: [AiDraftsService],
})
export class AiLoggingModule {}
