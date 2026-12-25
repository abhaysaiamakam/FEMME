import type { AiCategory } from '../../generated/prisma/client.js';

/**
 * The decision hierarchy (M13.2 plan D11, INT-013): permissions, then safety, then deterministic calculation, then stored findings,
 * then validated machine learning, then generative AI, then personalisation. A statement from a lower layer that contradicts a higher
 * one, or that rests on a kind of record she did not allow, is **dropped** and the drop is reported. Today only some layers produce
 * statements (records and findings; the generative layer will in M13.4); the function does not care which.
 */
export const LAYERS = ['PERMISSIONS', 'SAFETY', 'DETERMINISTIC', 'FINDINGS', 'ML', 'GENERATIVE', 'PERSONALISATION'] as const;
export type Layer = (typeof LAYERS)[number];

export interface Assertion {
  layer: Layer;
  /** What it is about: two statements with the same key are about the same thing. */
  key: string;
  /** What it says about it. Two statements with the same key and a different value contradict each other. */
  value: string;
  /** The kinds of records it rests on. */
  categories?: readonly AiCategory[];
  id?: string;
}

export type DropReason = 'CATEGORY_NOT_ALLOWED' | 'CONTRADICTED_BY_HIGHER_LAYER';

export interface Resolution {
  kept: Assertion[];
  dropped: Array<{ assertion: Assertion; reason: DropReason; by?: Layer }>;
}

const rankOf = (layer: Layer) => LAYERS.indexOf(layer);

export function resolveLayers(assertions: readonly Assertion[], excluded: ReadonlySet<AiCategory>): Resolution {
  const dropped: Resolution['dropped'] = [];
  const allowed: Assertion[] = [];
  for (const assertion of assertions) {
    // permissions win over everything: nothing that rests on an excluded kind survives, whatever its layer
    if (assertion.categories?.some((category) => excluded.has(category))) dropped.push({ assertion, reason: 'CATEGORY_NOT_ALLOWED', by: 'PERMISSIONS' });
    else allowed.push(assertion);
  }
  const winners = new Map<string, Assertion>();
  for (const assertion of allowed) {
    const current = winners.get(assertion.key);
    if (!current || rankOf(assertion.layer) < rankOf(current.layer)) winners.set(assertion.key, assertion);
  }
  const kept: Assertion[] = [];
  for (const assertion of allowed) {
    const winner = winners.get(assertion.key)!;
    // agreeing with the highest layer that spoke is no conflict; contradicting it is
    if (assertion.value === winner.value) kept.push(assertion);
    else dropped.push({ assertion, reason: 'CONTRADICTED_BY_HIGHER_LAYER', by: winner.layer });
  }
  return { kept, dropped };
}
