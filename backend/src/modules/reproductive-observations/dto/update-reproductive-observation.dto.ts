import { Transform } from 'class-transformer';

import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import {
  ReproductiveMeasurementMethod,
  ReproductiveObservationValueCode,
  ReproductiveTemperatureUnit,
} from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const CALENDAR_DATE_REGEX =
  /^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const TIMEZONE_AWARE_TIMESTAMP_REGEX =
  /(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/i;

export class UpdateReproductiveObservationDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(CALENDAR_DATE_REGEX, {
    message: 'observedOn must use YYYY-MM-DD format',
  })
  @IsDateString({ strict: true })
  observedOn?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(TIMEZONE_AWARE_TIMESTAMP_REGEX, {
    message: 'observedAt must include a timezone offset or Z',
  })
  observedAt?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  cycleRecordId?: string | null;

  @IsOptional()
  @IsEnum(ReproductiveObservationValueCode)
  valueCode?: ReproductiveObservationValueCode | null;

  /** Which other fertility indicator this records: a term of the fertility-indicator vocabulary (FERTILITY_INDICATOR only). */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  indicatorCode?: string | null;

  @IsOptional()
  @IsNumber({
    maxDecimalPlaces: 4,
    allowNaN: false,
    allowInfinity: false,
  })
  @Min(0.0001)
  @Max(9999.9999)
  numericValue?: number | null;

  @IsOptional()
  @IsEnum(ReproductiveTemperatureUnit)
  temperatureUnit?: ReproductiveTemperatureUnit | null;

  @IsOptional()
  @IsEnum(ReproductiveMeasurementMethod)
  measurementMethod?: ReproductiveMeasurementMethod | null;

  @IsOptional()
  @IsObject()
  details?: Record<string, unknown> | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  notes?: string | null;
}
