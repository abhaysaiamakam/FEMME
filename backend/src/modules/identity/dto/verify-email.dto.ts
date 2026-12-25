
import { IsString, MaxLength, MinLength } from 'class-validator';

export class VerifyEmailDto {
  @IsString()
  @MinLength(40)
  @MaxLength(128)
  token!: string;
}
