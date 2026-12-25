import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { ContentClass, EvidenceRating, EvidenceSourceStatus, EvidenceSourceType } from '../../generated/prisma/client.js';
import { ReasonDto } from '../staff/staff.dto.js';
import { HEALTH_DOMAIN_KEYS, SPECIALTY_KEYS } from './governed-lists.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY = /^[a-z][a-z0-9-]{0,95}$/;

/** A reviewer's assessment of a source (GOV-021). All fields are required together. */
export class AssessmentDto {
  @IsEnum(EvidenceRating) reliability!: EvidenceRating;
  @IsEnum(EvidenceRating) relevance!: EvidenceRating;
  @IsString() @MinLength(1) @MaxLength(2000) applicability!: string;
  @Matches(DATE) nextAssessmentDue!: string;
}

export class CreateEvidenceSourceDto extends ReasonDto {
  @IsEnum(EvidenceSourceType) type!: EvidenceSourceType;
  @IsString() @MinLength(1) @MaxLength(300) title!: string;
  @IsString() @MinLength(1) @MaxLength(200) publisher!: string;
  @IsOptional() @IsString() @MaxLength(100) edition?: string;
  @IsOptional() @IsString() @MaxLength(500) reference?: string;
  @IsInt() @Min(1800) @Max(2200) publicationYear!: number;
  @IsOptional() @Matches(DATE) publishedOn?: string;
  @IsOptional() @ValidateNested() @Type(() => AssessmentDto) assessment?: AssessmentDto;
}

export class UpdateEvidenceSourceDto extends ReasonDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(300) title?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) publisher?: string;
  @IsOptional() @IsString() @MaxLength(100) edition?: string;
  @IsOptional() @IsString() @MaxLength(500) reference?: string;
  @IsOptional() @Matches(DATE) publishedOn?: string;
  /** Reassessment: replaces the whole assessment. */
  @IsOptional() @ValidateNested() @Type(() => AssessmentDto) assessment?: AssessmentDto;
}

/** A page of a governance list (TD-70). The next page's cursor is returned in `X-Next-Cursor`. */
export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @Matches(ID) cursor?: string;
}

export class EvidenceSourceQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(EvidenceSourceStatus) status?: EvidenceSourceStatus;
  @IsOptional() @IsEnum(EvidenceSourceType) type?: EvidenceSourceType;
}

export class CreateContentDto extends ReasonDto {
  @Matches(KEY) key!: string;
  @IsEnum(ContentClass) contentClass!: ContentClass;
  @IsOptional() @Matches(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/) @MaxLength(8) language?: string;
  @IsIn(HEALTH_DOMAIN_KEYS) healthDomain!: string;
  @IsIn(SPECIALTY_KEYS) specialty!: string;
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(50000) body!: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(50) @Matches(ID, { each: true }) evidenceSourceIds?: string[];
}

export class NewVersionDto extends ReasonDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(50000) body!: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(50) @Matches(ID, { each: true }) evidenceSourceIds?: string[];
}

/** Edit a DRAFT: title, body and the full list of cited sources. */
export class EditDraftDto extends NewVersionDto {}

const trimmed = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A reviewer's comment. It is kept with the review and never changes the text. No patient data. */
export class CommentContentDto extends ReasonDto {
  @trimmed @IsString() @MinLength(1) @MaxLength(2000) comment!: string;
}

export class RequestContentChangesDto extends CommentContentDto {
  /** The round the reviewer read (the version's `reviewRound`). */
  @IsInt() @Min(1) reviewRound!: number;
}

export class ApproveContentDto extends ReasonDto {
  @IsInt() @Min(1) reviewRound!: number;
  @Matches(DATE) nextReviewDueOn!: string;
  @IsOptional() @trimmed @IsString() @MinLength(1) @MaxLength(2000) comment?: string;
  /** The language the reviewer read the text in (M13.7 D4): required to approve text in a language other than English, and it must be the text's own language. */
  @IsOptional() @Matches(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/) languageRead?: string;
}

export class RuleReferenceDto {
  @Matches(KEY) key!: string;
  @IsInt() @Min(1) @Max(100000) version!: number;
}

/** The rules a draft relies on: the whole list, replacing what was there. */
export class CiteRulesDto extends ReasonDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RuleReferenceDto) rules!: RuleReferenceDto[];
}

export class RecordGovernanceReviewDto extends ReasonDto {
  @Matches(DATE) reviewedOn!: string;
  @Matches(DATE) nextDueOn!: string;
  /** What was reviewed and decided. No patient data. */
  @trimmed @IsString() @MinLength(10) @MaxLength(4000) summary!: string;
}

export class ContentQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(HEALTH_DOMAIN_KEYS) healthDomain?: string;
  @IsOptional() @IsEnum(ContentClass) contentClass?: ContentClass;
}
