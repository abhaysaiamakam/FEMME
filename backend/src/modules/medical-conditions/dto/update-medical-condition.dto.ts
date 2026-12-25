import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ConditionStatus } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

export class UpdateMedicalConditionDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  /**
   * A term she chose from the vocabulary (GET /health/vocabularies/:key). The text above is kept as she wrote it; without a
   * term, only an exact whole-text match to a term maps (M2.3). null drops a chosen term.
   */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  termCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(ConditionStatus)
  status?: ConditionStatus;


  /**
   * Diagnosis and resolution dates (plan §3.1, §4.3): either the partial-date
   * object (`diagnosedOn`, `resolvedOn`) or the legacy instant (`diagnosedAt`,
   * `resolvedAt`, with an offset or Z, recorded as DATETIME). null clears.
   */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(40)
  diagnosedAt?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  diagnosedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(40)
  resolvedAt?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  resolvedOn?: PartialDateInputDto | null;

  /** Optional request zone for the legacy instants (plan §4.2a). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}