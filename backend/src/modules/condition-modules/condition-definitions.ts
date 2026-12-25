import { MeasurementType, WellbeingKind } from '../../generated/prisma/client.js';
import { MODULES, type ModuleKey } from '../onboarding/module-registry.js';
import { findTerm } from '../vocabularies/vocabulary-registry.js';

/**
 * The contract every condition module fills in (M10.2, CND-GEN-001). A module owns no store: it names what to show from
 * her shared records (CND-GEN-002). The journal is not a section and cannot be named.
 */
export const MODULE_SECTIONS = [
  'conditions', 'symptoms', 'medications', 'laboratory', 'measurements', 'events',
  'periods', 'bleeding', 'sleep', 'activity', 'check-ins', 'food', 'hydration',
] as const;
export type ModuleSection = (typeof MODULE_SECTIONS)[number];

/** Record kinds a module shows whole, when it asks for them. */
export const WHOLE_KINDS = ['periods', 'bleeding', 'sleep', 'activity', 'food', 'hydration'] as const;
export type WholeKind = (typeof WHOLE_KINDS)[number];

/** What she linked to the condition is always shown. */
const LINKABLE: readonly ModuleSection[] = ['conditions', 'symptoms', 'medications', 'laboratory', 'events'];

export interface ConditionDefinition {
  key: ModuleKey;
  version: number;
  /** `condition-module` vocabulary codes: which of her condition records are this condition. */
  conditionCodes: readonly string[];
  symptomCodes: readonly string[];
  measurementTypes: readonly MeasurementType[];
  labTestCodes: readonly string[];
  checkInKinds: readonly WellbeingKind[];
  kinds: readonly WholeKind[];
  reportSections: readonly ModuleSection[];
  /** Governed content keys the module will show once published and approved. Nothing is served from them yet. */
  contentSlots: readonly string[];
  /** The governance pack that must be approved before release (GOV-040). */
  packKey: string;
  /** Ask her to switch the module on when she records this condition (M10.4, D2). Never switches anything on. */
  offerOnCondition?: boolean;
  /** Released only while a help resource is verified (M10.8, D3), and every answer carries the safety notice. */
  requiresHelpResource?: boolean;
}

export function sectionsOf(definition: ConditionDefinition): ModuleSection[] {
  return MODULE_SECTIONS.filter(
    (section) =>
      LINKABLE.includes(section) ||
      (section === 'measurements' && definition.measurementTypes.length > 0) ||
      (section === 'check-ins' && definition.checkInKinds.length > 0) ||
      (definition.kinds as readonly string[]).includes(section),
  );
}

const KEY = /^[a-z][a-z0-9-]{1,63}$/;

/** Every name a definition uses must exist in the shared registries. Run at start and by test. */
export function definitionProblems(definitions: readonly ConditionDefinition[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const definition of definitions) {
    const bad = (text: string) => problems.push(`${definition.key}: ${text}`);
    if (!Object.hasOwn(MODULES, definition.key)) bad('not a registered module');
    if (seen.has(definition.key)) bad('defined twice');
    seen.add(definition.key);
    if (!Number.isInteger(definition.version) || definition.version < 1) bad('version must be a positive integer');
    if (definition.conditionCodes.length === 0) bad('names no condition code');
    for (const code of definition.conditionCodes) if (!findTerm('condition-module', code)) bad(`unknown condition code ${code}`);
    for (const code of definition.symptomCodes) if (!findTerm('symptom', code)) bad(`unknown symptom code ${code}`);
    for (const code of definition.labTestCodes) if (!findTerm('laboratory-test', code)) bad(`unknown laboratory test code ${code}`);
    for (const type of definition.measurementTypes) if (!Object.hasOwn(MeasurementType, type)) bad(`unknown measurement type ${type}`);
    for (const kind of definition.checkInKinds) if (!Object.hasOwn(WellbeingKind, kind)) bad(`unknown check-in kind ${kind}`);
    for (const kind of definition.kinds) if (!(WHOLE_KINDS as readonly string[]).includes(kind)) bad(`unknown record kind ${kind}`);
    const shown = sectionsOf(definition);
    for (const section of definition.reportSections) if (!shown.includes(section)) bad(`reports a section it does not show: ${section}`);
    for (const key of [definition.packKey, ...definition.contentSlots]) if (!KEY.test(key)) bad(`not a valid key: ${key}`);
  }
  return problems;
}
