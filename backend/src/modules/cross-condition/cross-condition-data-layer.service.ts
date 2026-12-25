import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { AuthorizationDenialReason } from '../access-control/types/authorization.types.js';
import { FindingInputReader } from '../findings/finding-input-reader.js';
import { UNIT_REGISTRY_VERSION } from '../units/unit-registry.js';
import { VOCABULARIES } from '../vocabularies/vocabularies.js';
import { DAY_PATTERN, DATASET_PURPOSE, DATASET_RESOURCE_ID, DATASET_RESOURCE_TYPE, LAYER_VERSION, DATASET_CONTRACT } from './cross-condition.constants.js';
import { align } from './alignment.js';
import type { CxiDataset, DatasetHeader, DomainReport, ExclusionReason, NormalisedRecord, SourceRow } from './dataset.types.js';
import { datasetProblems } from './dataset-validation.js';
import { datasetFingerprint } from './fingerprint.js';
import { LOGGED_DOMAINS } from './relationship/analysis-gates.js';
import { LIFESTYLE_PURPOSE, LIFESTYLE_SCOPES, READABLE_DOMAINS, READABLE_SCOPES, UNAVAILABLE_DOMAINS, type ReadableDomain } from './domain-registry.js';
import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import { normaliseRow } from './record-normalisation.js';
import { exclusionFor } from './trust-filter.js';
import { recordDateColumnNames } from '../health-records/record-dates.js';

export interface DatasetWindow {
  /** First and last calendar day, YYYY-MM-DD, both inclusive. */
  from: string;
  to: string;
}

/**
 * One domain as read: its report, the rows that survived the trust filter (only the registry's columns) and, for each
 * row in the same order, its normalised record (Stage B). Alignment (Stage C) reads the time from the row.
 */
export interface ExtractedDomain {
  report: DomainReport;
  rows: SourceRow[];
  /** For a detail of a symptom entry: each row with its entry's date beside it, only for placing in time. */
  timed?: SourceRow[];
  records: NormalisedRecord[];
}

export type Extraction =
  | { status: 'NOT_AUTHORIZED'; reason: AuthorizationDenialReason | 'INVALID_WINDOW'; header: DatasetHeader; domains: DomainReport[] }
  | { status: 'OK'; header: DatasetHeader; domains: ExtractedDomain[] };

/** A dataset, or why there is none: the same refusals as `extract`, with nothing read. */
export type BuildResult =
  | { status: 'NOT_AUTHORIZED'; reason: AuthorizationDenialReason | 'INVALID_WINDOW'; header: DatasetHeader; domains: DomainReport[] }
  | { status: 'OK'; dataset: CxiDataset };

/** Reasons that mean the owner's consent for this purpose is not in force: they apply to every domain alike. */
const CONSENT_REASONS: ReadonlySet<AuthorizationDenialReason> = new Set([
  'CONSENT_NOT_GRANTED', 'CONSENT_EXPIRED', 'RECONSENT_REQUIRED', 'NO_ACTIVE_POLICY', 'INVALID_REQUEST', 'OWNER_NOT_FOUND', 'INTERNAL_AUTHORIZATION_ERROR', 'RECOVERY_HOLD',
]);

/**
 * The columns a stored relationship finding reads a domain with (M11.5, G7): the registry's, and for a record she enters
 * day by day also when it was entered. That is no part of the dataset or its fingerprint: it travels beside them. The data
 * layer itself reads only the registry's columns.
 */
export function readColumns(domain: ReadableDomain): string[] {
  if (!(LOGGED_DOMAINS as readonly string[]).includes(domain.key)) return [...domain.columns];
  return [...new Set([...domain.columns, enteredColumn(domain.table)])];
}

/** The column that says when a record was entered; a dose record calls it by another name. */
const enteredColumn = (table: string) => (table === 'MedicationDoseLog' ? 'recordedAt' : 'createdAt');

