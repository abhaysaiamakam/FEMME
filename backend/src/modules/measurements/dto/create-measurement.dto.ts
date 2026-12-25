
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf, IsDefined, ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { MeasurementType } from '../../../generated/prisma/client.js';

export class CreateMeasurementDto {
  @IsEnum(MeasurementType)
  type!: MeasurementType;

  @IsNumber({
    maxDecimalPlaces: 4,
    allowNaN: false,
    allowInfinity: false,
  })
  @Min(0.0001)
  @Max(99999999.9999)
  value!: number;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit!: string;

  // Required unless `measuredOn` is sent: a time is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { measuredOn?: unknown }).measuredOn === undefined)
  @IsDateString()
  measuredAt?: string;

  /** The partial-date form of `measuredAt` (M2.8, ADR-046): send one of the two. A stated UNKNOWN is allowed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  measuredOn?: PartialDateInputDto;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsObject()
  metadata?: Record<string, unknown> | null;
}
