import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import {
  ActivityLevel,
  AlcoholUse,
  AllergyAssertion,
  AllergyAssessment,
  AllergyCategory,
  AllergyClinicalStatus,
  AllergySeverity,
  AssertionKind,
  ContraceptionMethod,
  DeliveryMode,
  DietPattern,
  PregnancyOutcome,
  PregnancyStatus,
  Relative,
  SleepQuality,
  SmokingStatus,
  StressLevel,
} from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

/**
 * Largest value a PostgreSQL `integer` column stores. A technical storage
 * bound (an oversized number is a 400, never a database error), not a
 * clinical limit (plan amendment 4).
 */
const INT4_MAX = 2_147_483_647;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const present = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const defined = (_object: unknown, value: unknown) => value !== undefined;

/** `{ value, precision }` for calendar fields (ADR-046); parsed and validated in the service. */
export class CalendarDateDto {
  @ValidateIf(present)
  @IsString()
  value!: string | null;

  @IsIn(['DAY', 'MONTH', 'YEAR', 'UNKNOWN'])
  precision!: 'DAY' | 'MONTH' | 'YEAR' | 'UNKNOWN';
}

const DateField = () => (target: object, key: string) => {
  ValidateIf(present)(target, key);
  ValidateNested()(target, key);
  Type(() => CalendarDateDto)(target, key);
};

// --- Reproductive history (single) ---------------------------------------
export class ReproductiveHistoryDto extends RevisionRequestDto {
  @ValidateIf(present) @IsInt() @Min(8) @Max(25) menarcheAgeYears?: number | null;
  @DateField() menarcheOn?: CalendarDateDto | null;
  /** How long her cycle usually is, as she says. Left out when she does not know. */
  @ValidateIf(present) @IsInt() @Min(15) @Max(90) usualCycleLengthDays?: number | null;
}

// --- Pregnancy ---------------------------------------------------------------
export class CreatePregnancyDto {
  @IsEnum(PregnancyStatus) status!: PregnancyStatus;
  @DateField() startedOn?: CalendarDateDto | null;
  @DateField() endedOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsInt() @Min(1) @Max(INT4_MAX) plurality?: number | null;
  @ValidateIf(present) @IsEnum(PregnancyOutcome) outcome?: PregnancyOutcome | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) outcomeDetail?: string | null;
  @ValidateIf(present) @IsInt() @Min(1) @Max(INT4_MAX) gestationWeeksAtEnd?: number | null;
  @ValidateIf(present) @IsEnum(DeliveryMode) deliveryMode?: DeliveryMode | null;
}
export class UpdatePregnancyDto extends RevisionRequestDto {
  @ValidateIf(defined) @IsEnum(PregnancyStatus) status?: PregnancyStatus;
  @DateField() startedOn?: CalendarDateDto | null;
  @DateField() endedOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsInt() @Min(1) @Max(INT4_MAX) plurality?: number | null;
  @ValidateIf(present) @IsEnum(PregnancyOutcome) outcome?: PregnancyOutcome | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) outcomeDetail?: string | null;
  @ValidateIf(present) @IsInt() @Min(1) @Max(INT4_MAX) gestationWeeksAtEnd?: number | null;
  @ValidateIf(present) @IsEnum(DeliveryMode) deliveryMode?: DeliveryMode | null;
}

// --- Contraception -------------------------------------------------------------
export class CreateContraceptionDto {
  @IsEnum(ContraceptionMethod) method!: ContraceptionMethod;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) methodDetail?: string | null;
  @ValidateNested() @Type(() => CalendarDateDto) startedOn!: CalendarDateDto;
  @IsBoolean() isCurrent!: boolean;
  @DateField() endedOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsString() @MaxLength(64) medicationId?: string | null;
}
export class UpdateContraceptionDto extends RevisionRequestDto {
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) methodDetail?: string | null;
  @ValidateIf(defined) @ValidateNested() @Type(() => CalendarDateDto) startedOn?: CalendarDateDto;
  @ValidateIf(defined) @IsBoolean() isCurrent?: boolean;
  @DateField() endedOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsString() @MaxLength(64) medicationId?: string | null;
}

