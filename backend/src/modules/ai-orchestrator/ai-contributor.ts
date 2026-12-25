import type { AiCategory } from '../../generated/prisma/client.js';
import type { ExperienceContext } from '../experience/experience-context.service.js';
import type { CxiDataset } from '../cross-condition/dataset.types.js';
import type { AiFact, FactOrigin } from './ai-facts.js';
import type { FindingsContext } from './ai-findings-context.service.js';
import type { IdentifiedNeeds } from './ai-question.js';
import type { RawRetrieval } from './ai-retrieval.service.js';

/** Everything a contributor may look at for one request. Permissions were decided before it was called. */
export interface ContributorInput {
  userId: string;
  question: string;
  needs: IdentifiedNeeds;
  raw: RawRetrieval;
  /** The same records placed over the longer window; null when nothing was read. */
  wide: CxiDataset | null;
  findings: FindingsContext;
  /** Her settings and chosen preferences, read once for this request (M14.5): contributors that need them use this and do not read again. */
  experience: ExperienceContext;
}

export interface ContributorResult {
  facts: Array<Omit<AiFact, 'token'>>;
  /** What this contributor could not give, in plain words for the limits of the answer (counts, never a record). */
  limits?: string[];
}

/**
 * One way of adding to what FEMME AI is given, beyond the records themselves (plan strengthening, amendment 1). A future module (a
 * maternal tool, a wearable, a behaviour signal) joins the orchestrator by registering a contributor, not by changing the orchestrator.
 * The contract, which a conformance test holds every contributor to:
 * - it names the kinds of records it depends on (`categories`), or `null` for what rests on a consent of its own (her memory);
 * - it is called **only when at least one of those kinds is in use**, and returns nothing otherwise;
 * - every fact it returns has its own `origin`, a kind from its list (or none, for memory), and a reference to a record;
 * - it reads nothing itself outside the services it is given, and never calls a model.
 */
export interface AiContextContributor {
  readonly id: string;
  readonly origin: FactOrigin;
  readonly categories: readonly AiCategory[] | null;
  contribute(input: ContributorInput): Promise<ContributorResult>;
}

export const AI_CONTRIBUTORS = Symbol('AI_CONTRIBUTORS');

/** Whether a contributor should be called for this request. */
export function applies(contributor: AiContextContributor, used: readonly AiCategory[]): boolean {
  return contributor.categories === null || contributor.categories.some((category) => used.includes(category));
}
