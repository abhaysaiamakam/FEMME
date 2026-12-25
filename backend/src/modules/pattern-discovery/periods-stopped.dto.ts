import { Matches } from 'class-validator';

export class PeriodsStoppedDto {
  /** The day of her last period, as near as she knows it. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'lastPeriodOn must be a date (YYYY-MM-DD)' })
  lastPeriodOn!: string;
}
