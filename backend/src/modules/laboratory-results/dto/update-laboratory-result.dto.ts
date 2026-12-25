import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Patient correction of a confirmed laboratory result (HDF-006, refinement F).
 * Only the result's own values can change: provenance, verification, owner,
 * document links and extraction metadata are not accepted (the global
 * whitelist rejects unknown fields) and the database refuses them.
 */
export class UpdateLaboratoryResultDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  testName?: string;

  /** The value as reported (number or text such as "<5" or "positive"). */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  value?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  unit?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  referenceRange?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  collectedAt?: string | null;

  /** The partial-date form of `collectedAt` (M2.8, ADR-046): send one of the two; null clears the date. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  collectedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  reportedAt?: string | null;

  /** The partial-date form of `reportedAt` (M2.8, ADR-046): send one of the two; null clears the date. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  reportedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  laboratoryName?: string | null;
}
