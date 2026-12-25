import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { VocabulariesController } from './vocabularies.controller.js';

@Module({ imports: [AuthenticationModule], controllers: [VocabulariesController] })
export class VocabulariesModule {}
