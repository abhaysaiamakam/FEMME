import { Type } from 'class-transformer';
import { IsDefined, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

import { StressLevel, WellbeingKind } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

export class CreateCheckInDto {
  @IsEnum(WellbeingKind)
  kind!: WellbeingKind;

  /** 1 to 5 for mood, energy and fatigue, in her own judgement; not used for stress. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number | null;

  /** For stress only: the three levels the profile also uses. */
  @IsOptional()
  @IsEnum(StressLevel)
  stressLevel?: StressLevel | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  // Required unless `occurredOn` is sent: a time is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { occurredOn?: unknown }).occurredOn === undefined)
  @IsExactInstant()
  occurredAt?: string;

  /** The partial-date form of `occurredAt` (ADR-046): send one of the two. A day or an exact time. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;
}

export class UpdateCheckInDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(WellbeingKind)
  kind?: WellbeingKind;

  /** 1 to 5 for mood, energy and fatigue, in her own judgement; not used for stress. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number | null;

  /** For stress only: the three levels the profile also uses. */
  @IsOptional()
  @IsEnum(StressLevel)
  stressLevel?: StressLevel | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsExactInstant()
  occurredAt?: string;

  /** The partial-date form of `occurredAt`: send one of the two. A time can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;
}
