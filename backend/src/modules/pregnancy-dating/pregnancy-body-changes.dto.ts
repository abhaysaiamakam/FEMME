import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

import { PregnancyBodyChangeCategory } from '../../generated/prisma/client.js';
import { RevisionRequestDto } from '../health-records/record-revision.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const CATEGORIES = Object.values(PregnancyBodyChangeCategory);

/** How her body is changing, in her own words. The categories are a draft list, not a clinical one. */
export class CreatePregnancyBodyChangeDto {
  /** YYYY-MM-DD */
  @IsString() @MaxLength(10) day!: string;
  @IsIn(CATEGORIES) category!: PregnancyBodyChangeCategory;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(500) note!: string;
}

export class UpdatePregnancyBodyChangeDto extends RevisionRequestDto {
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string;
  @ValidateIf(set) @IsIn(CATEGORIES) category?: PregnancyBodyChangeCategory;
  @ValidateIf(set) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(500) note?: string;
}
