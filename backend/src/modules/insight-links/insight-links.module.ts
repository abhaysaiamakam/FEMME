import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { CrossConditionModule } from '../cross-condition/cross-condition.module.js';
import { LinkRefreshController } from './link-refresh.controller.js';

/** Her own "look for links" request. No table; the calculation and its consent checks are the cross-condition module's. */
@Module({ imports: [AuthenticationModule, CrossConditionModule], controllers: [LinkRefreshController] })
export class InsightLinksModule {}
