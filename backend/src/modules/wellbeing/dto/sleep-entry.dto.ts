import { Type } from 'class-transformer';
import { IsDefined, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

import { SleepQuality } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

/** A night or nap. Besides its start it needs at least one of: an end, a duration, how she slept. */
export class CreateSleepEntryDto {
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

  @IsOptional()
  @IsExactInstant()
  endedAt?: string | null;

  /** The partial-date form of `endedAt`: send one of the two. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;

  /** Whole minutes. The upper limit (one week) is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  durationMinutes?: number | null;

  /** Her own word for how she slept; stored and shown, never interpreted. */
  @IsOptional()
  @IsEnum(SleepQuality)
  quality?: SleepQuality | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

export class UpdateSleepEntryDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsExactInstant()
  startedAt?: string;

  /** The partial-date form of `startedAt`: send one of the two. A start can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto;

  @IsOptional()
  @IsExactInstant()
  endedAt?: string | null;

  /** The partial-date form of `endedAt`: send one of the two. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;

  /** Whole minutes. The upper limit (one week) is an input bound, not a judgement. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  durationMinutes?: number | null;

  /** Her own word for how she slept; stored and shown, never interpreted. */
  @IsOptional()
  @IsEnum(SleepQuality)
  quality?: SleepQuality | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
