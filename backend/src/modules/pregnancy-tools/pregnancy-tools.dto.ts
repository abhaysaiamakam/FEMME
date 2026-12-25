import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

import { AppointmentKind, AppointmentStatus, PlanItemKind } from '../../generated/prisma/client.js';
import { RevisionRequestDto } from '../health-records/record-revision.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export class CreateAppointmentDto {
  @IsEnum(AppointmentKind) kind!: AppointmentKind;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(120) title!: string;
  /** YYYY-MM-DD */
  @IsString() @MaxLength(10) day!: string;
  /** HH:MM, local to the place. */
  @IsOptional() @IsString() @MaxLength(5) startTime?: string;
  @IsOptional() @IsString() @MaxLength(160) place?: string;
  @IsOptional() @IsString() @MaxLength(120) clinicianName?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Present for an antenatal visit; it must be one of her pregnancies. */
  @IsOptional() @IsString() @MaxLength(40) pregnancyId?: string;
}

export class UpdateAppointmentDto extends RevisionRequestDto {
  @ValidateIf(set) @IsEnum(AppointmentStatus) status?: AppointmentStatus;
  @ValidateIf(set) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(120) title?: string;
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string;
  @ValidateIf(set) @IsString() @MaxLength(5) startTime?: string;
  @ValidateIf(set) @IsString() @MaxLength(160) place?: string;
  @ValidateIf(set) @IsString() @MaxLength(120) clinicianName?: string;
  @ValidateIf(set) @IsString() @MaxLength(500) note?: string;
}

export const validTime = (value: string): boolean => TIME.test(value);

/** A finished counting session: the screen holds the live count and posts it once; she deletes and adds again to correct it. */
export class CreateMovementSessionDto {
  /** ISO instant */
  @IsString() @MaxLength(40) startedAt!: string;
  @IsString() @MaxLength(40) endedAt!: string;
  @IsInt() @Min(0) @Max(1000) movements!: number;
  /** Hers, never inferred from the count. */
  @IsOptional() @IsBoolean() worried?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/** A timed contraction: start and end, posted once it is over. */
export class CreateContractionDto {
  @IsString() @MaxLength(40) startedAt!: string;
  @IsString() @MaxLength(40) endedAt!: string;
}

export class CreatePlanItemDto {
  @IsEnum(PlanItemKind) kind!: PlanItemKind;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(60) section!: string;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(300) text!: string;
}

export class UpdatePlanItemDto extends RevisionRequestDto {
  @ValidateIf(set) @IsBoolean() done?: boolean;
  @ValidateIf(set) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(300) text?: string;
  @ValidateIf(set) @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(60) section?: string;
}
