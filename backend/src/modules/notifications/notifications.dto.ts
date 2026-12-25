import { Type } from 'class-transformer';
import { IsBoolean, IsISO8601, IsInt, IsOptional, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export class QuietHoursDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @Matches(TIME) start?: string;
  @IsOptional() @Matches(TIME) end?: string;
}

export class UpdateNotificationSettingsDto {
  @IsOptional() @ValidateNested() @Type(() => QuietHoursDto) quietHours?: QuietHoursDto;
  @IsOptional() @IsInt() @Min(1) @Max(50) dailyLimit?: number;
  @IsOptional() @IsInt() @Min(0) expectedVersion?: number;
}

export class CategoryControlDto {
  @IsOptional() @IsBoolean() paused?: boolean;
  /** A time with its zone, or null to end the snooze. */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/)
  snoozedUntil?: string | null;
}

export class NotificationListDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @Matches(ID) cursor?: string;
}
