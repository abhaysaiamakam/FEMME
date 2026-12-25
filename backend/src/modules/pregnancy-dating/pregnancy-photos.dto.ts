import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

import { RevisionRequestDto } from '../health-records/record-revision.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const trimmedOrNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value);

/** The form fields sent with a photograph (the file itself is the part named "file"). */
export class CreatePregnancyPhotoDto {
  /** YYYY-MM-DD: the day the photograph is of. */
  @IsString() @MaxLength(10) day!: string;
  @IsOptional() @Transform(trimmedOrNull) @ValidateIf(set) @IsString() @MaxLength(200) caption?: string | null;
}

/** A correction changes the day or the caption. A different picture is a new photograph. */
export class UpdatePregnancyPhotoDto extends RevisionRequestDto {
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string;
  /** null takes the caption away. */
  @IsOptional() @Transform(trimmedOrNull) @ValidateIf(set) @IsString() @MaxLength(200) caption?: string | null;
}
