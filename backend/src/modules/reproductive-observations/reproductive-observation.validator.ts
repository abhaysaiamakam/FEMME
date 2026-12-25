import { findTerm } from '../vocabularies/vocabulary-registry.js';
import { BadRequestException } from '@nestjs/common';

import {
  ReproductiveObservationType,
  ReproductiveObservationValueCode,
  ReproductiveTemperatureUnit,
  ReproductiveMeasurementMethod,
} from '../../generated/prisma/client.js';

type ReproductiveObservationInput = {
  type: ReproductiveObservationType;
  valueCode?: ReproductiveObservationValueCode | null;
  numericValue?: number | string | { toNumber(): number } | null;
  temperatureUnit?: ReproductiveTemperatureUnit | null;
  measurementMethod?: ReproductiveMeasurementMethod | null;
  details?: unknown;
  notes?: string | null;
  indicatorCode?: string | null;
};

const CERVICAL_MUCUS_CODES = new Set<string>([
  ReproductiveObservationValueCode.DRY,
  ReproductiveObservationValueCode.STICKY,
  ReproductiveObservationValueCode.CREAMY,
  ReproductiveObservationValueCode.WATERY,
  ReproductiveObservationValueCode.EGG_WHITE,
]);

const OVULATION_TEST_CODES = new Set<string>([
  ReproductiveObservationValueCode.POSITIVE,
  ReproductiveObservationValueCode.NEGATIVE,
  ReproductiveObservationValueCode.INVALID,
  ReproductiveObservationValueCode.INCONCLUSIVE,
]);

const BLEEDING_CODES = new Set<string>([
  ReproductiveObservationValueCode.LIGHT,
  ReproductiveObservationValueCode.MODERATE,
  ReproductiveObservationValueCode.HEAVY,
]);

const FERTILITY_INDICATOR_CODES = new Set<string>([
  ReproductiveObservationValueCode.PRESENT,
  ReproductiveObservationValueCode.ABSENT,
  ReproductiveObservationValueCode.UNKNOWN,
]);

const CERVICAL_POSITION_CODES = new Set<string>([
  ReproductiveObservationValueCode.LOW,
  ReproductiveObservationValueCode.MEDIUM,
  ReproductiveObservationValueCode.HIGH,
]);

const CERVICAL_FIRMNESS_CODES = new Set<string>([
  ReproductiveObservationValueCode.SOFT,
  ReproductiveObservationValueCode.FIRM,
]);

const CERVICAL_OPENNESS_CODES = new Set<string>([
  ReproductiveObservationValueCode.OPEN,
  ReproductiveObservationValueCode.CLOSED,
]);

const CERVICAL_DETAIL_KEYS = new Set([
  'position',
  'firmness',
  'openness',
]);

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

export class ReproductiveObservationValidator {
  /**
   * Validate a new observation before persistence.
   */
  static assertCreatePayload(
    payload: ReproductiveObservationInput,
  ): void {
    this.assertCompleteObservation(payload);
  }

  /**
   * Validate the complete observation after merging an update
   * with its existing persisted values.
   *
   * This prevents partial updates from bypassing category rules.
   */
  static assertCompleteObservation(
    observation: ReproductiveObservationInput,
  ): void {
    this.validateIndicatorCode(observation);

    switch (observation.type) {
      case ReproductiveObservationType.BASAL_BODY_TEMPERATURE:
        this.validateBasalBodyTemperature(observation);
        return;

      case ReproductiveObservationType.CERVICAL_MUCUS:
        this.validateCervicalMucus(observation);
        return;

      case ReproductiveObservationType.CERVICAL_OBSERVATION:
        this.validateCervicalObservation(observation);
        return;

      case ReproductiveObservationType.OVULATION_TEST:
        this.validateOvulationTest(observation);
        return;

      case ReproductiveObservationType.SPOTTING:
      case ReproductiveObservationType.INTERMENSTRUAL_BLEEDING:
        this.validateBleedingObservation(observation);
        return;

      case ReproductiveObservationType.FERTILITY_INDICATOR:
        this.validateFertilityIndicator(observation);
        return;

      case ReproductiveObservationType.OTHER:
        this.validateOtherObservation(observation);
        return;

      default:
        throw new BadRequestException(
          'Unsupported reproductive observation type',
        );
    }
  }

  /** Which other indicator an observation records (M2.3): only a fertility indicator has one, and it must be a current term. */
  private static validateIndicatorCode(observation: ReproductiveObservationInput): void {
    if (!isPresent(observation.indicatorCode)) {
      return;
    }

    if (observation.type !== ReproductiveObservationType.FERTILITY_INDICATOR) {
      throw new BadRequestException(`indicatorCode is not supported for ${observation.type}`);
    }

    const term = findTerm('fertility-indicator', observation.indicatorCode as string);

    if (!term || term.status !== 'ACTIVE') {
      throw new BadRequestException(`"${observation.indicatorCode}" is not a current term of the fertility-indicator vocabulary`);
    }
  }

