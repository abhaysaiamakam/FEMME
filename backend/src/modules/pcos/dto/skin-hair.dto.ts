import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn } from 'class-validator';

import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { BODY_AREAS } from '../pcos-lists.js';

const AREAS = BODY_AREAS.terms.map((term) => term.code);

export class BodyAreasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsIn(AREAS, { each: true })
  areas!: string[];
}

export class UpdateBodyAreasDto extends RevisionRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsIn(AREAS, { each: true })
  areas!: string[];
}
