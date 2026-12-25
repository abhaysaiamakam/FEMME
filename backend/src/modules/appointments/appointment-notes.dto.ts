import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

import { AppointmentNoteKind } from '../../generated/prisma/client.js';
import { RevisionRequestDto } from '../health-records/record-revision.js';

const present = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** One line of hers about a visit: a question, what was said, what to do next, or a medicine change she was told about. */
export class CreateAppointmentNoteDto {
  @IsEnum(AppointmentNoteKind) kind!: AppointmentNoteKind;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(500) text!: string;
}

export class UpdateAppointmentNoteDto extends RevisionRequestDto {
  @ValidateIf(present) @IsBoolean() done?: boolean;
  @ValidateIf(present) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(500) text?: string;
}
