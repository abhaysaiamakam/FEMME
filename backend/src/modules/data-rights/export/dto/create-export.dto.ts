import { OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsObject, IsOptional, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';

import { ListHealthTimelineDto } from '../../../health-timeline/dto/list-health-timeline.dto.js';

export const EXPORT_SCOPES = ['ALL', 'TIMELINE', 'MEDICATIONS'] as const;

/** The timeline's own filters, without its paging. */
export class ExportTimelineFiltersDto extends OmitType(ListHealthTimelineDto, ['limit', 'cursor'] as const) {}

export class ConfirmIdentityDto {
  /** Needed when she has no second factor (D24). Never stored or logged. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}

export class CreateExportDto extends ConfirmIdentityDto {
  @IsIn(EXPORT_SCOPES)
  scope!: (typeof EXPORT_SCOPES)[number];

  /** For a timeline export only: the same filters the timeline takes (not its paging). */
  @ValidateIf((dto: CreateExportDto) => dto.filters !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ExportTimelineFiltersDto)
  filters?: ExportTimelineFiltersDto;
}
