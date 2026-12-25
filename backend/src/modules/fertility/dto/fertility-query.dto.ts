import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

import { ReproductiveObservationType } from '../../../generated/prisma/client.js';

/** Sections of the view, each read from the records she already has (FER-004, FER-018). */
export const FERTILITY_SECTIONS = ['periods', 'observations', 'sleep', 'activity', 'food', 'check-ins', 'medications'] as const;
export type FertilitySection = (typeof FERTILITY_SECTIONS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class FertilityRangeDto {
  @IsOptional() @Matches(DAY) from?: string;
  @IsOptional() @Matches(DAY) to?: string;
}

export class FertilityPageDto extends FertilityRangeDto {
  /** Without a section the answer is the overview. */
  @IsOptional() @IsIn(FERTILITY_SECTIONS) section?: FertilitySection;
  @IsOptional() @IsString() @MaxLength(512) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean() undated?: boolean;
}

export class FertilityHistoryDto extends FertilityRangeDto {
  @IsIn(Object.values(ReproductiveObservationType)) type!: ReproductiveObservationType;
}
