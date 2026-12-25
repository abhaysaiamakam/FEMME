import { IsIn, IsInt, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { PregnancyDatingBasis } from '../../generated/prisma/client.js';
import { RevisionRequestDto } from '../health-records/record-revision.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;

/** A basis she gives for dating her pregnancy. Nothing infers one. */
export class CreatePregnancyDatingDto {
  @IsIn(Object.values(PregnancyDatingBasis)) basis!: PregnancyDatingBasis;
  /** YYYY-MM-DD: the first day of her last period, the day of the scan, the day of the transfer, or the due date she was given. */
  @IsString() @MaxLength(10) basisDate!: string;
  /** Ultrasound: the age the scan gave, in days. IVF transfer: the age of the embryo in days. Otherwise absent. */
  @ValidateIf(set) @IsInt() @Min(0) @Max(400) ageDays?: number | null;
}

/** A correction changes the date or the age. A different kind of basis is a new entry. */
export class UpdatePregnancyDatingDto extends RevisionRequestDto {
  @ValidateIf(set) @IsString() @MaxLength(10) basisDate?: string;
  @ValidateIf(set) @IsInt() @Min(0) @Max(400) ageDays?: number | null;
}
