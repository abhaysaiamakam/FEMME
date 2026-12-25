import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { CrossConditionDataLayer } from '../cross-condition/cross-condition-data-layer.service.js';
import type { CxiDataset } from '../cross-condition/dataset.types.js';
import { dayInterval } from '../cross-condition/time-alignment.js';
import { CrossConditionServiceClient } from '../cross-condition/relationship/analysis-service-client.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { buildDiscoveryRequest, DISCOVERY_PATH, PAIR_CODES, validateDiscoveryResponse, type WireSearch } from './discovery-client.js';
import { DISCOVERY_RULE_KEY, parseSearch, type DiscoverySpec, type SearchMode } from './discovery-contract.js';
import { discoveryNumbers, type DiscoveryNumbers } from './discovery-inputs.js';
import { searchModeNow, statedLongEnough, undatedPregnancy } from './eligibility.js';

export { searchModeNow, statedLongEnough, undatedPregnancy };

export interface FoundPair {
  first: string;
  second: string;
  code: (typeof PAIR_CODES)[number];
  events: number;
  hits: number;
  days: number;
  windowDays: number;
}

export type SearchOutcome =
  | { status: 'NO_APPROVED_SEARCH' | 'EVIDENCE_RETIRED' | 'DEFINITION_UNUSABLE' | 'NOT_PERMITTED' | 'NOT_ELIGIBLE' }
  | { status: WireSearch['status']; ruleVersionId: string; evaluationDate: string; look: number; pairsSearched: number; results: FoundPair[] };

const DAY_MS = 86_400_000;

/** The days searched: from 1 January nine years back, so that the start moves once a year and not every day. */
export function searchWindow(evaluationDate: string): { from: string; to: string } {
  return { from: `${Number(evaluationDate.slice(0, 4)) - 9}-01-01`, to: evaluationDate };
}

/** Every record type the answer depends on: without her periods or pregnancies the checks cannot be made. */
export function neededDomains(spec: DiscoverySpec): ReadonlySet<string> {
  return new Set(['cycles', 'pregnancy', 'symptoms', ...(spec.cycling ? ['contraception'] : []), ...spec.inputs.map((input) => input.domain)]);
}

/** A period recorded after the day she states: her records and the statement disagree, so she is not searched. */
export function periodSince(dataset: CxiDataset, lastPeriodOn: string): boolean {
  return dataset.spans.some((span) => span.domain === 'cycles' && span.start !== null && dayInterval(span.start).last > lastPeriodOn);
}

export type Definition =
  | { status: 'READY'; rule: { id: string; key: string; version: number }; spec: DiscoverySpec }
  | { status: 'NO_APPROVED_SEARCH' | 'EVIDENCE_RETIRED' | 'DEFINITION_UNUSABLE' };

/**
 * The search of one woman's own records over the approved list of pairs (M11.6). Without an approved definition nothing
 * of hers is read. `search` stores nothing and no route calls it; what she sees is the finding, which asks only with her
 * opt-in (plan D7, P5). Staff never call it.
 */
@Injectable()
export class PatternDiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RuleRegistryService,
    private readonly layer: CrossConditionDataLayer,
    private readonly intelligence: CrossConditionServiceClient,
  ) {}

  /** The approved definition in effect on the date, or why there is none to use. */
  async definition(evaluationDate: string): Promise<Definition> {
    const rule = await this.rules.approvedMethod(DISCOVERY_RULE_KEY);
    if (!rule || (rule.effectiveFrom && rule.effectiveFrom.toISOString().slice(0, 10) > evaluationDate)) return { status: 'NO_APPROVED_SEARCH' };
    if (rule.evidenceRetired) return { status: 'EVIDENCE_RETIRED' };
    const parsed = parseSearch(rule.requiredInputs, rule.parameters);
    if (!parsed.ok) return { status: 'DEFINITION_UNUSABLE' };
    return { status: 'READY', rule: { id: rule.id, key: rule.key, version: rule.version }, spec: parsed.spec };
  }

  /** Asks the service about an assembled dataset: day numbers and positions only. */
  async ask(spec: DiscoverySpec, version: number, dataset: CxiDataset, evaluationDate: string, mode: SearchMode, lastPeriodOn: string | null): Promise<{ answer: WireSearch; numbers: DiscoveryNumbers }> {
    const numbers = discoveryNumbers(spec, dataset, searchWindow(evaluationDate), evaluationDate, mode, lastPeriodOn);
    const body = buildDiscoveryRequest(spec, version, numbers);
    const answer = validateDiscoveryResponse(await this.intelligence.postJson({ path: DISCOVERY_PATH, body }), body, spec);
    return { answer, numbers };
  }

  async search(userId: string, evaluationDate = new Date().toISOString().slice(0, 10)): Promise<SearchOutcome> {
    const definition = await this.definition(evaluationDate);
    if (definition.status !== 'READY') return { status: definition.status };
    const { spec, rule } = definition;

    // the permission first, then which way she is searched, and only then anything else of hers
    if (!(await this.layer.permitted(userId))) return { status: 'NOT_PERMITTED' };
    const mode = await searchModeNow(this.prisma, userId, spec, evaluationDate);
    if (mode === null) return { status: 'NOT_ELIGIBLE' };
    const built = await this.layer.build(userId, searchWindow(evaluationDate), evaluationDate);
    if (built.status !== 'OK') return { status: 'NOT_PERMITTED' };
    const needed = neededDomains(spec);
    if (built.dataset.quality.domains.some((report) => needed.has(report.domain) && report.status !== 'READ')) return { status: 'NOT_PERMITTED' };

    const { answer } = await this.ask(spec, rule.version, built.dataset, evaluationDate, mode, mode === 'PAST_MENOPAUSE' ? await this.statement(userId) : null);
    return {
      status: answer.status,
      ruleVersionId: rule.id,
      evaluationDate,
      look: answer.look,
      pairsSearched: answer.results.length,
      results: answer.results.map((pair) => ({
        first: spec.inputs[pair.first].name,
        second: spec.inputs[pair.second].name,
        code: pair.code,
        events: pair.events,
        hits: pair.hits,
        days: pair.days,
        windowDays: pair.window_days,
      })),
    };
  }

  /** The day of her last period as she states it, or null when she has not. */
  async statement(userId: string): Promise<string | null> {
    const row = await this.prisma.periodsStoppedStatement.findUnique({ where: { userId }, select: { lastPeriodOn: true } });
    return row ? row.lastPeriodOn.toISOString().slice(0, 10) : null;
  }

  /** The calendar day of a day number of the search made on this date. */
  static dayAt(evaluationDate: string, dayNumber: number): string {
    return new Date(Date.parse(`${searchWindow(evaluationDate).from}T00:00:00.000Z`) + dayNumber * DAY_MS).toISOString().slice(0, 10);
  }
}
