import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

import { RevisionRequestDto } from '../../health-records/record-revision.js';

/**
 * Identity section of the profile (M1.5). Timezone and language moved to the
 * preferences API (ADR-049); provenance and revision fields are set by the
 * server. Unknown fields are refused by the global whitelist.
 */
export class UpsertHealthProfileDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName?: string | null;

  /** Civil birth date `YYYY-MM-DD` (past, from 1900); validated in the service. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  dateOfBirth?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  countryCode?: string | null;
}
