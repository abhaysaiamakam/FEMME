
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { MedicationDoseStatus } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateMedicationDoseDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(MedicationDoseStatus)
  status?: MedicationDoseStatus;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  takenAt?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  /** The dose she reports having taken (MED-020): an exact positive decimal and a registry unit; only for a TAKEN dose. */
  @IsOptional()
  reportedDoseAmount?: string | number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  reportedDoseUnit?: string | null;
}
