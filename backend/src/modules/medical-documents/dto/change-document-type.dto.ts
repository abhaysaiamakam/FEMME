import { IsEnum } from 'class-validator';

import { DocumentType } from '../../../generated/prisma/client.js';

export class ChangeDocumentTypeDto {
  /** What the document is to be. */
  @IsEnum(DocumentType)
  type!: DocumentType;

  /** The type she saw when she chose; refused if the document has another by now. */
  @IsEnum(DocumentType)
  expectedType!: DocumentType;
}
