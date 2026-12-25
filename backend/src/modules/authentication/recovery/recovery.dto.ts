import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

import { SecondFactorDto } from '../mfa/mfa.dto.js';

export class PasswordResetRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

/** code / recoveryCode are required only for MFA-enrolled accounts. */
export class PasswordResetConfirmDto extends SecondFactorDto {
  @IsString()
  @MinLength(40)
  @MaxLength(128)
  token!: string;

  // Same policy as registration (RegisterDto).
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  newPassword!: string;
}
