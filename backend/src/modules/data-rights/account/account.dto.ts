import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

import { SecondFactorDto } from '../../authentication/mfa/mfa.dto.js';

export class ReactivationRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

/** code / recoveryCode are required only for accounts with a second factor. */
export class ReactivationConfirmDto extends SecondFactorDto {
  @IsString()
  @MinLength(40)
  @MaxLength(128)
  token!: string;
}
