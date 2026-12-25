import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

import { DocumentTagKind } from '../../../../generated/prisma/client.js';
import { DOCUMENT_LIFE_STAGES, MAX_TAG_LABEL, type DocumentLifeStage } from '../document-tag.constants.js';

/** No control, format, surrogate or unassigned characters: nothing invisible in a label. */
const VISIBLE_TEXT = /^[^\p{C}\p{Zl}\p{Zp}]+$/u;

const tidy = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : value);

/** Send the one value the kind calls for: `conditionId`, `lifeStage` or `label`. Messages never repeat what was sent. */
export class AddDocumentTagDto {
  @IsEnum(DocumentTagKind)
  kind!: DocumentTagKind;

  /** CONDITION: one of her recorded conditions. */
  @ValidateIf((dto: AddDocumentTagDto) => dto.kind === 'CONDITION' || dto.conditionId !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  conditionId?: string;

  /** LIFE_STAGE. */
  @ValidateIf((dto: AddDocumentTagDto) => dto.kind === 'LIFE_STAGE' || dto.lifeStage !== undefined)
  @IsIn(DOCUMENT_LIFE_STAGES)
  lifeStage?: DocumentLifeStage;

  /** PROVIDER or CUSTOM: her own words. */
  @ValidateIf((dto: AddDocumentTagDto) => dto.kind === 'PROVIDER' || dto.kind === 'CUSTOM' || dto.label !== undefined)
  @Transform(tidy)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TAG_LABEL)
  @Matches(VISIBLE_TEXT, { message: 'label must be visible text' })
  label?: string;
}

/** Her new words for a provider or custom tag; the same rules as when adding one. */
export class RenameDocumentTagDto {
  @Transform(tidy)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TAG_LABEL)
  @Matches(VISIBLE_TEXT, { message: 'label must be visible text' })
  label!: string;
}
