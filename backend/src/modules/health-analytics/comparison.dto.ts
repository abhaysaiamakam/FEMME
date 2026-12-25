import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

import { MeasurementType } from '../../generated/prisma/client.js';
import { METRICS, type Metric } from './metric-definitions.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class MetricChoiceDto {
  @IsIn(METRICS)
  metric!: Metric;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]{1,64}$/)
  symptom?: string;

  @IsOptional()
  @IsIn(Object.values(MeasurementType))
  type?: MeasurementType;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  unit?: string;
}

export class SeriesQueryDto extends MetricChoiceDto {
  @Matches(DAY)
  from!: string;

  @Matches(DAY)
  to!: string;
}

export class ComparisonQueryDto extends MetricChoiceDto {
  @Matches(DAY)
  firstFrom!: string;

  @Matches(DAY)
  firstTo!: string;

  @Matches(DAY)
  secondFrom!: string;

  @Matches(DAY)
  secondTo!: string;
}