  private static validateBasalBodyTemperature(
    observation: ReproductiveObservationInput,
  ): void {
    if (!isPresent(observation.numericValue)) {
      throw new BadRequestException(
        'Basal body temperature requires numericValue',
      );
    }

    const rawNumericValue = observation.numericValue;

const numericValue =
  typeof rawNumericValue === 'object' &&
  rawNumericValue !== null &&
  'toNumber' in rawNumericValue &&
  typeof rawNumericValue.toNumber === 'function'
    ? rawNumericValue.toNumber()
    : Number(rawNumericValue);
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      throw new BadRequestException(
        'Basal body temperature must be a finite positive number',
      );
    }

    if (!isPresent(observation.temperatureUnit)) {
      throw new BadRequestException(
        'Basal body temperature requires temperatureUnit',
      );
    }

    if (!isPresent(observation.measurementMethod)) {
      throw new BadRequestException(
        'Basal body temperature requires measurementMethod',
      );
    }

    this.rejectFields(observation, [
      'valueCode',
      'details',
    ]);
  }

  private static validateCervicalMucus(
    observation: ReproductiveObservationInput,
  ): void {
    this.requireAllowedValueCode(
      observation.valueCode,
      CERVICAL_MUCUS_CODES,
      'Cervical mucus',
    );

    this.rejectFields(observation, [
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
      'details',
    ]);
  }

  private static validateCervicalObservation(
    observation: ReproductiveObservationInput,
  ): void {
    this.rejectFields(observation, [
      'valueCode',
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
    ]);

    if (!isPlainObject(observation.details)) {
      throw new BadRequestException(
        'Cervical observation requires a structured details object',
      );
    }

    const entries = Object.entries(observation.details);

    if (entries.length === 0) {
      throw new BadRequestException(
        'Cervical observation requires at least one detail',
      );
    }

    for (const [key, value] of entries) {
      if (!CERVICAL_DETAIL_KEYS.has(key)) {
        throw new BadRequestException(
          `Unsupported cervical observation detail: ${key}`,
        );
      }

      let allowedValues: Set<string>;

      switch (key) {
        case 'position':
          allowedValues = CERVICAL_POSITION_CODES;
          break;

        case 'firmness':
          allowedValues = CERVICAL_FIRMNESS_CODES;
          break;

        case 'openness':
          allowedValues = CERVICAL_OPENNESS_CODES;
          break;

        default:
          throw new BadRequestException(
            `Unsupported cervical observation detail: ${key}`,
          );
      }

      if (
        typeof value !== 'string' ||
        !allowedValues.has(value)
      ) {
        throw new BadRequestException(
          `Invalid value for cervical observation detail: ${key}`,
        );
      }
    }
  }

  private static validateOvulationTest(
    observation: ReproductiveObservationInput,
  ): void {
    this.requireAllowedValueCode(
      observation.valueCode,
      OVULATION_TEST_CODES,
      'Ovulation test',
    );

    this.rejectFields(observation, [
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
      'details',
    ]);
  }

  private static validateBleedingObservation(
    observation: ReproductiveObservationInput,
  ): void {
    this.requireAllowedValueCode(
      observation.valueCode,
      BLEEDING_CODES,
      'Bleeding observation',
    );

    this.rejectFields(observation, [
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
      'details',
    ]);
  }

  private static validateFertilityIndicator(
    observation: ReproductiveObservationInput,
  ): void {
    this.requireAllowedValueCode(
      observation.valueCode,
      FERTILITY_INDICATOR_CODES,
      'Fertility indicator',
    );

    this.rejectFields(observation, [
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
      'details',
    ]);
  }

  private static validateOtherObservation(
    observation: ReproductiveObservationInput,
  ): void {
    this.rejectFields(observation, [
      'valueCode',
      'numericValue',
      'temperatureUnit',
      'measurementMethod',
      'details',
    ]);

    if (
      typeof observation.notes !== 'string' ||
      observation.notes.trim().length === 0
    ) {
      throw new BadRequestException(
        'Other reproductive observations require meaningful notes',
      );
    }
  }

  private static requireAllowedValueCode(
    value: ReproductiveObservationValueCode | null | undefined,
    allowedValues: Set<string>,
    label: string,
  ): void {
    if (
      typeof value !== 'string' ||
      !allowedValues.has(value)
    ) {
      throw new BadRequestException(
        `${label} requires a valid category-specific valueCode`,
      );
    }
  }

  private static rejectFields(
    observation: ReproductiveObservationInput,
    fields: Array<keyof ReproductiveObservationInput>,
  ): void {
    for (const field of fields) {
      if (isPresent(observation[field])) {
        throw new BadRequestException(
          `${field} is not supported for ${observation.type}`,
        );
      }
    }
  }
}
