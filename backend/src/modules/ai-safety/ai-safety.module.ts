import { Module } from '@nestjs/common';

import { AiOrchestratorModule } from '../ai-orchestrator/ai-orchestrator.module.js';
import { AiPlatformModule } from '../ai-platform/ai-platform.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { AiAnswerPipeline } from './ai-answer-pipeline.service.js';
import { AiEducationService } from './ai-education.service.js';
import { AiLanguagePackService } from './ai-language-pack.service.js';
import { AiInputScreenService } from './ai-input-screen.service.js';
import { AiSafetyMetrics } from './ai-safety-metrics.service.js';
import { StaffAiSafetyController } from './ai-safety.controller.js';

/**
 * The safety layer of FEMME AI (M13.3): the input screen, the prompt, the output guard, the model-free fallback and the pipeline that
 * joins them. **There is no route for a woman**: the assistant that exposes the pipeline is M13.4. The only route is staff's safety counts.
 */
@Module({
  imports: [AiOrchestratorModule, AiPlatformModule, GovernanceModule, SafetyModule, StaffModule],
  controllers: [StaffAiSafetyController],
  providers: [AiLanguagePackService, AiInputScreenService, AiEducationService, AiSafetyMetrics, AiAnswerPipeline],
  exports: [AiInputScreenService, AiAnswerPipeline, AiLanguagePackService],
})
export class AiSafetyModule {}
