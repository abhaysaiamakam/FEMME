import { IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';

import { RevisionRequestDto } from '../health-records/record-revision.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** A milestone she notes in her pregnancy: her own short words and a day. */
export class CreatePregnancyMilestoneDto {
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(120) title!: string;
  /** YYYY-MM-DD */
  @IsString() @MaxLength(10) day!: string;
}

export class UpdatePregnancyMilestoneDto extends RevisionRequestDto {
  @ValidateIf(set) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(120) title?: string;
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string;
}
