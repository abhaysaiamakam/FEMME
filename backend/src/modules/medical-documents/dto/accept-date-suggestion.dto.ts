import { IsIn, Matches } from 'class-validator';

export class AcceptDateSuggestionDto {
  /** Which printed date she is accepting. */
  @IsIn(['COLLECTED', 'REPORTED'])
  kind!: 'COLLECTED' | 'REPORTED';

  /** The calendar day she chose: the suggested one, or one of the two readings of an ambiguous printed date. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
}
