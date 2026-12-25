import { Injectable, Logger } from '@nestjs/common';

import type { AuthorizationDenialReason } from '../../access-control/types/authorization.types.js';
import { CrossConditionDataLayer, validWindow, type DatasetWindow } from '../cross-condition-data-layer.service.js';
import { ANALYSES_PATH, buildAnalysesRequest, MAX_TESTS, validateAnalysesResponse, type WireResult } from './analysis-client.js';
import type { CxiDataset } from '../dataset.types.js';
import type { Analysis } from './analysis-contract.js';
import { alsoRecordedOf, beforeAfterOf, changeSplits, cycleLengthsOf, onTimeOf, type AlsoRecorded, type BeforeAfterItem, type ChangeSplit, type CycleLengths, type OnTime } from './analysis-context.js';
import { moreCycles, neededFor, type Needed } from './analysis-needed.js';
import { cycleTallies, inBothHalves, NOT_IN_BOTH, occasionsOf, recurrenceOf, shortfallOf, type CycleTally, type Recurrence, type Shortfall } from './analysis-gates.js';
import { CrossConditionServiceClient } from './analysis-service-client.js';
import { prepare, type Prepared, type WireTest } from './analysis-inputs.js';
import type { Eligibility } from './eligibility.js';
import { computeFeatures, type FeatureSet } from './features.js';
import { RelationshipCatalog } from './relationship-catalog.service.js';

/** Her whole history: a period before the window can anchor an event inside it, and no look-back length is assumed. */
export const HISTORY_FROM = '1900-01-01';

/**
 * One declared analysis. `DONE`: the service answered. `NOT_ENOUGH_DATA`: there was nothing to send (no whole period, or
 * no value). `UNAVAILABLE`: the service could not be asked or its answer was not to contract; features and counts stand
 * without it (plan D9). `NOT_RUN`: more analyses than one corrected run may hold.
 */
export interface AnalysisResult {
  analysis: Analysis;
  /** The approved relationship version that declared it, so every flag and verdict names its rule (CXI-029). */
  rule: { key: string; version: number };
  /** For the window test, the numbers it compared (CXI-026): days with an event, and days observed, in all and inside. */
  sample: { eventDays: number; eventDaysInside: number; days: number; daysInside: number } | null;
  status: 'DONE' | 'NOT_ENOUGH_DATA' | 'UNAVAILABLE' | 'NOT_RUN';
  periods: number;
  excludedCycles: number;
  unit: Prepared['unit'];
  result: WireResult | LocalResult | null;
  /** What else she recorded on those days, when the relationship names anything (M11.5, G10). */
  alsoRecorded?: AlsoRecorded[];
  /** Ran with enough to say and found no clear difference (G12). Never set where there was too little to tell. */
  checked?: 'NO_CLEAR_DIFFERENCE';
  /** Why nothing is said although there is data (M11.5): her logging, or too few cycles in each half. */
  reason?: Shortfall;
  /** What it still needs from her before it can say (M11.5, G8). */
  needed?: Needed;
  /** What this result cannot say, as codes; wording is M11.4's. */
  limitations: string[];
}

export const ALWAYS = 'COUNTS_ONLY_WHAT_SHE_RECORDED';
export const DESCRIPTIVE = 'DESCRIBES_THE_PERIOD_ONLY';
export const RULES_NOTHING_OUT = 'RULES_NOTHING_OUT';
export const INDEPENDENCE = 'ASSUMES_SEPARATE_EPISODES';

type LocalResult =
  | ({ kind: 'recurrence'; changes?: ChangeSplit[] } & Recurrence)
  | ({ kind: 'cycle-lengths' } & CycleLengths)
  | { kind: 'before-after'; changes: BeforeAfterItem[] };

export const TOGETHER_IS_NOT_CAUSE = 'RECORDED_TOGETHER_IS_NOT_CAUSE';
export const UNRECORDED_PERIOD = 'A_LONG_GAP_MAY_BE_A_PERIOD_NOT_RECORDED';
/** MED-041: stated on every comparison around a change. */
export const NOT_EFFECT = ['DOES_NOT_SHOW_THE_CHANGE_MADE_THE_DIFFERENCE', 'DOES_NOT_PROVE_EFFECTIVENESS'];

function limitationsOf(analysis: Analysis, result: WireResult | null): string[] {
  if (analysis.type === 'cycle-lengths') return [ALWAYS, DESCRIPTIVE, UNRECORDED_PERIOD];
  if (analysis.type === 'before-after') return [ALWAYS, DESCRIPTIVE, ...NOT_EFFECT];
  if (analysis.type === 'recurrence') return [ALWAYS, DESCRIPTIVE, RULES_NOTHING_OUT];
  if (analysis.type !== 'exposure') return [ALWAYS, DESCRIPTIVE];
  return [ALWAYS, INDEPENDENCE, ...(result?.verdict === 'NO_CLEAR_DIFFERENCE' || result?.verdict === NOT_IN_BOTH ? [RULES_NOTHING_OUT] : [])];
}

