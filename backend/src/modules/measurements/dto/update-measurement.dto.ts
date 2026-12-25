
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsObject,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf, IsDefined, ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { MeasurementType } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

export class UpdateMeasurementDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(MeasurementType)
  type?: MeasurementType;

  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({
    maxDecimalPlaces: 4,
    allowNaN: false,
    allowInfinity: false,
  })
  @Min(0.0001)
  @Max(99999999.9999)
  value?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString()
  measuredAt?: string;

  /** The partial-date form of `measuredAt` (M2.8, ADR-046): send one of the two. A time can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  measuredOn?: PartialDateInputDto;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsObject()
  metadata?: Record<string, unknown> | null;
}
