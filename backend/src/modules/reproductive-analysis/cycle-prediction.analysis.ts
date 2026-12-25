import { Prisma } from '../../generated/prisma/client.js';
import type { AnalysisRunInput, JsonObject, ProjectedFinding, ServiceAnalysisDefinition } from '../findings/analysis-definition.js';
import { IntelligenceClient } from './intelligence-client.js';
import { CONTRACEPTION_COLUMNS, CYCLE_COLUMNS, PREGNANCY_COLUMNS, buildReproductiveRequest } from './reproductive-request.js';
import { validateReproductiveResponse } from './reproductive-response.js';
import { predictionTrace } from './service-trace.js';

export const CYCLE_PREDICTION_ANALYSIS_KEY = 'cycle-prediction';
export const NEXT_PERIOD_FINDING_TYPE = 'next-period';
export const ANALYSIS_PATH = '/internal/v1/reproductive/analyses';

/** Scenario files under contracts/intelligence/fixtures/reproductive replayed against the real service in CI. */
export const CONTRACT_FIXTURES = [
  'steady-ten-cycles', 'steady-late-period', 'lengthening-fourteen-cycles', 'alternating-sixteen-cycles', 'unlogged-period',
  'three-cycles', 'too-little-history', 'pregnancy', 'hormonal-contraception', 'unverified-records',
] as const;

/**
 * Writes the prediction row of a generated finding in the same transaction as the finding (REP-039): the row is a
 * projection, linked by `findingId`, so its currency is always the finding's. A withheld outcome writes nothing.
 */
export async function projectPrediction(transaction: Prisma.TransactionClient, finding: ProjectedFinding): Promise<void> {
  if (finding.output.outcome !== 'RESULT') return;
  const result = finding.output.result as JsonObject & {
    predictedDate: string;
    observedCoverage: number | null;
    engineVersion: string;
    evidenceRecordIds: string[];
  };
  const latestEvidence = result.evidenceRecordIds[result.evidenceRecordIds.length - 1];

  await transaction.cyclePrediction.create({
    data: {
      userId: finding.userId,
      findingId: finding.id,
      type: 'NEXT_PERIOD',
      predictedDate: new Date(`${result.predictedDate}T00:00:00.000Z`),
      confidence: result.observedCoverage === null ? null : new Prisma.Decimal(result.observedCoverage.toFixed(4)),
      algorithmVersion: result.engineVersion,
      metadata: result as Prisma.InputJsonObject,
      cycleRecordId: latestEvidence ?? null,
      source: 'SYSTEM_GENERATED',
      verification: 'UNVERIFIED',
      inputChannel: 'SYSTEM',
    },
  });
}

/**
 * The first real analysis (M7.2): the next period, calculated by the intelligence service from her own records.
 * Consent and scopes are checked by the findings compute service before this reads anything (INT-005). It reads
 * only the columns the service needs (never notes), and every byte the service returns is validated before it is
 * stored (plan §3.2). It declares no rule: the engine's thresholds are statistical choices on her own data, not
 * clinical content (plan §4); anything clinical is a registry rule and a later analysis.
 */
export function createCyclePredictionAnalysis(client: IntelligenceClient): ServiceAnalysisDefinition {
  return {
    key: CYCLE_PREDICTION_ANALYSIS_KEY,
    version: 1,
    runner: 'SERVICE',
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: [NEXT_PERIOD_FINDING_TYPE],
    purpose: 'CYCLE_PREDICTION',
    scopes: ['REPRODUCTIVE_HEALTH', 'INTELLIGENCE_INSIGHTS'],
    rules: [],
    contractFixtures: CONTRACT_FIXTURES,
    async collect(context) {
      await context.readTable('CycleRecord', { columns: CYCLE_COLUMNS });
      await context.readTable('Pregnancy', { columns: PREGNANCY_COLUMNS });
      await context.readTable('ContraceptionPeriod', { columns: CONTRACEPTION_COLUMNS });
    },
    async runAsync(input: AnalysisRunInput, trace) {
      const request = buildReproductiveRequest(input);
      const response = await client.postJson({ path: ANALYSIS_PATH, body: request.body });
      const output = validateReproductiveResponse(response, { raw: request.body, analysisDate: input.evaluationDate, cycleRecordIds: request.cycleRecordIds });
      const said = predictionTrace(response, request.cycleRecordIds);
      if (said) trace?.(said);
      return output;
    },
    project: projectPrediction,
  };
}