interface Pending {
  into: AnalysisResult;
  prepared: Prepared;
  /** For a window analysis: her cycles as the gates saw them. */
  tallies?: CycleTally[];
}

type Ran = Extract<Eligibility, { status: 'RUNNABLE' }>;
export type RelationshipResult =
  | { status: 'RAN'; relationship: Ran['relationship']; healthDomains: string[]; limitations: string; reviewOverdue: boolean; features: FeatureSet; analyses: AnalysisResult[]; recordedOnTime?: OnTime[] }
  | Extract<Eligibility, { status: 'CANNOT_RUN' }>;

export type FeatureRun =
  | { status: 'NOT_AUTHORIZED'; reason: AuthorizationDenialReason | 'INVALID_WINDOW' }
  | {
      status: 'OK';
      datasetFingerprint: string;
      evaluationDate: string;
      window: DatasetWindow;
      /** Set only when her history was too long to hold whole: nothing before this day was used. */
      historyFrom: string | null;
      results: RelationshipResult[];
    };

/**
 * The relationship and feature engine (M11.2, ADR-083, CXI-022). For one owner: builds her consented dataset, asks which
 * approved relationships may run on it, computes each one's features, and asks the service for the analyses the
 * relationship declared (M11.3). Nothing is stored and there is no route; the
 * consent and access decisions are the data layer's. With no approved relationship it returns no result.
 */
@Injectable()
export class CrossConditionFeatureEngine {
  constructor(
    private readonly layer: CrossConditionDataLayer,
    private readonly catalog: RelationshipCatalog,
    private readonly intelligence: CrossConditionServiceClient,
  ) {}

  private readonly logger = new Logger(CrossConditionFeatureEngine.name);

  /**
   * One request holds every test of the run, so that they are corrected together (plan D5). Only numbers are sent. A
   * failure of the service leaves every analysis `UNAVAILABLE` and nothing else changes.
   */
  private async analyse(pending: Pending[]): Promise<void> {
    const ready = pending.filter((item): item is Pending & { prepared: Prepared & { test: WireTest } } => item.prepared.test !== null);
    if (ready.length === 0) return;
    if (ready.length > MAX_TESTS) {
      for (const { into } of ready) into.status = 'NOT_RUN';
      return;
    }
    const tests = ready.map((item) => item.prepared.test);
    const body = buildAnalysesRequest(tests);
    try {
      const results = validateAnalysesResponse(await this.intelligence.postJson({ path: ANALYSES_PATH, body }), body, tests);
      ready.forEach(({ into, tallies }, i) => {
        const result = into.analysis.type === 'exposure' ? inBothHalves(results[i], tallies!) : results[i];
        into.status = 'DONE';
        into.result = result;
        into.limitations = [...limitationsOf(into.analysis, result), ...(into.alsoRecorded ? [TOGETHER_IS_NOT_CAUSE] : [])];
        if (result.verdict === 'NO_CLEAR_DIFFERENCE' || result.verdict === NOT_IN_BOTH) into.checked = 'NO_CLEAR_DIFFERENCE';
      });
    } catch (error) {
      // the class of the failure only: never a request, a response or anything about her
      this.logger.warn({ msg: 'cross-condition analyses unavailable', error: error instanceof Error ? error.name : 'unknown' });
      for (const { into } of ready) into.status = 'UNAVAILABLE';
    }
  }

