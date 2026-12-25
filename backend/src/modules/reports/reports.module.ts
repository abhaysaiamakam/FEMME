import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionModulesModule } from '../condition-modules/condition-modules.module.js';
import { CycleRecordsModule } from '../cycle-records/cycle-records.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { FertilityModule } from '../fertility/fertility.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { HealthEventsModule } from '../health-events/health-events.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { LaboratoryResultsModule } from '../laboratory-results/laboratory-results.module.js';
import { MeasurementsModule } from '../measurements/measurements.module.js';
import { MedicalConditionsModule } from '../medical-conditions/medical-conditions.module.js';
import { MedicalDocumentsModule } from '../medical-documents/medical-documents.module.js';
import { MedicationsModule } from '../medications/medications.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { PregnancyDatingModule } from '../pregnancy-dating/pregnancy-dating.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';
import { SymptomEntriesModule } from '../symptom-entries/symptom-entries.module.js';
import { ReportAssemblyService } from './report-assembly.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsProcessor } from './reports.processor.js';
import { REPORT_QUEUE, ReportsService } from './reports.service.js';

/** Doctor-ready reports (M9.3): assemble from guarded services, preview, approve the exact content, render, keep. */
@Module({
  imports: [
    BullModule.registerQueue({ name: REPORT_QUEUE }), AuditModule, AuthenticationModule, ConditionModulesModule, CycleRecordsModule, ExperienceModule, FertilityModule, FindingsModule,
    HealthEventsModule, HealthProfileModule, LaboratoryResultsModule, MeasurementsModule, MedicalConditionsModule, MedicalDocumentsModule, MedicationsModule, OutboxModule, PregnancyDatingModule, PrivateStorageModule, SymptomEntriesModule,
  ],
  controllers: [ReportsController],
  providers: [ReportAssemblyService, ReportsService, ReportsProcessor],
  exports: [ReportsService],
})
export class ReportsModule {}
