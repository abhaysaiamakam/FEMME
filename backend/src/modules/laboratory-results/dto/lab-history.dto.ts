import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { LAB_PANELS } from '../../vocabularies/laboratory-tests.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

export class LabHistoryDto {
  @IsOptional()
  @Matches(CODE)
  testCode?: string;

  @IsOptional()
  @IsIn(Object.keys(LAB_PANELS))
  panel?: string;

  /** Part of the printed name or of the test's name. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  conditionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  documentId?: string;

  /** First day, YYYY-MM-DD, of the date a result is placed at (collected, else reported). */
  @IsOptional()
  @Matches(DAY)
  from?: string;

  @IsOptional()
  @Matches(DAY)
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Matches(/^\d{1,15}_[A-Za-z0-9]{1,40}$/)
  cursor?: string;
}

export class LinkConditionDto extends RevisionRequestDto {
  /** One of her own conditions, or null to unlink. */
  @ValidateIf((dto: LinkConditionDto) => dto.conditionId !== null)
  @IsString()
  @MaxLength(40)
  conditionId!: string | null;
}
