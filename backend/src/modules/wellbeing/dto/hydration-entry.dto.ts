import { Transform, Type } from 'class-transformer';
import { IsDefined, IsNumber, IsOptional, IsPositive, IsString, Matches, Max, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

export class CreateHydrationEntryDto {
  /** An input bound, not a judgement: more than zero, at most 100 000 of the unit sent. */
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @IsPositive()
  @Max(100000)
  amount!: number;

  /** A volume unit the unit registry knows (for example mL, L or fl oz). */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit!: string;

  /** What she drank, in her words (optional). */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  drink?: string | null;

  /** A term of the `drink-kind` vocabulary she chose for that drink. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

  // Required unless `occurredOn` is sent: a time is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { occurredOn?: unknown }).occurredOn === undefined)
  @IsExactInstant()
  occurredAt?: string;

  /** The partial-date form of `occurredAt` (ADR-046): send one of the two. A stated UNKNOWN is allowed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;
}

export class UpdateHydrationEntryDto extends RevisionRequestDto {
  /** An input bound, not a judgement: more than zero, at most 100 000 of the unit sent. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @IsPositive()
  @Max(100000)
  amount?: number;

  /** A volume unit the unit registry knows (for example mL, L or fl oz). */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit?: string;

  /** What she drank, in her words (optional). */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  drink?: string | null;

  /** A term of the `drink-kind` vocabulary she chose for that drink. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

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
