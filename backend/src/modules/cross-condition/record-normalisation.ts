import type { NormalisedRecord, ObservationFlag, Quantity, SourceRow } from './dataset.types.js';
import type { ReadableDomain } from './domain-registry.js';
import { normaliseQuantity, type NormalisedQuantity, type QuantityContext } from './quantity-normalisation.js';
import { readControlledCode, readLaboratoryTerm, readTerm, wording, type NormalisedTerm } from './term-normalisation.js';
import { MEASUREMENT_UNIT_RULES } from '../units/measurement-units.js';

/**
 * One source row to one normalised record (M11.1 Stage B, CXI-021): its label, its code only where an exact reading is
 * stored, its quantity in the canonical unit with the original beside it, its controlled qualifiers, its links to other
 * records, its provenance and its flags. Pure: no clock, no database, nothing random. The time is not read here
 * (alignment, Stage C).
 *
 * Labels are the controlled display of a coded term, a name of an enumerated kind, or **her own wording** where she gave
 * a name (a condition, a symptom, a medication, a laboratory test as printed, a substance), cut to 200 characters. Free
 * text (notes, descriptions, titles, instructions) is not in the rows and cannot appear.
 */
const CONTROLLED = /^[A-Za-z0-9_.:/+,\-[\]]{1,64}$/;

