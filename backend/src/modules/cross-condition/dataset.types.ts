import type { JsonObject } from '../findings/analysis-definition.js';

/**
 * The aligned dataset (contract `cxi-dataset/1`, ADR-082). Normalisation (Stage B) and alignment (Stage C) fill
 * `observations` and `spans`; Stage A fixes the shape and the quality block.
 */

/** Why a record left the dataset, counted per domain. Duplicates set aside by M2.4 are left out by the reader and not counted (plan D12). */
export const EXCLUSION_REASONS = ['REJECTED', 'UNCONFIRMED_EXTRACTION', 'REFUTED', 'LIFESTYLE_POLICY', 'SCOPE_DENIED', 'ENTRY_NOT_USED'] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export const DOMAIN_STATUSES = ['READ', 'DENIED', 'NOT_PERMITTED', 'NOT_IN_VERSION_1'] as const;
export type DomainStatus = (typeof DOMAIN_STATUSES)[number];

/** What happened to one domain: what was read, what was kept, and why anything was left out. */
export interface DomainReport {
  domain: string;
  /** The source table, for a domain that is read; null for one version 1 does not read. */
  table: string | null;
  scopes: string[];
  status: DomainStatus;
  /** For DENIED, the access decision's reason; for the others, a fixed phrase. */
  reason: string | null;
  read: number;
  kept: number;
  excluded: Partial<Record<ExclusionReason, number>>;
}

export interface DatasetVersions {
  layer: number;
  unitRegistry: number;
  vocabularies: Record<string, number>;
}

export interface DatasetHeader {
  contract: string;
  layerVersion: number;
  window: { from: string; to: string };
  /** UTC calendar date the dataset was assembled for; part of the fingerprint. */
  evaluationDate: string;
  versions: DatasetVersions;
  /** SHA-256 of the canonical dataset body; null until the dataset is assembled (Stage C). */
  fingerprint: string | null;
}

export interface SourceRef {
  table: string;
  id: string;
  /** Revision of a revision-tracked record; null where the table has none. */
  revision: number | null;
}

export interface Provenance {
  source: string;
  verification: string;
  inputChannel: string;
}

/** A code only from an exact or chosen vocabulary reading (plan D7). */
export interface CodedTerm {
  vocabulary: string;
  code: string;
  display: string;
  version: number | null;
  /** An external code that goes with it where the vocabulary holds one (a laboratory test's LOINC code), never otherwise. */
  external?: { system: 'LOINC'; code: string } | null;
  /** The laboratory panel a coded test is grouped in; grouping only. */
  panel?: string | null;
}

/** Value and unit as stored, and the same value in the canonical unit of its kind where it could be converted exactly. */
export interface Quantity {
  original: { value: string; unit: string | null };
  canonical: { value: string; unit: string } | null;
  /** A laboratory result's own printed range, as printed; it is never compared across results (plan §3). */
  printedRange?: string | null;
}

export const TIME_PRECISIONS = ['DATETIME', 'DAY', 'MONTH', 'YEAR'] as const;
export type TimePrecision = (typeof TIME_PRECISIONS)[number];

/**
 * When something happened, no more precisely than it was recorded. A MONTH or YEAR never has a day; only a DATETIME has
 * an instant, and its civil day is in the zone the record was captured in (UTC where none was) (plan D8).
 */
export interface TimePoint {
  precision: TimePrecision;
  /** ISO instant, DATETIME only. */
  instant?: string;
  /** YYYY-MM-DD: DATETIME (in `zone`) and DAY. */
  day?: string;
  /** YYYY-MM: MONTH only. */
  month?: string;
  /** YYYY: YEAR only. */
  year?: number;
  /** IANA zone of the civil day, DATETIME only. */
  zone?: string;
}

