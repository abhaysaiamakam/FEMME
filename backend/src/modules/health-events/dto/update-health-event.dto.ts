
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { HealthEventCategory, HealthEventType } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

export class UpdateHealthEventDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(HealthEventType)
  type?: HealthEventType;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  /** Who she saw, in her words: appointment, procedure or hospital admission only (M2.5). */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  clinicianName?: string | null;

  /** Where, in her words: the same three event types. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  facilityName?: string | null;

  /**
   * When it happened (plan §4.3): either `occurredOn` (a partial date: DATETIME,
   * DAY, MONTH, YEAR or UNKNOWN) or the legacy `occurredAt` (an instant with an
   * offset or Z, recorded as DATETIME). Exactly one is required.
   */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  occurredAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;

  /** Optional request zone for `occurredAt` (plan §4.2a). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;

  /** Optional end: HOSPITAL_ADMISSION and TREATMENT only (plan §3.1). */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;

  /** Optional category (OD-1); a categorised event needs HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH to read. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsEnum(HealthEventCategory)
  category?: HealthEventCategory | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  conditionId?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  metadata?: Record<string, unknown>;
}
