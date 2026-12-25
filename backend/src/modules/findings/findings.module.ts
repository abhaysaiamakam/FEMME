import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { StaffModule } from '../staff/staff.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AnalysisRequestService } from './analysis-request.service.js';
import { AnalysisRecalculationProcessor } from './analysis-recalculation.processor.js';
import { AnalysisRegistry } from './analysis-registry.js';
import { FindingInputReader } from './finding-input-reader.js';
import { FindingWriter } from './finding-writer.service.js';
import { FindingsApiService } from './findings-api.service.js';
import { FindingsController } from './findings.controller.js';
import { FindingsDataRightsService } from './findings-data-rights.service.js';
import { IntelligenceMetrics } from './intelligence-metrics.service.js';
import { StaffIntelligenceController } from './staff-intelligence.controller.js';
import { FindingsComputeService } from './findings-compute.service.js';
import { FindingsReadService } from './findings-read.service.js';
import { ANALYSIS_RECALCULATION_QUEUE, FINDINGS_CLOCK } from './findings.constants.js';
import { RecalculationPublisher } from './recalculation.publisher.js';
import { RecalculationService } from './recalculation.service.js';
import { FindingEvidenceService } from './evidence/finding-evidence.service.js';

/**
 * Findings and evidence store (M7.1, INT-020, OPS-030). The analysis registry ships empty (plan D1): no
 * analysis exists until M7.2, so nothing here produces a finding in production yet. Everything in this
 * module is deterministic and has no dependency on an AI provider (INT-001, INT-040).
 */
@Module({
  imports: [BullModule.registerQueue({ name: ANALYSIS_RECALCULATION_QUEUE }), AccessControlModule, GovernanceModule, OutboxModule, StaffModule],
  controllers: [FindingsController, StaffIntelligenceController],
  providers: [
    AnalysisRegistry,
    FindingInputReader,
    FindingWriter,
    FindingsComputeService,
    FindingsReadService,
    FindingsApiService, FindingEvidenceService,
    FindingsDataRightsService,
    IntelligenceMetrics,
    RecalculationService,
    AnalysisRequestService,
    RecalculationPublisher,
    AnalysisRecalculationProcessor,
    { provide: FINDINGS_CLOCK, useValue: { now: () => new Date() } },
  ],
  exports: [FindingsApiService, AnalysisRegistry, AnalysisRequestService, FindingsComputeService, FindingsReadService, FindingsDataRightsService, IntelligenceMetrics, RecalculationService, FindingWriter, FindingInputReader],
})
export class FindingsModule {}
