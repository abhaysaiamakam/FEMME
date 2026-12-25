// First: sets the queue and worker classes that every later registerQueue uses (TD-108).
import './observability/monitored-bull.js';
import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DATABASE_TEXT_PATTERNS } from './observability/database-errors.js';
import { PrismaModule } from './database/prisma/prisma.module.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { IdentityModule } from './modules/identity/identity.module.js';
import { AuthenticationModule } from './modules/authentication/authentication.module.js';
import { HealthProfileModule } from './modules/health-profile/health-profile.module.js';
import { ConsentModule } from './modules/consent/consent.module.js';
import { IdempotencyModule } from './modules/idempotency/idempotency.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { PersonalisationModule } from './modules/personalisation/personalisation.module.js';
import { DemoModule } from './modules/demo/demo.module.js';
import { ProactiveModule } from './modules/proactive/proactive.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { FindingsModule } from './modules/findings/findings.module.js';
import { CrossConditionModule } from './modules/cross-condition/cross-condition.module.js';
import { HealthAnalyticsModule } from './modules/health-analytics/health-analytics.module.js';
import { LoggingRemindersModule } from './modules/logging-reminders/logging-reminders.module.js';
import { PatternDiscoveryModule } from './modules/pattern-discovery/pattern-discovery.module.js';
import { PainModule } from './modules/pain/pain.module.js';
import { MenopauseModule } from './modules/menopause/menopause.module.js';
import { ThyroidModule } from './modules/thyroid/thyroid.module.js';
import { PcosModule } from './modules/pcos/pcos.module.js';
import { MigraineModule } from './modules/migraine/migraine.module.js';
import { ConditionModulesModule } from './modules/condition-modules/condition-modules.module.js';
import { FertilityModule } from './modules/fertility/fertility.module.js';
import { LifeStageModule } from './modules/life-stage/life-stage.module.js';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module.js';
import { VoiceModule } from './modules/voice/voice.module.js';
import { AiSafetyModule } from './modules/ai-safety/ai-safety.module.js';
import { AiOrchestratorModule } from './modules/ai-orchestrator/ai-orchestrator.module.js';
import { AiPlatformModule } from './modules/ai-platform/ai-platform.module.js';
import { PregnancyDatingModule } from './modules/pregnancy-dating/pregnancy-dating.module.js';
import { AppointmentsModule } from './modules/appointments/appointments.module.js';
import { BehaviourModule } from './modules/behaviour/behaviour.module.js';
import { InsightLinksModule } from './modules/insight-links/insight-links.module.js';
import { WrapModule } from './modules/wrap/wrap.module.js';
import { TodayModule } from './modules/today/today.module.js';
import { LifestyleSummaryModule } from './modules/lifestyle-summary/lifestyle-summary.module.js';
import { PostpartumModule } from './modules/postpartum/postpartum.module.js';
import { PregnancyToolsModule } from './modules/pregnancy-tools/pregnancy-tools.module.js';
import { ConditionMentionsModule } from './modules/condition-mentions/condition-mentions.module.js';
import { PmddModule } from './modules/pmdd/pmdd.module.js';
import { SafetyModule } from './modules/safety/safety.module.js';
import { ReproductiveAnalysisModule } from './modules/reproductive-analysis/reproductive-analysis.module.js';
import { GovernanceModule } from './modules/governance/governance.module.js';
import { HealthRecordsModule } from './modules/health-records/health-records.module.js';
import { AccessControlModule } from './modules/access-control/access-control.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { MedicalConditionsModule } from './modules/medical-conditions/medical-conditions.module.js';
import { HealthEventsModule } from './modules/health-events/health-events.module.js';
import { HealthTimelineModule } from './modules/health-timeline/health-timeline.module.js';
import { SymptomEntriesModule } from './modules/symptom-entries/symptom-entries.module.js';
import { WellbeingModule } from './modules/wellbeing/wellbeing.module.js';
import { BleedingDaysModule } from './modules/bleeding-days/bleeding-days.module.js';
import { DuplicatesModule } from './modules/duplicates/duplicates.module.js';
import { DataRightsModule } from './modules/data-rights/data-rights.module.js';
import { CycleAnalyticsModule } from './modules/cycle-analytics/cycle-analytics.module.js';
import { CycleCalendarModule } from './modules/cycle-calendar/cycle-calendar.module.js';
import { CycleRecordsModule } from './modules/cycle-records/cycle-records.module.js';
import { CyclePredictionsModule } from './modules/cycle-predictions/cycle-predictions.module.js';
import { MedicationsModule } from './modules/medications/medications.module.js';
import { CheckInSchedulesModule } from './modules/check-ins/check-in-schedules.module.js';
import { MedicationRemindersModule } from './modules/medication-reminders/medication-reminders.module.js';
import { UnitsModule } from './modules/units/units.module.js';
import { VocabulariesModule } from './modules/vocabularies/vocabularies.module.js';
import { MeasurementsModule } from './modules/measurements/measurements.module.js';
import { MedicalDocumentsModule } from './modules/medical-documents/medical-documents.module.js';
import { LaboratoryResultsModule } from './modules/laboratory-results/laboratory-results.module.js';
import { BullModule } from '@nestjs/bullmq';
import { ReproductiveObservationsModule } from './modules/reproductive-observations/reproductive-observations.module.js';
import { getRedisConnectionOptions } from './modules/document-processing/document-processing.constants.js';
import { ObservabilityModule } from './observability/observability.module.js';
import { PlatformHealthModule } from './modules/platform-health/platform-health.module.js';
import { SecurityModule } from './security/security.module.js';
export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Load environment configuration before dependent modules.
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    // Observability: enabled only in production.
    ObserveModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isProduction = config.get<string>('NODE_ENV') === 'production';

        if (!isProduction) {
          return {
            enabled: false,
            serviceId: 'backend',
          };
        }

        const appKey = config.get<string>('OBSERVE_APP_KEY');

        const appSecret = config.get<string>('OBSERVE_APP_SECRET');

        if (!appKey || !appSecret) {
          throw new Error(
            'OBSERVE_APP_KEY and OBSERVE_APP_SECRET are required in production.',
          );
        }

        return {
          enabled: true,
          appKey,
          appSecret,
          serviceId: 'backend',
          // Error monitoring reads error messages and stacks itself: mask database values there too (R-43).
          redaction: { patterns: [...DATABASE_TEXT_PATTERNS] },
        };
      },
    }),

    // Register Observe before BullMQ for graceful shutdown ordering.
    BullModule.forRoot({
      connection: getRedisConnectionOptions(),
    }),

    ObservabilityModule,
    SecurityModule,
    PrismaModule,
    IdempotencyModule,
    NotificationsModule,
    PlatformHealthModule,
    CycleAnalyticsModule,
    CycleCalendarModule,
    CycleRecordsModule,
    AuthenticationModule,
    MedicationsModule,
    MedicationRemindersModule,
    CheckInSchedulesModule,
    MedicalDocumentsModule,
    LaboratoryResultsModule,
    MeasurementsModule,
    UnitsModule,
    VocabulariesModule,
    MedicalConditionsModule,
    IdentityModule,
    CyclePredictionsModule,
    SymptomEntriesModule,
    WellbeingModule,
    BleedingDaysModule,
    DuplicatesModule,
    DataRightsModule,
    HealthEventsModule,
    HealthTimelineModule,
    // Before HealthProfileModule: its generic `health/profile/me/:section`
    // route must not capture `me/modules` and `me/experience` (M1.6).
    OnboardingModule,
    PersonalisationModule,
    ProactiveModule,
    DemoModule,
    ReportsModule,
    HealthProfileModule,
    ReproductiveObservationsModule,
    ConsentModule,
    StaffModule,
    GovernanceModule,
    FindingsModule,
    CrossConditionModule,
    HealthAnalyticsModule,
    LoggingRemindersModule,
    PatternDiscoveryModule,
    SafetyModule,
    ConditionModulesModule,
    MigraineModule,
    PcosModule,
    ThyroidModule,
    MenopauseModule,
    PmddModule,
    ConditionMentionsModule,
    FertilityModule,
    LifeStageModule,
    PregnancyDatingModule,
    PregnancyToolsModule,
    PostpartumModule,
    AppointmentsModule,
    LifestyleSummaryModule,
    TodayModule,
    WrapModule,
    InsightLinksModule,
    BehaviourModule,
    AiPlatformModule,
    AiOrchestratorModule,
    AiSafetyModule,
    AiAssistantModule,
    VoiceModule,
    PainModule,
    ReproductiveAnalysisModule,
    HealthRecordsModule,
    AccessControlModule,
    AuditModule,
  ],

  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
