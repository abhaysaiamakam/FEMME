import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { DemoController } from './demo.controller.js';

@Module({ imports: [AuthenticationModule], controllers: [DemoController] })
export class DemoModule {}
