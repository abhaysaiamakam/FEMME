import type { AiCategory } from '../../generated/prisma/client.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import { READABLE_BY_TABLE, READABLE_DOMAINS, UNAVAILABLE_DOMAINS } from '../cross-condition/domain-registry.js';

/**
 * Which of her records belong to which AI category (M13.2 plan D2, AI-021). A category is the unit of her consent: FEMME AI reads a
 * domain only when its category is allowed **and** the access check for the category's scopes passes under the AI purpose. Every
 * readable domain is named here exactly once, or is named as withheld; a conformance test fails when a new domain is left out, so
 * nothing becomes reachable by omission.
 *
 * Health events follow the category of their kind: they are read with the conditions, and the trust filter drops one that carries a
 * reproductive category unless the reproductive category is allowed too.
 */
export const CATEGORY_DOMAINS: Readonly<Record<AiCategory, readonly string[]>> = {
  REPRODUCTIVE: ['cycles', 'reproductive-observations', 'reproductive-history', 'contraception'],
  CONDITIONS: ['conditions', 'symptoms', 'migraine-episodes', 'pain-details', 'health-events'],
  MEDICATIONS: ['medications', 'medication-schedules', 'medication-doses', 'medication-reactions'],
  LABS_AND_DOCUMENTS: ['laboratory-results'],
  MEASUREMENTS: ['measurements'],
  PROFILE: ['profile', 'goals', 'allergies', 'family-history'],
  PREGNANCY: ['pregnancy'],
  // read through its own contributor, counts and times only; it has no readable domain of its own
  PREGNANCY_TRACKING: [],
  // read through its own contributor, from structured values only (M13.4 D19, D20); it has no readable domain of its own
  DOCUMENT_EXTRACTS: [],
  // withheld from every processing purpose (ADR-050, M10.1 D5): no domain, so nothing can be read
  LIFESTYLE: [],
  JOURNAL: [],
  // read through its own contributor, changes from her own usual only; it has no readable domain
  BEHAVIOUR: [],
};

/** The domains of a category, in the registry's own order. */
export function domainsOf(category: AiCategory) {
  const keys = new Set(CATEGORY_DOMAINS[category]);
  // a domain read only under its own extra purpose (her lifestyle records, H1 ADR-117) is never read through a category
  return READABLE_DOMAINS.filter((domain) => keys.has(domain.key) && !domain.purpose);
}

/** Scopes a category needs that its domains do not carry: a kind read through a contributor still needs its own permission. */
const EXTRA_SCOPES: Readonly<Partial<Record<AiCategory, readonly PermissionScope[]>>> = { DOCUMENT_EXTRACTS: ['MEDICAL_DOCUMENTS'], BEHAVIOUR: ['LIFESTYLE'], PREGNANCY_TRACKING: ['PREGNANCY'], LIFESTYLE: ['LIFESTYLE', 'WELLBEING'] };

/** The permission scopes a category needs, once each. */
export function scopesOf(category: AiCategory): PermissionScope[] {
  return [...new Set([...domainsOf(category).flatMap((domain) => [...domain.scopes]), ...(EXTRA_SCOPES[category] ?? [])])];
}

/** The category a domain belongs to, or null if it is withheld or unknown. */
export function categoryOfDomain(key: string): AiCategory | null {
  for (const [category, keys] of Object.entries(CATEGORY_DOMAINS)) if (keys.includes(key)) return category as AiCategory;
  return null;
}

/** Domains the data layer lists as unavailable, which no AI category may claim. */
export const WITHHELD_DOMAIN_KEYS: readonly string[] = UNAVAILABLE_DOMAINS.map((domain) => domain.key);

/** Tables a finding may use that are not readable domains: statements she made, documents, and the withheld lifestyle records. */
const OTHER_INPUT_TABLES: Readonly<Record<string, AiCategory>> = {
  ProfileSectionAssertion: 'PROFILE',
  PeriodsStoppedStatement: 'REPRODUCTIVE',
  NoHormonalMedicinesStatement: 'MEDICATIONS',
  MedicalDocument: 'LABS_AND_DOCUMENTS',
  BleedingDay: 'REPRODUCTIVE',
  LifestyleProfile: 'LIFESTYLE',
  SleepEntry: 'LIFESTYLE',
  ActivityEntry: 'LIFESTYLE',
  FoodEntry: 'LIFESTYLE',
  HydrationEntry: 'LIFESTYLE',
  WellbeingCheckIn: 'LIFESTYLE',
};

/** The category of a table a finding used as input, or null if it is not known (such a finding is never used by FEMME AI). */
export function categoryOfInputTable(table: string): AiCategory | null {
  const domain = READABLE_BY_TABLE.get(table);
  // her sleep, activity and wellbeing records are LIFESTYLE: a finding that rests on them is used by FEMME AI only with that category
  return domain ? categoryOfDomain(domain.key) ?? (domain.purpose ? 'LIFESTYLE' : null) : OTHER_INPUT_TABLES[table] ?? null;
}
