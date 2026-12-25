
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  IsDefined,
  ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { SymptomSeverity } from '../../../generated/prisma/client.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateMedicationReactionDto {
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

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

  // Required unless `startedOn` is sent: a start is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { startedOn?: unknown }).startedOn === undefined)
  @IsDateString()
  startedAt?: string;

  /** The partial-date form of `startedAt` (M2.8, ADR-046): send one of the two. A stated UNKNOWN is allowed. */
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
}
