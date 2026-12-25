import { MeasurementType } from '../../generated/prisma/client.js';

/**
 * The quantity kind and the registry units each typed measurement accepts (M2.3, D3). These are exactly the units the
 * service accepted before the registry (no unit is added by M2.3); `OTHER` has no kind and takes any unit text, which is
 * read against the registry and flagged when unknown.
 */
export const MEASUREMENT_UNIT_RULES: Readonly<Record<MeasurementType, { kind: string; codes: readonly string[] } | null>> = {
  WEIGHT: { kind: 'MASS', codes: ['kg', 'g', '[lb_av]'] },
  HEIGHT: { kind: 'LENGTH', codes: ['cm', 'm', '[in_i]'] },
  BLOOD_PRESSURE_SYSTOLIC: { kind: 'PRESSURE', codes: ['mm[Hg]'] },
  BLOOD_PRESSURE_DIASTOLIC: { kind: 'PRESSURE', codes: ['mm[Hg]'] },
  BODY_TEMPERATURE: { kind: 'TEMPERATURE', codes: ['Cel', '[degF]'] },
  BLOOD_GLUCOSE: { kind: 'GLUCOSE_CONCENTRATION', codes: ['mg/dL', 'mmol/L'] },
  HEART_RATE: { kind: 'RATE_PER_MINUTE', codes: ['/min'] },
  OTHER: null,
};
