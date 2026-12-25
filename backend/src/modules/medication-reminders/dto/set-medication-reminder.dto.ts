import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsISO8601, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class SetMedicationReminderDto {
  @IsBoolean()
  enabled!: boolean;

  /** Minutes before the scheduled time. */
  @IsInt()
  @Min(0)
  @Max(120)
  leadMinutes!: number;

  /** Planned but not sent while true. The medication itself is not changed. Left as it is when omitted. */
  @ValidateIf((dto: SetMedicationReminderDto) => dto.paused !== undefined)
  @IsBoolean()
  paused?: boolean;

  /** Record a reminder she does not answer as missed, marked as FEMME's and not confirmed. Left as it is when omitted. */
  @ValidateIf((dto: SetMedicationReminderDto) => dto.recordMissed !== undefined)
  @IsBoolean()
  recordMissed?: boolean;

  /** How long after the dose time before it is recorded; 4 unless she chooses. */
  @ValidateIf((dto: SetMedicationReminderDto) => dto.missedAfterHours !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  missedAfterHours?: number;
}

export class AnswerReminderDto {
  @IsIn(['TAKEN', 'SKIPPED'])
  status!: 'TAKEN' | 'SKIPPED';

  /** When she took it; now unless she says. Only with TAKEN. */
  @ValidateIf((dto: AnswerReminderDto) => dto.takenAt !== undefined)
  @IsISO8601({ strict: true })
  takenAt?: string;
}

export class SnoozeReminderDto {
  @IsIn([10, 30, 60])
  minutes!: number;
}

export class ReminderPreferencesDto {
  /** Hold every medication reminder. */
  @IsBoolean()
  pausedAll!: boolean;

  /** Let the email name the medicine and its time (NOT-018). */
  @IsBoolean()
  detailedEmail!: boolean;

  /** Let reminder email be sent during her quiet hours. */
  @IsBoolean()
  emailInQuietHours!: boolean;
}

export class ReminderHistoryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  cursor?: string;
}
