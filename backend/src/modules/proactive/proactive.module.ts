import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { ConsentModule } from '../consent/consent.module.js';
import { CycleRecordsModule } from '../cycle-records/cycle-records.module.js';
import { CyclePredictionsModule } from '../cycle-predictions/cycle-predictions.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { CrossConditionModule } from '../cross-condition/cross-condition.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { HealthEventsModule } from '../health-events/health-events.module.js';
import { PregnancyToolsModule } from '../pregnancy-tools/pregnancy-tools.module.js';
import { LifeStageModule } from '../life-stage/life-stage.module.js';
import { MedicalDocumentsModule } from '../medical-documents/medical-documents.module.js';
import { MedicationsModule } from '../medications/medications.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SymptomEntriesModule } from '../symptom-entries/symptom-entries.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { CheckInSchedulesModule } from '../check-ins/check-in-schedules.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { AnalysisReadinessService } from './analysis-readiness.service.js';
import { ProactiveEngine } from './engine.js';
import { ProactiveInsightsService } from './insights.service.js';
import { StaffProactiveController } from './proactive-staff.controller.js';
import { ProactiveLearningService } from './learning.service.js';
import { ProactiveController } from './proactive.controller.js';
import { ProactiveService } from './proactive.service.js';
import { AppointmentsProvider } from './providers/appointments.provider.js';
import { GoalsProvider } from './providers/goals.provider.js';
import { SummaryScheduleProvider } from './providers/summary-schedule.provider.js';
import { LifestyleSummaryModule } from '../lifestyle-summary/lifestyle-summary.module.js';
import { DocumentsProvider } from './providers/documents.provider.js';
import { RoutineProvider } from './providers/routine.provider.js';
import { BehaviourModule } from '../behaviour/behaviour.module.js';
import { ReadinessProvider } from './providers/readiness.provider.js';
import { FindingsProvider } from './providers/findings.provider.js';
import { LifeStageProvider } from './providers/life-stage.provider.js';
import { MedicationsProvider } from './providers/medications.provider.js';
import { PredictionsProvider } from './providers/predictions.provider.js';
import { RecordsProvider } from './providers/records.provider.js';
import { PROACTIVE_PROVIDERS } from './provider.js';
import { ProactiveStore } from './proactive-store.js';
import { PROACTIVE_QUEUE, ProactiveProcessor } from './proactive.scheduler.js';

const PROVIDERS = [FindingsProvider, RecordsProvider, DocumentsProvider, MedicationsProvider, LifeStageProvider, AppointmentsProvider, PredictionsProvider, GoalsProvider, SummaryScheduleProvider, ReadinessProvider, RoutineProvider];

/**
 * The Proactive Intelligence Engine (M14.4). Stage A and B: persistence, the signal-domain registry, the provider contract and the pure policy.
 * Stage C: the providers, each reading only through the service that already guards its records. Stage D: the engine, the hourly tick, the
 * per-woman jobs and the five-minute sweep. Routes, FEMME AI and learning arrive in the later stages.
 */
@Module({
  imports: [
    BullModule.registerQueue({ name: PROACTIVE_QUEUE }), AuthenticationModule, StaffModule, CheckInSchedulesModule, ReportsModule,
    ConsentModule, ExperienceModule, NotificationsModule, FindingsModule, CrossConditionModule, BehaviourModule, SymptomEntriesModule, CycleRecordsModule, CyclePredictionsModule,
    MedicalDocumentsModule, MedicationsModule, LifeStageModule, HealthEventsModule, PregnancyToolsModule, LifestyleSummaryModule,
  ],
  controllers: [ProactiveController, StaffProactiveController],
  providers: [
    ProactiveStore, ProactiveEngine, ProactiveProcessor, ProactiveService, ProactiveLearningService, AnalysisReadinessService, ProactiveInsightsService, ...PROVIDERS,
    { provide: PROACTIVE_PROVIDERS, useFactory: (...providers: unknown[]) => providers, inject: PROVIDERS },
  ],
  exports: [ProactiveStore, ProactiveEngine, ProactiveService, ProactiveLearningService],
})
export class ProactiveModule {}