/** When each record was entered, by `table:id`, for the rows that say. */
export function recordedAt(rowsByTable: ReadonlyMap<string, readonly SourceRow[]>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [table, rows] of rowsByTable) {
    for (const row of rows) {
      const at = row[enteredColumn(table)];
      // the database's JSON of a timestamp without zone is UTC
      if (typeof at === 'string') out.set(`${table}:${row.id as string}`, /[zZ]|[+-]\d\d:?\d\d$/.test(at) ? at : `${at}Z`);
      else if (at instanceof Date) out.set(`${table}:${row.id as string}`, at.toISOString());
    }
  }
  return out;
}

/** The columns a detail takes from its symptom entry: when, and which symptom. */
const FROM_ENTRY: readonly string[] = [...(['started', 'ended'] as const).flatMap((field) => Object.values(recordDateColumnNames(field))), 'termVocabulary', 'termCode', 'termVersion', 'termMapping'];

/** Her symptom entries that are in use, by identifier: what a detail may hang on. */
function keptSymptoms(domains: readonly ExtractedDomain[]): Map<string, SourceRow> {
  return new Map((domains.find((item) => item.report.domain === 'symptoms')?.rows ?? []).map((row) => [row.id as string, row]));
}

export function validWindow(window: DatasetWindow): boolean {
  if (!DAY_PATTERN.test(window.from) || !DAY_PATTERN.test(window.to)) return false;
  const [from, to] = [window.from, window.to].map((day) => new Date(`${day}T00:00:00.000Z`));
  const real = (day: string, date: Date) => date.toISOString().startsWith(day);
  return real(window.from, from) && real(window.to, to) && from.getTime() <= to.getTime();
}

/**
 * Stage A of the cross-condition data layer (M11.1, ADR-082): who may be read, what is read, and what is left out.
 * Acts as the owner under the cross-condition purpose, like every analysis (`FindingsComputeService`), reads only the
 * registry's columns through the findings reader, and applies the trust filter. Stage B normalises each kept row; Stage C
 * (`build`) aligns them in time and fingerprints the dataset.
 */
