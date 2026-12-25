import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDefined, IsEnum, IsIn, IsObject, IsOptional, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';

import { DailyImpact, PainMedicineResponse } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { PAIN_FEELS } from '../pain-lists.js';

/** What a pain was like. Every part is optional; yes, no or (null) not said. */
export class PainDetailsDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsIn(PAIN_FEELS.terms.map((term) => term.code), { each: true })
  feels?: string[];

  @IsOptional()
  @IsEnum(DailyImpact)
  dailyImpact?: DailyImpact | null;

  /** The next three are the most private answers here: only she can read them (D3). */
  @IsOptional()
  @IsBoolean()
  duringSex?: boolean | null;

  @IsOptional()
  @IsBoolean()
  openingBowels?: boolean | null;

  @IsOptional()
  @IsBoolean()
  passingUrine?: boolean | null;
}

export class AddPainDetailDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PainDetailsDto)
  details?: PainDetailsDto;
}

export class UpdatePainDetailDto extends RevisionRequestDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => PainDetailsDto)
  details!: PainDetailsDto;
}

export class LinkPainMedicineDto {
  @IsString()
  @MaxLength(64)
  doseLogId!: string;

  @IsOptional()
  @IsEnum(PainMedicineResponse)
  response?: PainMedicineResponse | null;
}

export class UpdatePainMedicineDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== null)
  @IsEnum(PainMedicineResponse)
  response!: PainMedicineResponse | null;
}
