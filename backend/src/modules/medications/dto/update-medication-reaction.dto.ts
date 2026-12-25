
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsNotEmpty,
  MaxLength,
  MinLength,
  ValidateIf,
  IsDefined,
  ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { SymptomSeverity } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateMedicationReactionDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsEnum(SymptomSeverity)
  severity?: SymptomSeverity | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  symptomEntryId?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
@IsNotEmpty()
@IsDateString()
startedAt?: string;

  /** The partial-date form of `startedAt` (M2.8, ADR-046): send one of the two. A start can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  endedAt?: string | null;

  /** The partial-date form of `endedAt` (M2.8, ADR-046): send one of the two. Null means not ended. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;
}
