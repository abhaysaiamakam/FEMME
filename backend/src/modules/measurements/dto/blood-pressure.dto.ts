import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsObject,
  Max,
  Min,
  ValidateIf, IsDefined, ValidateNested,
} from 'class-validator';
import { PartialDateInputDto } from '../../health-records/record-dates.js';

import { RevisionRequestDto } from '../../health-records/record-revision.js';

/** Units a blood-pressure pair may be recorded in (both components share it). */
export const BLOOD_PRESSURE_UNITS = ['mmHg'] as const;

const PRESSURE = {
  maxDecimalPlaces: 1,
  allowNaN: false,
  allowInfinity: false,
} as const;

/**
 * One blood-pressure reading: both components, one time, one unit
 * (ADR-044). Standalone systolic or diastolic values are not accepted.
 */
export class CreateBloodPressureDto {
  @IsNumber(PRESSURE)
  @Min(1)
  @Max(400)
  systolic!: number;

  @IsNumber(PRESSURE)
  @Min(1)
  @Max(400)
  diastolic!: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsIn(BLOOD_PRESSURE_UNITS)
  unit!: (typeof BLOOD_PRESSURE_UNITS)[number];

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

/**
 * Correction of a whole reading. `expectedRevision` is the pair revision
 * returned by the API (see `pairRevision`).
 */
export class UpdateBloodPressureDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber(PRESSURE)
  @Min(1)
  @Max(400)
  systolic?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber(PRESSURE)
  @Min(1)
  @Max(400)
  diastolic?: number;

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
