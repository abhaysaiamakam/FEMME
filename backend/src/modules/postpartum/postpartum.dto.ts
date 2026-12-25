import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { FeedingKind, FeedingSide, FeedingUnit } from '../../generated/prisma/client.js';

const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** One feed. Breast feeds may carry a side and minutes; expressed milk and formula carry an amount and the unit she used. */
export class CreateFeedingEntryDto {
  @IsEnum(FeedingKind) kind!: FeedingKind;
  /** YYYY-MM-DD, her own day. */
  @IsString() @MaxLength(10) day!: string;
  /** HH:MM */
  @IsOptional() @IsString() @MaxLength(5) startTime?: string;
  @IsOptional() @IsEnum(FeedingSide) side?: FeedingSide;
  @IsOptional() @IsInt() @Min(1) @Max(240) durationMinutes?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.1) @Max(2000) amount?: number;
  @IsOptional() @IsEnum(FeedingUnit) amountUnit?: FeedingUnit;
  /** Hers, never inferred: a hard, red or painful breast, a fever, a baby who will not feed or seems unwell. Always leads to guidance. */
  @IsOptional() @IsBoolean() concern?: boolean;
  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(300) note?: string;
}
