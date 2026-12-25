import type { ModuleKey } from './module-registry.js';

/**
 * Journey catalogue v1 (M1.6, plan §3.2, decisions D1, D7, D11, D12).
 *
 * A journey is an entry point she chooses. AVAILABLE journeys can be
 * INTERESTED or ENABLED; ENABLED switches on their modules. PLANNED
 * journeys are INTERESTED only: they never enable a module, offer intake
 * steps, activate unavailable functionality or create health records (D1).
 *
 * Intake steps are optional. Each names the existing API that records the
 * fact; onboarding stores no health fact itself. The one write onboarding
 * initiates is the condition step (D12), which requires an explicit status
 * and calls the existing conditions service.
 *
 * Wording describes her intentions only (owner-reviewed, as TD-52;
 * re-reviewed in M3.2). No clinical content. A change to v1 needs a new
 * catalogue version.
 */
export const JOURNEY_CATALOGUE_VERSION = 'v1';

export type JourneyAvailability = 'AVAILABLE' | 'PLANNED';

export interface IntakeStep {
  /** Stable key: `<journey>.<step>`. */
  key: string;
  title: string;
  /** The route that records the fact (method and path). */
  route: string;
  /** Only the fields this step asks for. */
  fields: readonly string[];
  /** How progress is derived: the record table whose rows show the step is done. */
  doneWhenRecordsIn: string;
}

export interface JourneyDefinition {
  key: string;
  title: string;
  availability: JourneyAvailability;
  /** Modules an ENABLED journey switches on (none for PLANNED journeys). */
  enables: readonly ModuleKey[];
  /** Planned modules this journey will lead to when they ship. */
  plannedModules: readonly ModuleKey[];
  steps: readonly IntakeStep[];
}

export const JOURNEYS = {
  'cycle-tracking': {
    key: 'cycle-tracking',
    title: 'Track my cycle',
    availability: 'AVAILABLE',
    enables: ['cycle-tracking'],
    plannedModules: [],
    steps: [
      { key: 'cycle-tracking.period', title: 'Add a period', route: 'POST /health/cycles', fields: ['periodStart'], doneWhenRecordsIn: 'CycleRecord' },
    ],
  },
  pregnancy: {
    key: 'pregnancy',
    title: 'Follow my pregnancy',
    availability: 'AVAILABLE',
    enables: ['profile'],
    plannedModules: ['pregnancy-journey'],
    steps: [
      { key: 'pregnancy.record', title: 'Record my pregnancy', route: 'POST /health/profile/me/pregnancies', fields: ['status'], doneWhenRecordsIn: 'Pregnancy' },
    ],
  },
  'records-only': {
    key: 'records-only',
    title: 'Keep my health records',
    availability: 'AVAILABLE',
    enables: ['health-records', 'documents'],
    plannedModules: [],
    steps: [
      { key: 'records-only.condition', title: 'Add a condition', route: 'POST /onboarding/me/steps/condition', fields: ['name', 'status'], doneWhenRecordsIn: 'MedicalCondition' },
      { key: 'records-only.medication', title: 'Add a medication', route: 'POST /health/medications', fields: ['name'], doneWhenRecordsIn: 'Medication' },
      { key: 'records-only.document', title: 'Upload a document', route: 'POST /health/documents', fields: ['type', 'file'], doneWhenRecordsIn: 'MedicalDocument' },
    ],
  },
  fertility: { key: 'fertility', title: 'Plan or try for a pregnancy', availability: 'PLANNED', enables: [], plannedModules: ['fertility'], steps: [] },
  pcos: { key: 'pcos', title: 'Understand and manage PCOS', availability: 'PLANNED', enables: [], plannedModules: ['pcos'], steps: [] },
  migraine: { key: 'migraine', title: 'Understand and manage migraine', availability: 'PLANNED', enables: [], plannedModules: ['migraine'], steps: [] },
  menopause: { key: 'menopause', title: 'Navigate perimenopause and menopause', availability: 'PLANNED', enables: [], plannedModules: ['menopause'], steps: [] },
} as const satisfies Record<string, JourneyDefinition>;

export type JourneyKey = keyof typeof JOURNEYS;
export const JOURNEY_LIST: readonly JourneyDefinition[] = Object.values(JOURNEYS);
export const STEP_LIST: readonly IntakeStep[] = JOURNEY_LIST.flatMap((journey) => journey.steps);

export function isJourneyKey(value: unknown): value is JourneyKey {
  return typeof value === 'string' && Object.hasOwn(JOURNEYS, value);
}

export function findStep(key: string): IntakeStep | undefined {
  return STEP_LIST.find((step) => step.key === key);
}
