
import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import { ConsentType } from '../../../generated/prisma/client.js';

export class CheckConsentDto {
  @IsEnum(ConsentType)
  type!: ConsentType;

  @IsString()
  @IsNotEmpty()
  purposeKey!: string;
}