@Injectable()
export class CrossConditionDataLayer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly reader: FindingInputReader,
  ) {}

  /** What a dataset is built from, and the versions it will carry. */
  header(window: DatasetWindow, evaluationDate: string): DatasetHeader {
    return {
      contract: DATASET_CONTRACT,
      layerVersion: LAYER_VERSION,
      window,
      evaluationDate,
      versions: {
        layer: LAYER_VERSION,
        unitRegistry: UNIT_REGISTRY_VERSION,
        vocabularies: Object.fromEntries(VOCABULARIES.map((vocabulary) => [vocabulary.key, vocabulary.version]).sort(([a], [b]) => String(a).localeCompare(String(b)))),
      },
      fingerprint: null,
    };
  }

  /** The domains version 1 does not read, as the dataset reports them. */
  private unavailableReports(): DomainReport[] {
    return UNAVAILABLE_DOMAINS.map((domain) => ({
      domain: domain.key, table: null, scopes: [...domain.scopes], status: 'NOT_IN_VERSION_1', reason: domain.why, read: 0, kept: 0, excluded: {},
    }));
  }

  private async decide(ownerId: string, scopes: readonly PermissionScope[], purpose: AccessPurpose = DATASET_PURPOSE) {
    return this.prisma.$transaction((tx) =>
      this.accessControl.authorize(tx, {
        actorId: ownerId,
        ownerId,
        resourceType: DATASET_RESOURCE_TYPE,
        resourceId: DATASET_RESOURCE_ID,
        action: 'READ',
        requiredScopes: [...scopes],
        purpose,
      }),
    );
  }

  /**
   * The access decision for every scope version 1 reads. One decision covers all of them (one audit row); only when it is
   * refused for a reason that is not consent does each scope get its own, so a refused scope drops its domains and is named
   * (CXI-020). A refusal of consent refuses everything after a single decision.
   */
  private async scopesGranted(ownerId: string): Promise<{ granted: Set<PermissionScope>; denied: Map<PermissionScope, AuthorizationDenialReason>; refusedAll: AuthorizationDenialReason | null }> {
    const base = await this.baseScopesGranted(ownerId);
    if (base.refusedAll) return base;
    // Her sleep, activity and wellbeing records need her own, separate choice (H1, ADR-117). Without it only those domains are dropped, and named.
    const lifestyle = await this.decide(ownerId, LIFESTYLE_SCOPES, LIFESTYLE_PURPOSE);
    for (const scope of LIFESTYLE_SCOPES) {
      if (lifestyle.authorized) base.granted.add(scope);
      else base.denied.set(scope, lifestyle.reason);
    }
    return base;
  }

  private async baseScopesGranted(ownerId: string): Promise<{ granted: Set<PermissionScope>; denied: Map<PermissionScope, AuthorizationDenialReason>; refusedAll: AuthorizationDenialReason | null }> {
    const all = await this.decide(ownerId, READABLE_SCOPES);
    if (all.authorized) return { granted: new Set(READABLE_SCOPES), denied: new Map(), refusedAll: null };
    if (CONSENT_REASONS.has(all.reason)) return { granted: new Set(), denied: new Map(), refusedAll: all.reason };

    const granted = new Set<PermissionScope>();
    const denied = new Map<PermissionScope, AuthorizationDenialReason>();
    for (const scope of READABLE_SCOPES) {
      const decision = await this.decide(ownerId, [scope]);
      if (decision.authorized) granted.add(scope);
      else if (CONSENT_REASONS.has(decision.reason)) return { granted: new Set(), denied: new Map(), refusedAll: decision.reason };
      else denied.set(scope, decision.reason);
    }
    return { granted, denied, refusedAll: null };
  }

  private async readDomain(ownerId: string, domain: ReadableDomain, granted: ReadonlySet<PermissionScope>, symptoms: ReadonlyMap<string, SourceRow>): Promise<ExtractedDomain> {
    const collected = await this.reader.readTable(ownerId, domain.table, domain.columns);
    return this.shape(domain, collected.rows as SourceRow[], granted, symptoms);
  }

  /** The trust filter and normalisation of one domain's rows, however they were read. */
  private shape(domain: ReadableDomain, all: readonly SourceRow[], granted: ReadonlySet<PermissionScope>, symptoms: ReadonlyMap<string, SourceRow>): ExtractedDomain {
    const excluded: Partial<Record<ExclusionReason, number>> = {};
    const rows: SourceRow[] = [];
    const timed: SourceRow[] = [];
    for (const own of all) {
      const entry = domain.detailOf ? symptoms.get(own.symptomEntryId as string) : undefined;
      // the entry it hangs on is not in use: neither is the detail
      if (domain.detailOf && !entry) {
        excluded.ENTRY_NOT_USED = (excluded.ENTRY_NOT_USED ?? 0) + 1;
        continue;
      }
      // what was read stays as read; the entry's date and term sit beside it, for placing and naming
      const row = entry ? { ...own, ...Object.fromEntries(FROM_ENTRY.map((column) => [column, entry[column]])) } : own;
      const reason = exclusionFor(domain.table, row, granted);
      if (reason) excluded[reason] = (excluded[reason] ?? 0) + 1;
      else {
        rows.push(own);
        timed.push(row);
      }
    }
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ', reason: null, read: all.length, kept: rows.length, excluded },
      rows,
      records: timed.map((row) => normaliseRow(domain, row)),
      ...(domain.detailOf ? { timed } : {}),
    };
  }

  /**
   * Reads one owner's permitted records for a window and applies the trust filter. Refuses (`NOT_AUTHORIZED`) when the
   * consent for the cross-condition purpose is not in force, or when the window is malformed. A scope refused for another
   * reason drops only its domains, which the result names.
   */
  async extract(ownerId: string, window: DatasetWindow, evaluationDate: string): Promise<Extraction> {
    const header = this.header(window, evaluationDate);
    if (!validWindow(window) || !DAY_PATTERN.test(evaluationDate)) {
      return { status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW', header, domains: [] };
    }

    const decision = await this.scopesGranted(ownerId);
    if (decision.refusedAll) {
      return { status: 'NOT_AUTHORIZED', reason: decision.refusedAll, header, domains: [...this.deniedReports(READABLE_DOMAINS, decision.refusedAll), ...this.unavailableReports()] };
    }

    const domains: ExtractedDomain[] = [];
    for (const domain of READABLE_DOMAINS) {
      const refused = domain.scopes.map((scope) => decision.denied.get(scope)).find((reason) => reason !== undefined);
      if (refused) {
        domains.push({ report: this.deniedReports([domain], refused)[0], rows: [], records: [] });
        continue;
      }
      domains.push(await this.readDomain(ownerId, domain, decision.granted, keptSymptoms(domains)));
    }
    domains.push(...this.unavailableReports().map((report) => ({ report, rows: [], records: [] })));
    return { status: 'OK', header, domains };
  }

  /**
   * The aligned dataset for one owner and window (M11.1 Stage C): `extract`, then alignment, then the fingerprint. It checks
   * its own result against the contract and refuses to hand on a dataset that fails (a defect in this layer, never data), without
   * saying anything about the records.
   */
  async build(ownerId: string, window: DatasetWindow, evaluationDate: string): Promise<BuildResult> {
    const extraction = await this.extract(ownerId, window, evaluationDate);
    if (extraction.status !== 'OK') return extraction;
    return { status: 'OK', dataset: this.finish(extraction) };
  }

  /**
   * What she permits to be read now (M11.4): the same decision as a dataset build, without reading anything. Null when
   * the consent for the cross-condition purpose is not in force.
   */
  async permitted(ownerId: string): Promise<{ domains: readonly ReadableDomain[]; reports: DomainReport[] } | null> {
    const decision = await this.scopesGranted(ownerId);
    if (decision.refusedAll) return null;
    const refusal = (domain: ReadableDomain) => domain.scopes.map((scope) => decision.denied.get(scope)).find((reason) => reason !== undefined);
    return {
      domains: READABLE_DOMAINS.filter((domain) => !refusal(domain)),
      reports: READABLE_DOMAINS.map((domain) => {
        const refused = refusal(domain);
        return refused
          ? this.deniedReports([domain], refused)[0]
          : { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ' as const, reason: null, read: 0, kept: 0, excluded: {} };
      }),
    };
  }

  /**
   * The same dataset as `build`, from rows already read (M11.4): a finding's calculation uses exactly the rows that are
   * recorded as its inputs. A domain whose table was not given was not permitted.
   */
  assemble(rowsByTable: ReadonlyMap<string, readonly SourceRow[]>, window: DatasetWindow, evaluationDate: string): CxiDataset {
    const granted = new Set(READABLE_DOMAINS.filter((domain) => rowsByTable.has(domain.table)).flatMap((domain) => [...domain.scopes]));
    const symptomsDomain = READABLE_DOMAINS.find((domain) => domain.key === 'symptoms')!;
    const symptomRows = rowsByTable.get(symptomsDomain.table);
    const symptoms = keptSymptoms(symptomRows ? [this.shape(symptomsDomain, symptomRows, granted, new Map())] : []);
    const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
      const rows = rowsByTable.get(domain.table);
      return rows ? this.shape(domain, rows, granted, symptoms) : { report: this.deniedReports([domain], 'SCOPE_NOT_GRANTED' as AuthorizationDenialReason)[0], rows: [], records: [] };
    });
    domains.push(...this.unavailableReports().map((report) => ({ report, rows: [], records: [] })));
    return this.finish({ status: 'OK', header: this.header(window, evaluationDate), domains });
  }

  private finish(extraction: Extract<Extraction, { status: 'OK' }>): CxiDataset {
    const aligned = align({ header: extraction.header, domains: extraction.domains });
    const dataset: CxiDataset = { ...aligned, header: { ...aligned.header, fingerprint: datasetFingerprint(aligned) } };
    const problems = datasetProblems(dataset);
    if (problems.length > 0) throw new Error(`The cross-condition dataset failed its own checks (${problems.length} problems; first: ${problems[0].replace(/[^\x20-\x7e]/g, '?').slice(0, 120)})`);
    return dataset;
  }

  private deniedReports(domains: readonly ReadableDomain[], reason: AuthorizationDenialReason): DomainReport[] {
    return domains.map((domain) => ({
      domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'DENIED', reason, read: 0, kept: 0, excluded: {},
    }));
  }
}