/** A value copied into the dataset only if it looks like a controlled value, never free text. */
function controlled(value: unknown): string | null {
  if (typeof value === 'number' && Number.isInteger(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return typeof value === 'string' && CONTROLLED.test(value) ? value : null;
}

function list(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(controlled).filter((item): item is string => item !== null);
  return items.length === value.length && items.length > 0 ? [...items].sort().join(',') : null;
}

/** `LAB_RESULT` -> `Lab result`: the display of an enumerated name. */
export function plainName(key: string): string {
  const text = key.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

interface Parts {
  kind: string;
  label: string;
  term?: NormalisedTerm;
  quantity?: NormalisedQuantity;
  category?: unknown;
  qualifiers?: Record<string, unknown>;
  links?: Record<string, unknown>;
  /** Flags beyond the term's and the quantity's. */
  flags?: ObservationFlag[];
}

type Build = (row: SourceRow) => Parts;

/** Her own wording with no stored reading to a vocabulary: no code, and it matches nothing by code. */
const WORDING_ONLY: NormalisedTerm = { code: null, flags: ['UNMAPPED_TERM'] };

const kindContext = (kind: string): QuantityContext => ({ type: 'KIND', kind });

const BUILDERS: Readonly<Record<string, Build>> = {
  profile: () => ({ kind: 'profile.birth-date', label: 'Birth date' }),
  goals: (row) => ({ kind: 'goal', label: plainName(String(controlled(row.goalKey) ?? 'goal')), category: row.status }),
  conditions: (row) => {
    const term = readTerm(row);
    return { kind: 'condition', label: term.code?.display ?? wording(row.name, 'Condition'), term, category: row.status };
  },
  symptoms: (row) => {
    const term = readTerm(row);
    const pain = row.painScore === null || row.painScore === undefined ? null : normaliseQuantity(row.painScore, '{score}', { type: 'ANY' });
    return {
      kind: 'symptom', label: term.code?.display ?? wording(row.name, 'Symptom'), term, quantity: pain ?? undefined, category: row.severity,
      qualifiers: { painLocations: list(row.painLocations), painLocationsVersion: row.painLocationsVersion },
      links: { conditionId: row.conditionId },
    };
  },
  'migraine-episodes': (row) => ({ kind: 'migraine-episode', label: 'Marked migraine episode', links: { symptomEntryId: row.symptomEntryId } }),
  // which pain it is comes from the entry's own term, never from her wording
  'pain-details': (row) => {
    const term = readTerm(row);
    return { kind: 'pain-detail', label: term.code?.display ?? 'Marked pain', term, links: { symptomEntryId: row.symptomEntryId } };
  },
  medications: (row) => ({
    kind: 'medication', label: wording(row.name, 'Medication'), term: WORDING_ONLY, category: row.status,
    quantity: normaliseDose(row.doseAmount, row.doseUnitCode, row.doseMapping),
    qualifiers: { routeCode: row.routeCode, routeVersion: row.routeVersion, formCode: row.formCode, formVersion: row.formVersion },
    links: { conditionId: row.conditionId },
  }),
  'medication-schedules': (row) => ({
    kind: 'medication-schedule', label: 'Medication schedule', category: row.frequencyType,
    qualifiers: { timesOfDay: list(row.timesOfDay), daysOfWeek: list(row.daysOfWeek), intervalDays: row.intervalDays, timezone: row.timezone, isActive: row.isActive },
    links: { medicationId: row.medicationId },
  }),
  'medication-doses': (row) => ({
    kind: 'medication-dose', label: 'Dose', category: row.status,
    quantity: normaliseDose(row.reportedDoseAmount, row.reportedDoseUnitCode, row.reportedDoseAmount === null || row.reportedDoseAmount === undefined ? null : 'STRUCTURED'),
    links: { medicationId: row.medicationId, scheduleId: row.scheduleId },
  }),
  'medication-reactions': (row) => ({
    kind: 'medication-reaction', label: wording(row.name, 'Reaction'), term: WORDING_ONLY, category: row.severity,
    links: { medicationId: row.medicationId, symptomEntryId: row.symptomEntryId },
  }),
  measurements: (row) => {
    const type = typeof row.type === 'string' ? row.type : 'OTHER';
    const rule = (MEASUREMENT_UNIT_RULES as Record<string, { kind: string } | null | undefined>)[type];
    const context: QuantityContext = rule ? (rule.kind === 'GLUCOSE_CONCENTRATION' ? { type: 'GLUCOSE' } : kindContext(rule.kind)) : { type: 'ANY' };
    return {
      kind: `measurement.${type.toLowerCase()}`, label: plainName(type === 'OTHER' ? 'OTHER_MEASUREMENT' : type),
      quantity: normaliseQuantity(row.value, controlledUnit(row.unitCode, row.unitMapping), context, row.unit), qualifiers: { pairingReviewRequired: row.pairingReviewRequired },
      links: { pairingId: row.pairingId },
    };
  },
  'laboratory-results': (row) => {
    const term = readLaboratoryTerm(row);
    const glucoseTest = term.code?.code === 'GLUCOSE_FASTING' || term.code?.code === 'GLUCOSE_RANDOM';
    const quantity = normaliseQuantity(row.value, controlledUnit(row.unitCode, row.unitMapping), { type: 'LABORATORY', glucoseTest }, row.unit);
    const range = typeof row.referenceRange === 'string' ? wording(row.referenceRange, '').slice(0, 100) : '';
    if (quantity.quantity && range) quantity.quantity.printedRange = range;
    return {
      kind: 'laboratory-result', label: term.code?.display ?? wording(row.testName, 'Laboratory test'), term, quantity,
      links: { conditionId: row.conditionId, sourceDocumentId: row.sourceDocumentId },
    };
  },
  cycles: (row) => ({ kind: 'cycle', label: 'Menstrual cycle', category: row.bleedingIntensity }),
  'reproductive-observations': (row) => {
    const type = typeof row.type === 'string' ? row.type : 'OTHER';
    const indicator = row.indicatorCode === null || row.indicatorCode === undefined ? undefined : readControlledCode('fertility-indicator', row.indicatorCode, row.indicatorVersion);
    return {
      kind: `reproductive-observation.${type.toLowerCase()}`, label: indicator?.code?.display ?? plainName(type), term: indicator, category: row.valueCode,
      quantity: normaliseTemperature(row),
      qualifiers: { measurementMethod: row.measurementMethod }, links: { cycleRecordId: row.cycleRecordId },
    };
  },
  'reproductive-history': (row) => ({ kind: 'reproductive-history.menarche', label: 'First period', qualifiers: { menarcheAgeYears: row.menarcheAgeYears } }),
  contraception: (row) => ({ kind: 'contraception', label: plainName(String(controlled(row.method) ?? 'contraception')), category: row.method, qualifiers: { isCurrent: row.isCurrent }, links: { medicationId: row.medicationId } }),
  pregnancy: (row) => ({
    kind: 'pregnancy', label: 'Pregnancy', category: row.status,
    qualifiers: { outcome: row.outcome, outcomeBasis: row.outcomeBasis, plurality: row.plurality, gestationWeeksAtEnd: row.gestationWeeksAtEnd, deliveryMode: row.deliveryMode },
  }),
  'health-events': (row) => {
    const type = typeof row.type === 'string' ? row.type : 'OTHER';
    return { kind: `health-event.${type.toLowerCase()}`, label: plainName(type), category: row.category, links: { conditionId: row.conditionId } };
  },
  allergies: (row) => ({
    kind: 'allergy', label: wording(row.substance, 'Allergy'), term: WORDING_ONLY, category: row.category,
    qualifiers: { severity: row.severity, assertion: row.assertion, assessment: row.assessment, clinicalStatus: row.clinicalStatus },
  }),
  // H1 (ADR-117): her lifestyle records. The kind says only what an enumerated column says; any number is a recorded quantity and no threshold lives here.
  sleep: (row) => ({
    kind: `sleep.${typeof row.quality === 'string' ? row.quality.toLowerCase() : 'unrated'}`, label: 'Sleep', category: row.quality,
    quantity: row.durationMinutes === null || row.durationMinutes === undefined ? undefined : normaliseQuantity(row.durationMinutes, 'min', { type: 'ANY' }),
  }),
  activity: (row) => {
    const term = readTerm(row);
    return {
      kind: `activity.${typeof row.effort === 'string' ? row.effort.toLowerCase() : 'unrated'}`, label: term.code?.display ?? 'Activity', term, category: row.effort,
      quantity: row.durationMinutes === null || row.durationMinutes === undefined ? undefined : normaliseQuantity(row.durationMinutes, 'min', { type: 'ANY' }),
    };
  },
  hydration: (row) => ({
    kind: 'hydration.drink', label: 'Drink',
    quantity: row.amount === null || row.amount === undefined ? undefined : normaliseQuantity(String(row.amount), controlledUnit(row.unitCode, row.unitMapping), { type: 'KIND', kind: 'VOLUME' }),
  }),
  'wellbeing-check-ins': (row) => {
    const what = typeof row.kind === 'string' ? row.kind.toLowerCase() : 'other';
    const level = typeof row.stressLevel === 'string' ? row.stressLevel.toLowerCase() : null;
    return {
      kind: what === 'stress' && level ? `wellbeing.stress-${level}` : `wellbeing.${what}`, label: plainName(typeof row.kind === 'string' ? row.kind : 'OTHER'), category: row.stressLevel,
      quantity: row.rating === null || row.rating === undefined ? undefined : normaliseQuantity(row.rating, '{score}', { type: 'ANY' }),
    };
  },
  'family-history': (row) => ({
    kind: 'family-history', label: wording(row.conditionText, 'Family history'), term: WORDING_ONLY, category: row.relative,
    qualifiers: { onsetAgeYears: row.onsetAgeYears },
  }),
};

/** The stored reading of a unit: a unit counts only where its mapping says the registry read it. */
function controlledUnit(unitCode: unknown, unitMapping: unknown): string | null {
  if (typeof unitCode !== 'string' || unitCode.length === 0) return null;
  return unitMapping === 'EXACT' || unitMapping === 'NORMALISED' ? unitCode : null;
}

/** A structured dose: the amount and the registry unit it was recorded in; an unreadable dose is flagged, never converted. */
function normaliseDose(amount: unknown, unitCode: unknown, mapping: unknown): NormalisedQuantity | undefined {
  if (amount === null || amount === undefined) return mapping === 'UNMAPPED' ? { quantity: null, flags: ['UNIT_UNKNOWN'] } : undefined;
  if (mapping !== 'STRUCTURED') return normaliseQuantity(amount, null, { type: 'ANY' });
  return normaliseQuantity(amount, typeof unitCode === 'string' ? unitCode : null, { type: 'ANY' });
}

/** A basal temperature in the unit it was recorded in; a number without its unit is flagged, not assumed Celsius. */
function normaliseTemperature(row: SourceRow): NormalisedQuantity | undefined {
  if (row.numericValue === null || row.numericValue === undefined) return undefined;
  const code = row.temperatureUnit === 'CELSIUS' ? 'Cel' : row.temperatureUnit === 'FAHRENHEIT' ? '[degF]' : null;
  return normaliseQuantity(row.numericValue, code, code ? kindContext('TEMPERATURE') : { type: 'ANY' });
}

function cleanMap(entries: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!entries) return out;
  for (const key of Object.keys(entries).sort()) {
    const value = typeof entries[key] === 'string' && key.endsWith('Id') ? (entries[key] as string) : controlled(entries[key]);
    if (value !== null && value !== undefined) out[key] = value;
  }
  return out;
}

/** A trust column every stored record has; a row without one is not a record and is refused loudly rather than labelled. */
function required(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error('A source row without its identifier or provenance');
  return value;
}

export const NORMALISED_DOMAINS: readonly string[] = Object.keys(BUILDERS);

/** One source row of one domain. Throws for a domain this version does not read (a programming error, never data). */
export function normaliseRow(domain: ReadableDomain, row: SourceRow): NormalisedRecord {
  const build = BUILDERS[domain.key];
  if (!build) throw new Error(`No normalisation for domain ${domain.key}`);
  const parts = build(row);
  const flags = new Set<ObservationFlag>([...(parts.term?.flags ?? []), ...(parts.quantity?.flags ?? []), ...(parts.flags ?? [])]);
  const quantity: Quantity | null = parts.quantity?.quantity ?? null;
  const category = controlled(parts.category);
  return {
    shape: domain.kind,
    domain: domain.key,
    kind: parts.kind,
    label: parts.label,
    code: parts.term?.code ?? null,
    quantity,
    category,
    qualifiers: cleanMap(parts.qualifiers),
    links: cleanMap(parts.links),
    source: { table: domain.table, id: required(row.id), revision: typeof row.revision === 'number' ? row.revision : null },
    provenance: { source: required(row.source), verification: required(row.verification), inputChannel: required(row.inputChannel) },
    flags: [...flags].sort(),
  };
}