export const OBSERVATION_FLAGS = [
  'UNMAPPED_TERM',
  'LEGACY_UNCHECKED_TERM',
  'DECLINED_TERM',
  'UNIT_NOT_CONVERTIBLE',
  'UNIT_UNKNOWN',
  'COARSE_DATE',
  'ZONE_NOT_CAPTURED',
  'OPEN_ENDED',
  /** A span with no end whose record does not say it is ongoing (resolved, discontinued, a cycle with no end date). */
  'END_NOT_RECORDED',
  /** A span with no start date. */
  'START_NOT_RECORDED',
  /** A laboratory result placed by its report date because it has no collection date. */
  'REPORTED_DATE_USED',
] as const;
export type ObservationFlag = (typeof OBSERVATION_FLAGS)[number];

export interface Observation {
  domain: string;
  kind: string;
  /** Her wording or the controlled display; never free text from notes or descriptions. */
  label: string;
  code: CodedTerm | null;
  quantity: Quantity | null;
  /** A controlled value (an enumerated level or status), never free text. */
  category: string | null;
  /** Controlled values only (a status, a route, a method), by name; never free text. */
  qualifiers: Record<string, string>;
  /** Identifiers of the other records this one belongs to (a condition, a medication, a cycle). */
  links: Record<string, string>;
  /** Null only for a domain that describes her rather than an event (a state); never a guess. */
  time: TimePoint | null;
  /** When the thing ended, for an episode that has an end date (a symptom, a reaction, a hospital stay). */
  ended?: TimePoint;
  source: SourceRef;
  provenance: Provenance;
  flags: ObservationFlag[];
}

/** Something with a start and an end (a condition, a course of medication, a pregnancy, a cycle). */
export interface Span {
  domain: string;
  kind: string;
  label: string;
  code: CodedTerm | null;
  category: string | null;
  qualifiers: Record<string, string>;
  links: Record<string, string>;
  start: TimePoint | null;
  /** null with the OPEN_ENDED flag when it has not ended; never closed by guessing. */
  end: TimePoint | null;
  source: SourceRef;
  provenance: Provenance;
  flags: ObservationFlag[];
}

/** What alignment did with one domain's kept rows: where they went, and the precision and range of those that stayed. */
export interface Placement {
  included: number;
  /** No part of the record falls in the window. */
  outsideWindow: number;
  /** No usable date (not given, or UNKNOWN), so it cannot be placed in time. */
  unusableDate: number;
  /** Left out because the dataset reached its limit (the oldest days are cut first). */
  cutByLimit: number;
  precisions: Partial<Record<TimePrecision, number>>;
  /** First and last civil day of what was included (a month or year contributes its first and last day), or null. */
  first: string | null;
  last: string | null;
}

export interface QualityBlock {
  domains: DomainReport[];
  /** Per readable domain; empty until the dataset is aligned. */
  placement: Record<string, Placement>;
  /** The window actually covered: it starts later than the requested one only when the dataset was cut at its limit. */
  effectiveWindow: { from: string; to: string };
  /** The M2.4 duplicate rule leaves set-aside records out in the reader; they are not counted here (plan D12). */
  duplicates: { excludedByReader: true; counted: false };
  truncated: boolean;
  unusableDates: number;
}

export interface CxiDataset {
  header: DatasetHeader;
  observations: Observation[];
  spans: Span[];
  quality: QualityBlock;
}

/** One row of a source table, only the columns the registry lists. */
export type SourceRow = JsonObject;

/**
 * What normalisation (Stage B) makes of one source row: everything of an observation or span except its time, which
 * alignment (Stage C) reads from the same row. `shape` says which of the two it becomes.
 */
export interface NormalisedRecord {
  shape: 'RECORD' | 'SPAN' | 'STATE';
  domain: string;
  kind: string;
  label: string;
  code: CodedTerm | null;
  quantity: Quantity | null;
  category: string | null;
  qualifiers: Record<string, string>;
  links: Record<string, string>;
  source: SourceRef;
  provenance: Provenance;
  flags: ObservationFlag[];
}
