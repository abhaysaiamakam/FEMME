import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { WrapController } from './wrap.controller.js';
import { WrapService } from './wrap.service.js';

/** "Your Year with FEMME". Read only; no table of its own. */
@Module({
  imports: [AuthenticationModule, FindingsModule],
  controllers: [WrapController],
  providers: [WrapService],
})
export class WrapModule {}
