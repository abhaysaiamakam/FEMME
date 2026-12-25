import { IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class LinkInteractionDto {
  /** The appointment, procedure or hospital admission of hers this document belongs to; null removes the link. */
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  healthEventId!: string | null;
}
