import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { CheckInFrequency, CheckInKind, TrackingKind } from '../../../generated/prisma/client.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CreateCheckInDto {
  @IsEnum(CheckInKind)
  kind!: CheckInKind;

  /** What a tracking reminder is for. Only with kind TRACKING. */
  @ValidateIf((dto: CreateCheckInDto) => dto.trackingKind !== undefined)
  @IsEnum(TrackingKind)
  trackingKind?: TrackingKind;

  /** One of her own conditions. Only with kind CONDITION. */
  @ValidateIf((dto: CreateCheckInDto) => dto.conditionId !== undefined)
  @IsString()
  @MaxLength(40)
  conditionId?: string;

  @IsEnum(CheckInFrequency)
  frequency!: CheckInFrequency;

  /** ISO weekdays, 1 Monday to 7 Sunday. Required for weekly, absent for daily. */
  @ValidateIf((dto: CreateCheckInDto) => dto.daysOfWeek !== undefined)
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  daysOfWeek?: number[];

  /** Local time, HH:MM. */
  @Matches(TIME)
  timeOfDay!: string;

  /** Her time zone, an IANA name. */
  @IsString()
  @MaxLength(64)
  timezone!: string;

  /** First day, YYYY-MM-DD; today in her time zone if omitted. */
  @ValidateIf((dto: CreateCheckInDto) => dto.startsOn !== undefined)
  @Matches(DAY)
  startsOn?: string;

  /** Last day, YYYY-MM-DD; none if omitted. */
  @ValidateIf((dto: CreateCheckInDto) => dto.endsOn !== undefined)
  @Matches(DAY)
  endsOn?: string;
}

/** What she may change. The kind and what it is about cannot change: she ends it and makes another. */
export class UpdateCheckInDto {
  /** The version she saw; refused if it has changed since. */
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ValidateIf((dto: UpdateCheckInDto) => dto.enabled !== undefined)
  @IsBoolean()
  enabled?: boolean;

  @ValidateIf((dto: UpdateCheckInDto) => dto.frequency !== undefined)
  @IsEnum(CheckInFrequency)
  frequency?: CheckInFrequency;

  @ValidateIf((dto: UpdateCheckInDto) => dto.daysOfWeek !== undefined)
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  daysOfWeek?: number[];

  @ValidateIf((dto: UpdateCheckInDto) => dto.timeOfDay !== undefined)
  @Matches(TIME)
  timeOfDay?: string;

  @ValidateIf((dto: UpdateCheckInDto) => dto.timezone !== undefined)
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ValidateIf((dto: UpdateCheckInDto) => dto.startsOn !== undefined)
  @Matches(DAY)
  startsOn?: string;

  /** A day, or null to remove the end. */
  @ValidateIf((dto: UpdateCheckInDto) => dto.endsOn !== undefined && dto.endsOn !== null)
  @Matches(DAY)
  endsOn?: string | null;
}

export class CheckInPreferencesDto {
  /** The gentle message after a long time without records. Only ever sent to someone with an active check-in. */
  @IsBoolean()
  inactivityPrompts!: boolean;

  /** A reminder after she finishes reviewing a document. */
  @IsBoolean()
  labFollowUpEnabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(14)
  labFollowUpDays!: number;
}
