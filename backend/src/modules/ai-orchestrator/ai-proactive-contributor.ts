import { Injectable } from '@nestjs/common';

import type { AiCategory } from '../../generated/prisma/client.js';
import { ProactiveService } from '../proactive/proactive.service.js';
import type { KindKey } from '../proactive/proactive-kinds.js';
import type { AiContextContributor, ContributorInput, ContributorResult } from './ai-contributor.js';
import type { AiFact } from './ai-facts.js';

/** The kinds of records an item is about, so it is shown to FEMME AI only when she allowed it to read that kind (M14.4 D33). */
const CATEGORY: Readonly<Record<KindKey, AiCategory>> = {
  NOTICE_CHANGE: 'CONDITIONS', REVIEW_PATTERN: 'CONDITIONS', ANALYSIS_READY: 'CONDITIONS', MORE_NEEDED: 'CONDITIONS', PATTERN_HEADS_UP: 'CONDITIONS', ROUTINE_CHANGE: 'BEHAVIOUR', FOLLOW_UP_EPISODE: 'CONDITIONS', INCOMPLETE_RECORD: 'REPRODUCTIVE', UPCOMING_EXPECTED: 'REPRODUCTIVE',
  DOCUMENT_REVIEW_PENDING: 'LABS_AND_DOCUMENTS', MEDICATION_LIST_CHECK: 'MEDICATIONS', MILESTONE_EDUCATION: 'PROFILE', GOAL_PROGRESS: 'PROFILE', APPOINTMENT_PREP: 'PROFILE', PERIODIC_SUMMARY: 'PROFILE',
};

/** She is asking what FEMME noticed or pointed out, or what to look at today (English, Hindi, Telugu, Kannada). Anything else gets no items. */
export const ASKS_ABOUT_OBSERVATIONS = /\b(?:notice[ds]?|point(?:ed|ing|s)? out|observations?|flagged|what should i (?:look at|check)|look at today|anything (?:new|worth)|worth (?:a look|looking))\b|आपने क्या देखा|क्या देखना चाहिए|ఏమి గమనించారు|ఈరోజు ఏమి చూడాలి|ನೀವು ಏನು ಗಮನಿಸಿದ್ದೀರಿ|ಇಂದು ಏನು ನೋಡಬೇಕು/i;

/**
 * What FEMME pointed out to her (M14.4 stage F, D33): the items she was shown and have not yet ended, each as one plain statement in the
 * fixed wording (never a value of hers) beside the reference to the item, so FEMME AI can explain **only what was actually raised** and the
 * finding or records behind it through the usual pipeline. Given only when she asks about it, only for kinds of records she allowed, and it
 * never creates, ranks or sends an item.
 */
@Injectable()
export class ProactiveContributor implements AiContextContributor {
  readonly id = 'proactive-items';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'PROFILE', 'BEHAVIOUR'] as const;

  constructor(private readonly proactive: ProactiveService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!ASKS_ABOUT_OBSERVATIONS.test(input.question)) return { facts: [] };
    const { items } = await this.proactive.list(input.userId, { active: true, limit: 5, language: 'en' });
    const facts: Array<Omit<AiFact, 'token'>> = [];
    for (const item of items) {
      const category = CATEGORY[item.kind as KindKey];
      if (!category || !input.raw.used.includes(category)) continue;
      facts.push({
        category, origin: 'DERIVED', rank: 1, domain: 'proactive', kind: 'OBSERVATION_RAISED',
        text: `FEMME pointed out on ${new Date(item.createdAt).toISOString().slice(0, 10)}: ${item.title} ${item.lines[0]} ${item.why}`,
        when: new Date(item.createdAt).toISOString().slice(0, 10), ref: { table: 'ProactiveObservation', id: item.id, revision: item.version },
        provenance: { source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, flags: [],
      });
    }
    return { facts, limits: facts.length === 0 ? ['FEMME had not pointed anything out that is still waiting.'] : [] };
  }
}
