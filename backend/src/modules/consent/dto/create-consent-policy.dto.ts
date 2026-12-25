
import {
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ConsentType } from '../../../generated/prisma/client.js';

export class CreateConsentPolicyDto {
  @IsEnum(ConsentType)
  type!: ConsentType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  purposeKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  version!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  summary!: string;

  @IsString()
  @IsNotEmpty()
  policyText!: string;
}
