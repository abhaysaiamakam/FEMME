import { Module } from '@nestjs/common';

import { AiAssistantModule } from '../ai-assistant/ai-assistant.module.js';
import { AiSafetyModule } from '../ai-safety/ai-safety.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { resolveSpeechEngine } from './speech-engine.js';
import { SPEECH_ENGINE, VoiceService } from './voice.service.js';
import { VoiceTurnService } from './voice-turn.service.js';
import { VoiceController } from './voice.controller.js';

/** Voice input (S1). The engine is chosen by configuration and is **disabled** unless set; voice never bypasses a text safeguard. */
@Module({
  imports: [AuditModule, AuthenticationModule, ConsentModule, AiSafetyModule, AiAssistantModule],
  controllers: [VoiceController],
  providers: [{ provide: SPEECH_ENGINE, useFactory: () => resolveSpeechEngine().engine }, VoiceService, VoiceTurnService],
  exports: [VoiceService],
})
export class VoiceModule {}