  async compute(ownerId: string, window: DatasetWindow, evaluationDate: string): Promise<FeatureRun> {
    if (!validWindow(window)) return { status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW' };
    const built = await this.layer.build(ownerId, { from: HISTORY_FROM, to: evaluationDate }, evaluationDate);
    if (built.status !== 'OK') return { status: 'NOT_AUTHORIZED', reason: built.reason };

    const { dataset } = built;
    const historyFrom = dataset.quality.truncated ? dataset.quality.effectiveWindow.from : null;
    const covered = historyFrom !== null && historyFrom > window.from ? { from: historyFrom, to: window.to } : window;
    const pending: Pending[] = [];
    const results = (await this.catalog.eligible(dataset.quality.domains, evaluationDate)).map((item): RelationshipResult => {
      if (item.status === 'CANNOT_RUN') return item;
      // when a record was entered is read only for a stored finding (M11.5, G7)
      return this.prepareOne(item, dataset, covered, evaluationDate, pending, new Map());
    });
    await this.analyse(pending);
    return { status: 'OK', datasetFingerprint: dataset.header.fingerprint!, evaluationDate, window, historyFrom, results };
  }

  /** One runnable relationship over a dataset already built (M11.4): the same features and analyses as a whole run. */
  async one(item: Ran, dataset: CxiDataset, window: DatasetWindow, evaluationDate: string, recorded: ReadonlyMap<string, string>): Promise<Extract<RelationshipResult, { status: 'RAN' }>> {
    const pending: Pending[] = [];
    const result = this.prepareOne(item, dataset, window, evaluationDate, pending, recorded);
    await this.analyse(pending);
    return result;
  }

  private prepareOne(item: Ran, dataset: CxiDataset, covered: DatasetWindow, evaluationDate: string, pending: Pending[], recorded: ReadonlyMap<string, string>): Extract<RelationshipResult, { status: 'RAN' }> {
      const features = computeFeatures(item.spec, dataset, covered, evaluationDate);
      // below the relationship's minimum nothing is analysed either
      const analyses = features.status !== 'COMPUTED' ? [] : item.spec.analyses.map((analysis): AnalysisResult => {
        const prepared = prepare(analysis, item.spec, dataset, covered, evaluationDate);
        const sent = prepared.test;
        const sample = sent?.kind === 'exposure' ? { eventDays: sent.days_with_event, eventDaysInside: sent.days_with_event_in, days: sent.days, daysInside: sent.days_in } : null;
        const into: AnalysisResult = { analysis, rule: { key: item.relationship.key, version: item.relationship.version }, sample, status: 'NOT_ENOUGH_DATA', periods: prepared.periods, excludedCycles: prepared.excludedCycles, unit: prepared.unit, result: null, limitations: limitationsOf(analysis, null) };
        // counts made here, with nothing to ask the service (M11.5 stage B)
        if (analysis.type === 'cycle-lengths' || analysis.type === 'before-after') {
          const result: LocalResult =
            analysis.type === 'cycle-lengths'
              ? { kind: 'cycle-lengths', ...cycleLengthsOf(analysis, dataset, covered, evaluationDate) }
              : { kind: 'before-after', changes: beforeAfterOf(analysis, item.spec, dataset, covered, evaluationDate) };
          const told = result.kind === 'cycle-lengths' ? result.cycles > 0 : result.changes.some((change) => 'before' in change);
          into.status = told ? 'DONE' : 'NOT_ENOUGH_DATA';
          into.periods = result.kind === 'cycle-lengths' ? result.cycles : result.changes.length;
          into.result = result;
          return into;
        }
        if (analysis.type !== 'exposure' && analysis.type !== 'recurrence') {
          pending.push({ into, prepared });
          return into;
        }
        // M11.5: what must hold before anything is said about a window of her cycle
        const tallies = cycleTallies(analysis, item.spec, dataset, covered, evaluationDate);
        if (analysis.alsoRecorded) into.alsoRecorded = alsoRecordedOf(analysis, dataset, covered, evaluationDate);
        if (analysis.alsoRecorded) into.limitations = [...into.limitations, TOGETHER_IS_NOT_CAUSE];
        if (analysis.type === 'exposure') {
          const short = tallies.length ? shortfallOf(analysis, tallies) : null;
          if (short) {
            into.reason = short;
            into.needed = neededFor(analysis, short, tallies, tallies.length);
          } else pending.push({ into, prepared, tallies });
          return into;
        }
        const occasions = occasionsOf(analysis, item.spec, dataset, covered, evaluationDate);
        if (occasions.length === 0) return into;
        into.periods = occasions.length;
        const short = shortfallOf(analysis, tallies, occasions.length);
        if (short) {
          into.reason = short;
          into.needed = neededFor(analysis, short, tallies, occasions.length);
          return into;
        }
        // counts only: nothing to ask the service
        into.status = 'DONE';
        const count = recurrenceOf(analysis, occasions);
        into.result = { kind: 'recurrence', ...count, ...(analysis.changes ? { changes: changeSplits(analysis.changes, occasions, dataset, evaluationDate) } : {}) };
        // counted out of fewer times than the rule asks: not yet checked
        const more = moreCycles(analysis, occasions.length);
        if (more) into.needed = more;
        else if (!count.stated) into.checked = 'NO_CLEAR_DIFFERENCE';
        return into;
      });
      const onTime = features.status === 'COMPUTED' ? onTimeOf(item.spec, dataset, covered, evaluationDate, recorded) : null;
      return { status: 'RAN', relationship: item.relationship, healthDomains: item.healthDomains, limitations: item.limitations, reviewOverdue: item.reviewOverdue, features, analyses, ...(onTime ? { recordedOnTime: onTime } : {}) };
  }
}
