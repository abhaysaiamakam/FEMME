
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  IsDefined,
  ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { SymptomSeverity } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

export class UpdateSymptomEntryDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  /**
   * A term she chose from the vocabulary (GET /health/vocabularies/:key). The text above is kept as she wrote it; without a
   * term, only an exact whole-text match to a term maps (M2.3). null drops a chosen term.
   */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsEnum(SymptomSeverity)
  severity?: SymptomSeverity | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bodyLocation?: string | null;

  /** Pain as she rates it, 0 to 10 (0 no pain, 10 worst imaginable). Stored and shown, never interpreted. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  painScore?: number | null;

  /** Where it hurts, from the `pain-location` vocabulary. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  painLocations?: string[] | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString()
  startedAt?: string;

  /** The partial-date form of `startedAt` (M2.8, ADR-046): send one of the two. A start can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto;

  @IsOptional()
  @IsDateString()
  endedAt?: string | null;

  /** The partial-date form of `endedAt` (M2.8, ADR-046): send one of the two. Null means not ended. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  conditionId?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsObject()
  associatedFactors?: Record<string, unknown> | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  impact?: string | null;
}