// --- Allergy -------------------------------------------------------------------
export class CreateAllergyDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) substance!: string;
  @IsEnum(AllergyCategory) category!: AllergyCategory;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(500) reaction?: string | null;
  @ValidateIf(present) @IsEnum(AllergySeverity) severity?: AllergySeverity | null;
  @IsEnum(AllergyAssertion) assertion!: AllergyAssertion;
  @ValidateIf(defined) @IsEnum(AllergyClinicalStatus) clinicalStatus?: AllergyClinicalStatus;
  @DateField() onsetOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsString() @MaxLength(64) medicationId?: string | null;
}
export class UpdateAllergyDto extends RevisionRequestDto {
  @ValidateIf(defined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) substance?: string;
  @ValidateIf(defined) @IsEnum(AllergyCategory) category?: AllergyCategory;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(500) reaction?: string | null;
  @ValidateIf(present) @IsEnum(AllergySeverity) severity?: AllergySeverity | null;
  @ValidateIf(defined) @IsEnum(AllergyClinicalStatus) clinicalStatus?: AllergyClinicalStatus;
  @DateField() onsetOn?: CalendarDateDto | null;
  @ValidateIf(present) @IsString() @MaxLength(64) medicationId?: string | null;
}
/** Records an assessment (ADR-045): reported by her; never confers clinician verification. */
export class AllergyAssessmentDto {
  @IsEnum(AllergyAssessment) assessment!: AllergyAssessment;
  @ValidateNested() @Type(() => CalendarDateDto) assessedOn!: CalendarDateDto;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(500) note?: string | null;
  /** Clinical status after a CONFIRMED assessment (ignored for REFUTED). */
  @ValidateIf(defined) @IsEnum(AllergyClinicalStatus) clinicalStatus?: AllergyClinicalStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) expectedRevision?: number;
}

// --- Family history ------------------------------------------------------------
export class CreateFamilyHistoryDto {
  @IsEnum(Relative) relative!: Relative;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) relativeDetail?: string | null;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) conditionText!: string;
  @ValidateIf(present) @IsInt() @Min(0) @Max(INT4_MAX) onsetAgeYears?: number | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(500) notes?: string | null;
}
export class UpdateFamilyHistoryDto extends RevisionRequestDto {
  @ValidateIf(defined) @IsEnum(Relative) relative?: Relative;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) relativeDetail?: string | null;
  @ValidateIf(defined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) conditionText?: string;
  @ValidateIf(present) @IsInt() @Min(0) @Max(INT4_MAX) onsetAgeYears?: number | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(500) notes?: string | null;
}

// --- Lifestyle (single; every field optional) ------------------------------------
export class LifestyleDto extends RevisionRequestDto {
  @ValidateIf(present) @IsEnum(ActivityLevel) activityLevel?: ActivityLevel | null;
  @ValidateIf(present) @IsEnum(DietPattern) dietPattern?: DietPattern | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(200) dietDetail?: string | null;
  /** Typical sleep duration within one 24-hour day: 0–24 hours in half-hour steps (plan amendment 4). */
  @ValidateIf(present) @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(24) typicalSleepHours?: number | null;
  @ValidateIf(present) @IsEnum(SleepQuality) sleepQuality?: SleepQuality | null;
  @ValidateIf(present) @IsEnum(SmokingStatus) smokingStatus?: SmokingStatus | null;
  @ValidateIf(present) @IsEnum(AlcoholUse) alcoholUse?: AlcoholUse | null;
  @ValidateIf(present) @IsEnum(StressLevel) occupationStress?: StressLevel | null;
  @ValidateIf(present) @Transform(trim) @IsString() @MaxLength(300) occupationNote?: string | null;
}

// --- Goals ---------------------------------------------------------------------
export class CreateGoalDto {
  @IsString() goalKey!: string;
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) customText?: string | null;
}
export class UpdateGoalDto extends RevisionRequestDto {
  @ValidateIf(defined) @IsIn(['ACTIVE', 'ACHIEVED', 'ARCHIVED']) status?: 'ACTIVE' | 'ACHIEVED' | 'ARCHIVED';
  @ValidateIf(defined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) customText?: string;
}

// --- Section assertions ----------------------------------------------------------
export class SectionAssertionDto {
  @IsEnum(AssertionKind) kind!: AssertionKind;
}
