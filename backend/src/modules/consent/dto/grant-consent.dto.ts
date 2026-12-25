
import { IsBoolean, IsNotEmpty, IsString } from 'class-validator';

export class GrantConsentDto {
  @IsString()
  @IsNotEmpty()
  policyId!: string;

  // The client must explicitly confirm acceptance.
  @IsBoolean()
  accepted!: boolean;
}
