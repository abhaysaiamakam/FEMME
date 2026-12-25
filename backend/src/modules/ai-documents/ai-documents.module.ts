import { Module } from '@nestjs/common';

import { AiDocumentReader } from './ai-document-reader.service.js';

/** FEMME AI's reading of the values extracted from her uploaded reports (M13.4 D15): one reader, structured values only. */
@Module({ providers: [AiDocumentReader], exports: [AiDocumentReader] })
export class AiDocumentsModule {}
