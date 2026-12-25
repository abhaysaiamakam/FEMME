import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { BleedingIntensity } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

/** One day and how heavy it was. There is deliberately no field for pads, tampons, cups or volume (DD-013). */
export class CreateBleedingDayDto {
  /** YYYY-MM-DD */
  @IsString()
  @MaxLength(10)
  day!: string;

  @IsEnum(BleedingIntensity)
  intensity!: BleedingIntensity;
}

export class UpdateBleedingDayDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(10)
  day?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(BleedingIntensity)
  intensity?: BleedingIntensity;
}

export class ListBleedingDaysDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  /** The day of the last entry of the previous page. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  before?: string;
}
