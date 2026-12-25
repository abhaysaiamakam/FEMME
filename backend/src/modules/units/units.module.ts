import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { UnitsController } from './units.controller.js';

@Module({ imports: [AuthenticationModule], controllers: [UnitsController] })
export class UnitsModule {}
