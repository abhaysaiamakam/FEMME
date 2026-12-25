import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

import { ID_PATTERN, KEY_PATTERN } from './findings.constants.js';

/** Query of `GET /health/findings`. Everything is optional; unknown filters are rejected by the global validation pipe. */
export class ListFindingsQueryDto {
  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  analysisKey?: string;

  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  findingType?: string;

  @IsOptional()
  @IsIn(['CURRENT', 'STALE', 'SUPERSEDED'])
  status?: 'CURRENT' | 'STALE' | 'SUPERSEDED';

  /** Superseded findings are listed only when asked for (plan §4). */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  includeSuperseded?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  take?: number;
}

/** `GET /health/findings/:id/evidence`: the records come 500 at a time. */
export class EvidenceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(ID_PATTERN)
  after?: string;
}
