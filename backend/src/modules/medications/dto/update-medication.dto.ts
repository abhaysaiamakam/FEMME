
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { MedicationStatus } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

import { PartialDateInputDto } from '../../health-records/record-dates.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateMedicationDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(180)
  brandName?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(180)
  activeIngredient?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  formulation?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  strength?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  dosage?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(50)
  dosageUnit?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  frequency?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  route?: string | null;

  /**
   * The structured dose (M2.3): an exact positive decimal and a unit from the registry (GET /health/units). Send it
   * instead of the legacy `dosage` and `dosageUnit` text, which are then written by the server from these.
   */
  @IsOptional()
  doseAmount?: string | number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  doseUnit?: string | null;

  /** A current term of the `route` vocabulary; the legacy `route` text is derived from it. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  routeCode?: string | null;

  /** A current term of the `dosage-form` vocabulary. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  formCode?: string | null;

  /** Why she takes it, in her own words (MED-006); the owner-verified `conditionId` can be given as well. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  reasonText?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(4000)
  instructions?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(180)
  prescribedBy?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  prescribedAt?: string | null;

  /** The partial-date form of `prescribedAt` (M2.8, ADR-046): send one of the two; null clears the date. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  prescribedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  conditionId?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  prescriptionDocumentId?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  startedAt?: string | null;

  /** The partial-date form of `startedAt` (M2.8, ADR-046): send one of the two; null clears the date. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  startedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDateString()
  endedAt?: string | null;

  /** The partial-date form of `endedAt` (M2.8, ADR-046): send one of the two; null clears the date. */
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  endedOn?: PartialDateInputDto | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(MedicationStatus)
  status?: MedicationStatus;
}
