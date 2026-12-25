import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, MaxLength, Min } from 'class-validator';

import { DUPLICATE_TYPES, type DuplicateType } from '../duplicate-rules.js';

export class ListDuplicateDecisionsDto {
  @IsIn(DUPLICATE_TYPES)
  type!: DuplicateType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  cursor?: string;
}
