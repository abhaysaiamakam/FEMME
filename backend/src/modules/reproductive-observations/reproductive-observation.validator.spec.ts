import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import {
  ReproductiveMeasurementMethod,
  ReproductiveObservationType,
  ReproductiveObservationValueCode,
  ReproductiveTemperatureUnit,
} from '../../generated/prisma/client.js';

import { ReproductiveObservationValidator } from './reproductive-observation.validator.js';

describe('ReproductiveObservationValidator', () => {

  const base = {
    observedOn: '2026-11-24',
  };

  describe('BASAL_BODY_TEMPERATURE', () => {
    it('accepts a valid temperature observation', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
          numericValue: 36.5,
          temperatureUnit: ReproductiveTemperatureUnit.CELSIUS,
          measurementMethod: ReproductiveMeasurementMethod.ORAL,
        }),
      ).not.toThrow();
    });

    it('rejects a missing temperature value', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
          temperatureUnit: ReproductiveTemperatureUnit.CELSIUS,
          measurementMethod: ReproductiveMeasurementMethod.ORAL,
        }),
      ).toThrow(BadRequestException);
    });

    it('rejects a missing temperature unit', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
          numericValue: 36.5,
          measurementMethod: ReproductiveMeasurementMethod.ORAL,
        }),
      ).toThrow(BadRequestException);
    });

    it('rejects irrelevant value codes', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
          numericValue: 36.5,
          temperatureUnit: ReproductiveTemperatureUnit.CELSIUS,
          measurementMethod: ReproductiveMeasurementMethod.ORAL,
          valueCode: ReproductiveObservationValueCode.HIGH,
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('CERVICAL_MUCUS', () => {
    it.each([
      ReproductiveObservationValueCode.DRY,
      ReproductiveObservationValueCode.STICKY,
      ReproductiveObservationValueCode.CREAMY,
      ReproductiveObservationValueCode.WATERY,
      ReproductiveObservationValueCode.EGG_WHITE,
    ])('accepts mucus code %s', (valueCode) => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_MUCUS,
          valueCode,
        }),
      ).not.toThrow();
    });

    it('rejects a missing mucus code', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_MUCUS,
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('CERVICAL_OBSERVATION', () => {
    it('accepts a valid structured observation', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_OBSERVATION,
          details: {
            position: 'HIGH',
            firmness: 'SOFT',
            openness: 'OPEN',
          },
        }),
      ).not.toThrow();
    });

    it('accepts a partial structured observation', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_OBSERVATION,
          details: {
            firmness: 'FIRM',
          },
        }),
      ).not.toThrow();
    });

    it('rejects invalid structured values', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_OBSERVATION,
          details: {
            position: 'VERY_HIGH',
          },
        }),
      ).toThrow(BadRequestException);
    });

    it('rejects an empty details object', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_OBSERVATION,
          details: {},
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('OVULATION_TEST', () => {
    it.each([
      ReproductiveObservationValueCode.POSITIVE,
      ReproductiveObservationValueCode.NEGATIVE,
      ReproductiveObservationValueCode.INVALID,
      ReproductiveObservationValueCode.INCONCLUSIVE,
    ])('accepts ovulation result %s', (valueCode) => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.OVULATION_TEST,
          valueCode,
        }),
      ).not.toThrow();
    });

    it('rejects a missing test result', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.OVULATION_TEST,
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('SPOTTING and INTERMENSTRUAL_BLEEDING', () => {
    const bleedingTypes = [
      ReproductiveObservationType.SPOTTING,
      ReproductiveObservationType.INTERMENSTRUAL_BLEEDING,
    ];

    const intensityCodes = [
      ReproductiveObservationValueCode.LIGHT,
      ReproductiveObservationValueCode.MODERATE,
      ReproductiveObservationValueCode.HEAVY,
    ];

    it.each(bleedingTypes)(
      'accepts valid intensity codes for %s',
      (type) => {
        for (const valueCode of intensityCodes) {
          expect(() =>
            ReproductiveObservationValidator.assertCompleteObservation({
              ...base,
              type,
              valueCode,
            }),
          ).not.toThrow();
        }
      },
    );

    it.each(bleedingTypes)(
      'rejects missing intensity for %s',
      (type) => {
        expect(() =>
          ReproductiveObservationValidator.assertCompleteObservation({
            ...base,
            type,
          }),
        ).toThrow(BadRequestException);
      },
    );
  });

  describe('FERTILITY_INDICATOR', () => {
    it.each([
      ReproductiveObservationValueCode.PRESENT,
      ReproductiveObservationValueCode.ABSENT,
      ReproductiveObservationValueCode.UNKNOWN,
    ])('accepts fertility indicator %s', (valueCode) => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.FERTILITY_INDICATOR,
          valueCode,
        }),
      ).not.toThrow();
    });
  });

  describe('OTHER', () => {
    it('accepts a custom observation with notes', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.OTHER,
          notes: 'User recorded a custom reproductive health observation.',
        }),
      ).not.toThrow();
    });

    it('rejects a custom observation without notes', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.OTHER,
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('cross-category validation', () => {
    it('rejects fields that do not belong to the observation category', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: ReproductiveObservationType.CERVICAL_MUCUS,
          valueCode: ReproductiveObservationValueCode.WATERY,
          numericValue: 36.5,
        }),
      ).toThrow(BadRequestException);
    });

    it('rejects unsupported observation types', () => {
      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation({
          ...base,
          type: 'UNSUPPORTED_TYPE' as ReproductiveObservationType,
        }),
      ).toThrow(BadRequestException);
    });

    it('validates the complete merged observation after an update', () => {
      const existingObservation = {
        ...base,
        type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
        numericValue: 36.5,
        temperatureUnit: ReproductiveTemperatureUnit.CELSIUS,
        measurementMethod: ReproductiveMeasurementMethod.ORAL,
      };

      const updatedObservation = {
        ...existingObservation,
        numericValue: 37.1,
      };

      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation(updatedObservation),
      ).not.toThrow();
    });

    it('rejects an invalid merged observation after an update', () => {
      const existingObservation = {
        ...base,
        type: ReproductiveObservationType.BASAL_BODY_TEMPERATURE,
        numericValue: 36.5,
        temperatureUnit: ReproductiveTemperatureUnit.CELSIUS,
        measurementMethod: ReproductiveMeasurementMethod.ORAL,
      };

      const updatedObservation = {
        ...existingObservation,
        temperatureUnit: null,
      };

      expect(() =>
        ReproductiveObservationValidator.assertCompleteObservation(updatedObservation),
      ).toThrow(BadRequestException);
    });
  });
});
