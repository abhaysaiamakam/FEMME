import { IsString, Matches, ValidateIf } from 'class-validator';

import { RevisionRequestDto } from '../../health-records/record-revision.js';

/** Her choice of test for a result (M5.5, D4): a code of the laboratory vocabulary, or null for none of them. */
export class ChooseLaboratoryTestDto extends RevisionRequestDto {
  @ValidateIf((dto: ChooseLaboratoryTestDto) => dto.code !== null)
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  code!: string | null;
}
