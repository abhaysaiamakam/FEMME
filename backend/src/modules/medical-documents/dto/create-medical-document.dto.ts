import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import {
  DocumentType,
} from '../../../generated/prisma/client.js';
import { DATE_PRECISIONS, type DatePrecision } from '../../health-records/partial-date.js';

/** A partial date sent as multipart fields: an UNKNOWN date simply has no value field. */
export class MultipartDocumentDateDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  value!: string | null;

  @IsIn(DATE_PRECISIONS)
  precision!: DatePrecision;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}

export class CreateMedicalDocumentDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEnum(DocumentType)
  type!: DocumentType;

  @IsOptional()
  @IsDateString()
  documentDate?: string;

  /**
   * The partial-date form of `documentDate` (M2.8, ADR-046). In a multipart upload send `documentOn[precision]` and, unless
   * the precision is UNKNOWN, `documentOn[value]`.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => MultipartDocumentDateDto)
  documentOn?: MultipartDocumentDateDto;
}
