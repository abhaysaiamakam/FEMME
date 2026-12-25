import type { AnalysisRunOutput, RegisteredAnalysis } from './analysis-definition.js';
import { canonicalize, containsMalformedUnicode, containsNul, exceedsDepth } from './canonical-json.js';
import { INSUFFICIENT_REASONS } from './findings.constants.js';

export class AnalysisOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnalysisOutputError';
  }
}

/** The store accepts results nested at most this deep (an output is the finding's result, quality and uncertainty). */
export const MAX_OUTPUT_DEPTH = 20;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * An analysis's output is checked before anything is stored, with the same limits the database enforces,
 * so a defective analysis fails clearly and nothing partial is written. NUL characters are refused (TD-75).
 */
export function assertValidOutput(definition: RegisteredAnalysis, findingType: string, output: AnalysisRunOutput): void {
  const fail = (reason: string): never => {
    throw new AnalysisOutputError(`Analysis ${definition.key}@${definition.version} produced an invalid output: ${reason}`);
  };
  if (!definition.findingTypes.includes(findingType)) fail('finding type is not declared');
  if (!isObject(output)) return fail('not an object');
  if (output.outcome !== 'RESULT' && output.outcome !== 'INSUFFICIENT_DATA') fail('unknown outcome');
  // Depth first: every later check recurses, and a hostile depth must not overflow the stack.
  if (exceedsDepth(output, MAX_OUTPUT_DEPTH)) fail('is nested too deeply');
  if (!isObject(output.dataQuality) || !isObject(output.uncertainty)) fail('data quality and uncertainty are required objects');
  if (!Array.isArray(output.missingInformation) || !Array.isArray(output.limitations)) fail('missing information and limitations are required lists');
  if (output.missingInformation.length > 100 || output.limitations.length > 100) fail('lists are too long');
  for (const item of [...output.missingInformation, ...output.limitations]) if (typeof item !== 'string' || item.trim() === '') fail('list entries must be non-empty text');
  if (output.limitations.length === 0) fail('limitations are required (every finding states its limits)');
  if (output.missingInformation.join('\n').length > 20_000 || output.limitations.join('\n').length > 20_000) fail('lists are too large');
  if (canonicalize(output.dataQuality).length > 16_000 || canonicalize(output.uncertainty).length > 8_000) fail('quality or uncertainty is too large');
  if (containsNul(output)) fail('contains a NUL character');
  if (containsMalformedUnicode(output)) fail('contains text that is not well-formed Unicode');

  if (output.outcome === 'RESULT') {
    if (!isObject(output.result)) fail('a result must be an object');
    if (canonicalize(output.result).length > 65_000) fail('result is too large');
    if ('reasons' in output) fail('a result has no insufficiency reasons');
  } else {
    if (!Array.isArray(output.reasons) || output.reasons.length === 0 || output.reasons.length > 10) fail('insufficient data needs one to ten reasons');
    for (const reason of output.reasons) if (!(INSUFFICIENT_REASONS as readonly string[]).includes(reason)) fail(`unknown reason ${String(reason)}`);
    if ('result' in output) fail('insufficient data has no result');
  }
}
