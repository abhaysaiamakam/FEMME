import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Min, ValidateIf, ValidateNested } from 'class-validator';

import {
  ExplanationDetail,
  GlucoseUnit,
  HeightUnit,
  InteractionMode,
  NotificationCategory,
  NotificationChannel,
  TemperatureUnit,
  WeightUnit,
} from '../../../generated/prisma/client.js';

const nullable = (_object: unknown, value: unknown) => value !== undefined && value !== null;

/** Partial update of her preferences (ADR-049). Stored only; nothing is converted or sent. */
export class UpdatePreferencesDto {
  /** The version she last saw (0 when none is stored yet); 409 when stale. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion?: number;

  @IsOptional()
  @IsString()
  timeZone?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @ValidateIf(nullable)
  @IsEnum(WeightUnit)
  weightUnit?: WeightUnit | null;

  @ValidateIf(nullable)
  @IsEnum(HeightUnit)
  heightUnit?: HeightUnit | null;

  @ValidateIf(nullable)
  @IsEnum(TemperatureUnit)
  temperatureUnit?: TemperatureUnit | null;

  @ValidateIf(nullable)
  @IsEnum(GlucoseUnit)
  glucoseUnit?: GlucoseUnit | null;

  @ValidateIf(nullable)
  @IsEnum(InteractionMode)
  interactionMode?: InteractionMode | null;

  @ValidateIf(nullable)
  @IsEnum(ExplanationDetail)
  explanationDetail?: ExplanationDetail | null;
}

export class NotificationSettingDto {
  @IsEnum(NotificationCategory)
  category!: NotificationCategory;

  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;

  @IsBoolean()
  enabled!: boolean;
}

export class UpdateNotificationPreferencesDto {
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => NotificationSettingDto)
  settings!: NotificationSettingDto[];
}

export class ReviewLegacyDataDto {
  @IsEnum({ REVIEWED: 'REVIEWED', DISMISSED: 'DISMISSED' })
  reviewState!: 'REVIEWED' | 'DISMISSED';
}
