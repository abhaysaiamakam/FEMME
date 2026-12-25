import { Transform, Type } from 'class-transformer';
import { IsDefined, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import { ActivityEffort } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

export class CreateActivityEntryDto {
  /** What she did, in her words. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  /** A term of the `activity-kind` vocabulary she chose. Without one, only an exact whole-text match maps. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

  // Required unless `startedOn` is sent: a start is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { startedOn?: unknown }).startedOn === undefined)
  @IsExactInstant()
  startedAt?: string;

  /** The partial-date form of `startedAt` (ADR-046): send one of the two. A stated UNKNOWN is allowed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto;

  /** Whole minutes. The upper limit (one week) is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  durationMinutes?: number | null;

  /** Steps. The upper limit is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  steps?: number | null;

  /** Her own word for how hard it felt; stored and shown, never interpreted. */
  @IsOptional()
  @IsEnum(ActivityEffort)
  effort?: ActivityEffort | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

export class UpdateActivityEntryDto extends RevisionRequestDto {
  /** What she did, in her words. */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  /** A term of the `activity-kind` vocabulary she chose. Without one, only an exact whole-text match maps. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsExactInstant()
  startedAt?: string;

  /** The partial-date form of `startedAt`: send one of the two. A start can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto;

  /** Steps. The upper limit is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  steps?: number | null;

  /** Whole minutes. The upper limit (one week) is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  durationMinutes?: number | null;

  /** Her own word for how hard it felt; stored and shown, never interpreted. */
  @IsOptional()
  @IsEnum(ActivityEffort)
  effort?: ActivityEffort | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
