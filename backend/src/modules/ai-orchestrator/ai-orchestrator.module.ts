import { BehaviourModule } from '../behaviour/behaviour.module.js';
import { Module } from '@nestjs/common';

import { AiDocumentsModule } from '../ai-documents/ai-documents.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AiPlatformModule } from '../ai-platform/ai-platform.module.js';
import { CrossConditionModule } from '../cross-condition/cross-condition.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { PregnancyDatingModule } from '../pregnancy-dating/pregnancy-dating.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AiContextController } from './ai-context.controller.js';
import { AiContextAssembler } from './ai-context.service.js';
import { AI_CONTRIBUTORS } from './ai-contributor.js';
import { CyclePositionContributor, MemoryContributor, PregnancyDatingContributor, SeriesContributor } from './ai-contributors.js';
import { AttemptsJourneyContributor, BleedingJourneyContributor, LifeStageJourneyContributor, PmddJourneyContributor } from './ai-journey-contributors.js';
import { BleedingDaysModule } from '../bleeding-days/bleeding-days.module.js';
import { FertilityModule } from '../fertility/fertility.module.js';
import { LifeStageModule } from '../life-stage/life-stage.module.js';
import { PmddModule } from '../pmdd/pmdd.module.js';
import { DocumentObservationsContributor } from './ai-document-contributor.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { ConditionModulesModule } from '../condition-modules/condition-modules.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { HealthTimelineModule } from '../health-timeline/health-timeline.module.js';
import { PcosModule } from '../pcos/pcos.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { BehaviourContributor, ConditionDetailsContributor, FertilityJourneyContributor, LifestyleSummaryContributor, ModuleJourneyContributor, PregnancyToolsContributor, PregnancyTrackingContributor, TimelineJourneyContributor, WellnessJourneyContributor } from './ai-platform-contributors.js';
import { PostpartumModule } from '../postpartum/postpartum.module.js';
import { PregnancyToolsModule } from '../pregnancy-tools/pregnancy-tools.module.js';
import { LifestyleSummaryModule } from '../lifestyle-summary/lifestyle-summary.module.js';
import { ProactiveModule } from '../proactive/proactive.module.js';
import { ProactiveContributor } from './ai-proactive-contributor.js';
import { AiOrchestrator } from './ai-orchestrator.service.js';
import { AiTraceService } from './ai-trace.service.js';
import { AiFindingsContext } from './ai-findings-context.service.js';
import { AiRetrievalService } from './ai-retrieval.service.js';

/** FEMME AI's orchestration (M13.2): retrieval of her authorised records as facts. It never calls a model. */
@Module({
  imports: [PostpartumModule, PregnancyToolsModule, BehaviourModule, LifestyleSummaryModule, ProactiveModule, ConditionModulesModule, ExperienceModule, HealthProfileModule, HealthTimelineModule, PcosModule, WellbeingModule, AiDocumentsModule, AccessControlModule, AiPlatformModule, AuditModule, AuthenticationModule, ConsentModule, CrossConditionModule, FindingsModule, PregnancyDatingModule, BleedingDaysModule, FertilityModule, LifeStageModule, PmddModule],
  controllers: [AiContextController],
  providers: [
    AiRetrievalService,
    AiFindingsContext,
    MemoryContributor,
    PregnancyDatingContributor,
    SeriesContributor,
    CyclePositionContributor,
    DocumentObservationsContributor,
    PmddJourneyContributor,
    BleedingJourneyContributor,
    LifeStageJourneyContributor,
    AttemptsJourneyContributor,
    WellnessJourneyContributor,
    ModuleJourneyContributor,
    FertilityJourneyContributor,
    PregnancyToolsContributor,
    PregnancyTrackingContributor,
    BehaviourContributor,
    TimelineJourneyContributor,
    ConditionDetailsContributor,
    LifestyleSummaryContributor,
    ProactiveContributor,
    {
      provide: AI_CONTRIBUTORS,
      inject: [PregnancyDatingContributor, SeriesContributor, CyclePositionContributor, MemoryContributor, DocumentObservationsContributor, PmddJourneyContributor, BleedingJourneyContributor, LifeStageJourneyContributor, AttemptsJourneyContributor, WellnessJourneyContributor, ModuleJourneyContributor, FertilityJourneyContributor, PregnancyToolsContributor, PregnancyTrackingContributor, BehaviourContributor, TimelineJourneyContributor, ConditionDetailsContributor, LifestyleSummaryContributor, ProactiveContributor],
      useFactory: (...contributors: unknown[]) => contributors,
    },
    AiContextAssembler,
    AiTraceService,
    AiOrchestrator,
  ],
  exports: [AiRetrievalService, AiContextAssembler, AiOrchestrator],
})
export class AiOrchestratorModule {}
