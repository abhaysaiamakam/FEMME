import { BadRequestException, HttpStatus } from '@nestjs/common';

import { PARAMETERS_MAX_BYTES, PARAMETERS_MAX_DEPTH } from './rule-kinds.js';

/** Depth of a JSON value: scalars are 0, an object or array is 1 plus its deepest child. */
export function jsonDepth(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;
  const children = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return 1 + children.reduce<number>((deepest, child) => Math.max(deepest, jsonDepth(child)), 0);
}

/**
 * Guardrails for the opaque `parameters` object (plan D3): a plain object, at
 * most PARAMETERS_MAX_DEPTH levels deep and PARAMETERS_MAX_BYTES serialised.
 * The registry stores values; it does not interpret them.
 */
export function assertParametersAllowed(parameters: unknown): Record<string, unknown> {
  const fail = (message: string) =>
    new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'RULE_PARAMETERS_INVALID', message });
  if (parameters === undefined) return {};
  if (parameters === null || typeof parameters !== 'object' || Array.isArray(parameters)) throw fail('Parameters must be an object.');
  if (jsonDepth(parameters) > PARAMETERS_MAX_DEPTH) throw fail('Parameters are nested too deeply.');
  if (Buffer.byteLength(JSON.stringify(parameters), 'utf8') > PARAMETERS_MAX_BYTES) throw fail('Parameters are too large.');
  return parameters as Record<string, unknown>;
}
