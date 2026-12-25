import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, MaxLength, Min } from 'class-validator';

import { DUPLICATE_TYPES, type DuplicateType } from '../duplicate-rules.js';

export class ListDuplicatesDto {
  @IsIn(DUPLICATE_TYPES)
  type!: DuplicateType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  /** Record ids only: nothing she wrote ever appears in an address. */
  @IsOptional()
  @MaxLength(200)
  @Matches(/^[A-Za-z0-9_-]+~[A-Za-z0-9_-]+$/)
  cursor?: string;
}
