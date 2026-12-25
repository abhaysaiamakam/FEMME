import { Type } from 'class-transformer';
import { IsDefined, IsString, Matches, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

export class CreateJournalEntryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  @Matches(/\S/, { message: 'content must not be blank' })
  content!: string;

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

export class UpdateJournalEntryDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  @Matches(/\S/, { message: 'content must not be blank' })
  content?: string;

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
