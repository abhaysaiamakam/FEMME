import { IsEnum } from 'class-validator';

import { DocumentType } from '../../../generated/prisma/client.js';

export class AcceptTypeSuggestionDto {
  /** The suggested type she saw and is accepting. */
  @IsEnum(DocumentType)
  type!: DocumentType;
}
