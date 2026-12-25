/**
 * Governed lists for content (M3.1, plan D4; owner-confirmed 2026-12-06).
 *
 * A content item names one health domain and one specialty. The database only
 * format-checks both (lowercase, digits, dashes); these lists are the
 * authoritative set. Clinical reviewers extend them through a reviewed code
 * change (DD-047), not through a migration and not through the API.
 */
export const GOVERNED_LISTS_VERSION = 'v1';

export const HEALTH_DOMAINS = {
  'cycle-and-reproductive-health': { title: 'Cycle and reproductive health', milestones: ['M7.2', 'M7.3'] },
  fertility: { title: 'Fertility', milestones: ['M7.5'] },
  pregnancy: { title: 'Pregnancy', milestones: ['M12.2', 'M12.3', 'M12.4'] },
  postpartum: { title: 'Postpartum', milestones: ['M12.5'] },
  'perimenopause-menopause': { title: 'Perimenopause and menopause', milestones: ['M10.9'] },
  pcos: { title: 'PCOS', milestones: ['M10.4'] },
  thyroid: { title: 'Thyroid', milestones: ['M10.5'] },
  migraine: { title: 'Migraine', milestones: ['M10.3'] },
  endometriosis: { title: 'Endometriosis', milestones: ['M10.6'] },
  adenomyosis: { title: 'Adenomyosis', milestones: ['M10.7'] },
  pmdd: { title: 'PMDD', milestones: ['M10.8'] },
  'general-womens-health': { title: "General women's health", milestones: [] as string[] },
} as const;

export const SPECIALTIES = {
  gynaecology: { title: 'Gynaecology' },
  obstetrics: { title: 'Obstetrics' },
  endocrinology: { title: 'Endocrinology' },
  neurology: { title: 'Neurology' },
  'general-practice': { title: 'General practice' },
  'clinical-pharmacy': { title: 'Clinical pharmacy' },
} as const;

export type HealthDomainKey = keyof typeof HEALTH_DOMAINS;
export type SpecialtyKey = keyof typeof SPECIALTIES;

export const HEALTH_DOMAIN_KEYS = Object.keys(HEALTH_DOMAINS) as HealthDomainKey[];
export const SPECIALTY_KEYS = Object.keys(SPECIALTIES) as SpecialtyKey[];

export const isHealthDomain = (value: unknown): value is HealthDomainKey =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(HEALTH_DOMAINS, value);

export const isSpecialty = (value: unknown): value is SpecialtyKey =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(SPECIALTIES, value);
