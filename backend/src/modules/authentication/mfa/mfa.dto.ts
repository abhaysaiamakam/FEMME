import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** A TOTP code or a recovery code; services require exactly one. */
export class SecondFactorDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code must be a 6-digit code' })
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(16)
  recoveryCode?: string;
}

export class MfaSetupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class MfaConfirmDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code must be a 6-digit code' })
  code!: string;
}

export class MfaDisableDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class MfaChallengeDto extends SecondFactorDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'mfaToken is invalid' })
  mfaToken!: string;
}

/** Rejects a body carrying neither or both factors. */
export function exactlyOneFactor(dto: SecondFactorDto): boolean {
  return (dto.code === undefined) !== (dto.recoveryCode === undefined);
}
