import type { Prisma } from '../../generated/prisma/client.js';
import type { AnalysisRunInput, JsonObject, ProjectedFinding, ServiceAnalysisDefinition } from '../findings/analysis-definition.js';
import { ANALYSIS_PATH } from './cycle-prediction.analysis.js';
import { buildFertilityRequest, OBSERVATION_COLUMNS } from './fertility-request.js';
import { validateFertilityResponse } from './fertility-response.js';
import { IntelligenceClient } from './intelligence-client.js';
import { CONTRACEPTION_COLUMNS, CONTRACEPTION_END_PRECISION, CYCLE_COLUMNS, PREGNANCY_COLUMNS } from './reproductive-request.js';

export const FERTILITY_ANALYSIS_KEY = 'fertility-estimate';
export const OVULATION_FINDING_TYPE = 'ovulation-estimate';

/** Scenario files replayed against the real service in CI (the fertility ones; the parameters in them are synthetic). */
export const FERTILITY_CONTRACT_FIXTURES = [
  'fertility-calendar-only', 'fertility-temperature-shift', 'fertility-ovulation-test', 'fertility-withheld', 'fertility-pregnancy', 'fertility-contraception',
] as const;

interface EstimateResult extends JsonObject {
  ovulation: { date: string; band: { lower: string; upper: string } };
  fertileWindow: { start: { date: string; band: { lower: string; upper: string } }; end: { date: string; band: { lower: string; upper: string } } };
  engineVersion: string;
  evidenceRecordIds: string[];
}

/**
 * Writes the three prediction rows (ovulation, window start, window end) of a generated finding in its transaction
 * (REP-039). Confidence stays empty: the bands are a rule's stated spread and claim no coverage.
 */
export async function projectFertility(transaction: Prisma.TransactionClient, finding: ProjectedFinding): Promise<void> {
  if (finding.output.outcome !== 'RESULT') return;
  const result = finding.output.result as EstimateResult;
  const rows = [
    { type: 'OVULATION' as const, part: result.ovulation },
    { type: 'FERTILE_WINDOW_START' as const, part: result.fertileWindow.start },
    { type: 'FERTILE_WINDOW_END' as const, part: result.fertileWindow.end },
  ];
  for (const { type, part } of rows) {
    await transaction.cyclePrediction.create({
      data: {
        userId: finding.userId,
        findingId: finding.id,
        type,
        predictedDate: new Date(`${part.date}T00:00:00.000Z`),
        confidence: null,
        algorithmVersion: result.engineVersion,
        metadata: { ...result, band: part.band } as Prisma.InputJsonObject,
        cycleRecordId: result.evidenceRecordIds[0] ?? null,
        source: 'SYSTEM_GENERATED',
        verification: 'UNVERIFIED',
        inputChannel: 'SYSTEM',
      },
    });
  }
}

/**
 * Ovulation and fertile-window estimates (REP-040). Every number comes from an approved registry rule, pinned to
 * the finding (`rule` is that rule's key and version, resolved by the registrar when the application starts); there
 * is no default and no code path that runs without one. Until a clinical reviewer approves such a rule this analysis
 * is not registered at all.
 */
export function createFertilityAnalysis(client: IntelligenceClient, rule: { key: string; version: number }): ServiceAnalysisDefinition {
  return {
    key: FERTILITY_ANALYSIS_KEY,
    version: rule.version,
    runner: 'SERVICE',
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: [OVULATION_FINDING_TYPE],
    purpose: 'CYCLE_PREDICTION',
    scopes: ['REPRODUCTIVE_HEALTH', 'INTELLIGENCE_INSIGHTS'],
    rules: [{ key: rule.key, version: rule.version }],
    contractFixtures: FERTILITY_CONTRACT_FIXTURES,
    async collect(context) {
      await context.readTable('CycleRecord', { columns: CYCLE_COLUMNS });
      await context.readTable('Pregnancy', { columns: PREGNANCY_COLUMNS });
      await context.readTable('ContraceptionPeriod', { columns: [...CONTRACEPTION_COLUMNS, CONTRACEPTION_END_PRECISION] });
      await context.readTable('ReproductiveObservation', { columns: OBSERVATION_COLUMNS });
    },
    async runAsync(input: AnalysisRunInput) {
      const request = buildFertilityRequest(input);
      const response = await client.postJson({ path: ANALYSIS_PATH, body: request.body });
      return validateFertilityResponse(response, { raw: request.body, analysisDate: input.evaluationDate, recordIds: request.recordIds });
    },
    project: projectFertility,
  };
}
