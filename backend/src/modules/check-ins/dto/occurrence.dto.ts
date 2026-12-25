import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

import { StressLevel, WellbeingKind } from '../../../generated/prisma/client.js';

/**
 * Her answer. For a wellbeing check-in: what she is rating and the rating (1 to 5, or the stress level), and an optional
 * note. For any other kind the body is empty: answering only says she did it, and logging goes through its own route.
 */
export class AnswerOccurrenceDto {
  @IsOptional()
  @IsEnum(WellbeingKind)
  kind?: WellbeingKind;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsOptional()
  @IsEnum(StressLevel)
  stressLevel?: StressLevel;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class LaterDto {
  /** Put it off for this many hours. */
  @IsInt()
  @Min(1)
  @Max(24)
  hours!: number;
}

export class OccurrenceHistoryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,15}_[A-Za-z0-9]{1,40}$/)
  cursor?: string;
}
