import type { AnalysisRunInput, AnalysisRunOutput, JsonObject, ServiceAnalysisDefinition } from '../findings/analysis-definition.js';
import {
  ANALYTICS_CYCLE_COLUMNS, ANALYTICS_OBSERVATION_COLUMNS, CYCLE_PATTERNS_PATH, buildAnalyticsRequest, rowsFromRunInput,
} from './analytics-request.js';
import { validatePatternsResponse, type ValidatedPatterns } from './analytics-response.js';
import { IntelligenceClient } from './intelligence-client.js';
import { patternsTrace } from './service-trace.js';
import { PREGNANCY_COLUMNS } from './reproductive-request.js';

export const CYCLE_PATTERNS_ANALYSIS_KEY = 'cycle-patterns';

/** One finding slot per pattern kind (plan section 3.2): the finding type is the kind's code in lower case. */
export const PATTERN_FINDING_TYPES = {
  'recurring-short-cycles': 'RECURRING_SHORT_CYCLES',
  'recurring-long-cycles': 'RECURRING_LONG_CYCLES',
  'recurring-spotting-timing': 'RECURRING_SPOTTING_TIMING',
} as const;
type PatternFindingType = keyof typeof PATTERN_FINDING_TYPES;

/** Scenario files under contracts/intelligence/fixtures/cycle-analytics replayed against the real service in CI. */
export const PATTERN_CONTRACT_FIXTURES = ['recurring-long-cycles', 'recurring-short-cycles', 'recurring-spotting', 'steady-ten-cycles', 'two-cycles', 'spotting-without-period-end'] as const;

/** Fixed statement attached to every pattern: it describes her own history only. */
export const PATTERN_LIMITATION = 'DESCRIBES_HER_OWN_RECORDED_HISTORY_ONLY';

export function toPatternOutput(validated: ValidatedPatterns, findingType: string): AnalysisRunOutput {
  const kind = PATTERN_FINDING_TYPES[findingType as PatternFindingType];
  const found = validated.results.find((item) => item.kind === kind);
  if (!kind || !found) throw new Error(`Unknown pattern finding type ${findingType}`);
  const quality: JsonObject = { engineStatus: validated.status, engineVersion: validated.engineVersion, cyclesConsidered: found.cyclesConsidered, occurrences: found.occurrences };
  const limitations = [PATTERN_LIMITATION, ...validated.limitations];
  if (found.status === 'INSUFFICIENT_DATA') {
    return {
      outcome: 'INSUFFICIENT_DATA',
      reasons: ['NOT_ENOUGH_RECORDS'],
      dataQuality: quality,
      missingInformation: ['More recorded cycles'],
      limitations,
      uncertainty: { level: 'NOT_ESTIMATED' },
    };
  }
  return {
    outcome: 'RESULT',
    result: {
      kind: found.kind,
      present: found.status === 'PRESENT',
      occurrences: found.occurrences,
      cyclesConsidered: found.cyclesConsidered,
      usualRangeLowDays: found.usualRangeLowDays,
      usualRangeHighDays: found.usualRangeHighDays,
      cycleDayFrom: found.cycleDayFrom,
      cycleDayTo: found.cycleDayTo,
      evidenceRecordIds: found.evidenceRecordIds,
      evidenceObservationIds: found.evidenceObservationIds,
      parameters: validated.parameters,
      engineVersion: validated.engineVersion,
    },
    dataQuality: quality,
    missingInformation: [],
    limitations,
    uncertainty: { basis: 'DESCRIPTIVE_PERSONAL_RELATIVE', coverageClaimed: false },
  };
}

/**
 * Recurring patterns in her own cycle history (REP-036): cycles that are often short or long for her, and spotting
 * that recurs at a similar point of her cycle. Needs her CYCLE_INSIGHTS consent (checked before anything is read). It
 * reads no notes and declares no rule: the parameters are engineering choices stated in every result, relative to her
 * own history, not clinical thresholds. Every byte of the service's answer is validated before it is stored.
 */
export function createCyclePatternsAnalysis(client: IntelligenceClient): ServiceAnalysisDefinition {
  return {
    key: CYCLE_PATTERNS_ANALYSIS_KEY,
    version: 1,
    runner: 'SERVICE',
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: Object.keys(PATTERN_FINDING_TYPES),
    purpose: 'CYCLE_INSIGHTS',
    scopes: ['REPRODUCTIVE_HEALTH', 'INTELLIGENCE_INSIGHTS'],
    rules: [],
    contractFixtures: PATTERN_CONTRACT_FIXTURES,
    async collect(context) {
      await context.readTable('CycleRecord', { columns: ANALYTICS_CYCLE_COLUMNS });
      await context.readTable('Pregnancy', { columns: PREGNANCY_COLUMNS });
      await context.readTable('ReproductiveObservation', { columns: ANALYTICS_OBSERVATION_COLUMNS });
    },
    async runAsync(input: AnalysisRunInput, trace) {
      const request = buildAnalyticsRequest(rowsFromRunInput(input), input.evaluationDate, { kind: 'PATTERNS' });
      const response = await client.postJson({ path: CYCLE_PATTERNS_PATH, body: request.body });
      const validated = validatePatternsResponse(response, {
        raw: request.body, analysisDate: input.evaluationDate, cycleRecordIds: request.cycleRecordIds, observationIds: request.observationIds, rule: null,
      });
      const output = toPatternOutput(validated, input.findingType);
      const said = patternsTrace(response, PATTERN_FINDING_TYPES[input.findingType as PatternFindingType], request);
      if (said) trace?.(said);
      return output;
    },
  };
}
