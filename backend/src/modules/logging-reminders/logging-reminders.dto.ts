import { IsString, Matches, MaxLength } from 'class-validator';

export class TurnOnReminderDto {
  @IsString()
  @MaxLength(64)
  findingId!: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  timeOfDay!: string;
}
