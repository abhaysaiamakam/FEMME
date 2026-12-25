import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AiOrchestratorModule } from '../ai-orchestrator/ai-orchestrator.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { AiLoggingModule } from '../ai-logging/ai-logging.module.js';
import { AiPlatformModule } from '../ai-platform/ai-platform.module.js';
import { AiSafetyModule } from '../ai-safety/ai-safety.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { AiAssistantController, AiFeedbackController, StaffAiFeedbackController } from './ai-assistant.controller.js';
import { AiFeedbackService } from './ai-feedback.service.js';
import { AiAssistantService } from './ai-assistant.service.js';
import { AnswerStreamService } from './answer-stream.js';
import { AiQuotaService } from './ai-quota.service.js';

/** The assistant (M13.4): the routes of a conversation with FEMME AI. It stores and links; the safety pipeline makes every answer. */
@Module({
  imports: [AuditModule, StaffModule, AuthenticationModule, AiOrchestratorModule, AiPlatformModule, AiSafetyModule, AiLoggingModule, HealthProfileModule],
  controllers: [AiAssistantController, AiFeedbackController, StaffAiFeedbackController],
  providers: [AiAssistantService, AiQuotaService, AiFeedbackService, AnswerStreamService],
  exports: [AiAssistantService, AnswerStreamService],
})
export class AiAssistantModule {}
