import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

import { DUPLICATE_TYPES, type DuplicateType } from '../duplicate-rules.js';

export const DUPLICATE_CHOICES = ['KEEP_BOTH', 'SAME_THING', 'DISCARD_IMPORT'] as const;

/** Nothing about where a record came from is accepted: that is only ever read from the stored record. */
export class CreateDuplicateDecisionDto {
  @IsIn(DUPLICATE_TYPES)
  type!: DuplicateType;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  @Matches(/^[A-Za-z0-9_-]+$/, { each: true })
  recordIds!: string[];

  @IsIn(DUPLICATE_CHOICES)
  choice!: (typeof DUPLICATE_CHOICES)[number];

  /** The record that counts. Required for "same thing" and "discard the import"; never chosen for her. */
  @ValidateIf((dto: CreateDuplicateDecisionDto) => dto.choice !== 'KEEP_BOTH' || dto.keptId !== undefined)
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  keptId?: string;
}
