import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import type { AiCategory } from '../../generated/prisma/client.js';
import { AiConversationsService } from '../ai-platform/ai-conversations.service.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { styleOf, type AiStyle } from './ai-style.js';
import { AI_CONTRIBUTORS, applies, type AiContextContributor } from './ai-contributor.js';
import { coverageLimits, coverageOf, type CategoryCoverage } from './ai-coverage.js';
import { arrange, linkFacts, type AiFact } from './ai-facts.js';
import { AiFindingsContext, type FindingDropReason, type FindingsContext } from './ai-findings-context.service.js';
import { resolveLayers, type Assertion } from './ai-layers.js';
import { INTENT_PROFILES, MAX_WINDOW_DAYS, carryOver, identifyNeeds, wordsOf, type HerNames, type IdentifiedNeeds } from './ai-question.js';
import { AiRetrievalService, type LeftOutReason, type RawRetrieval } from './ai-retrieval.service.js';
import { safetyPrecheck, screenLimit, type SafetyPrecheck, type ScreenSummary } from './ai-safety-precheck.js';

/** Engineering limits (plan D13). */
export const RECENT_TURNS = 10;
export const RECENT_TURN_CHARACTERS = 12_000;

export interface AiStep {
  step: string;
  outcome: 'OK' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  /** How many things the step produced, never what they were. */
  count?: number;
  /** A reference to what the step used, never content: the version of her experience settings (M14.5). */
  ref?: string;
  ms: number;
}

export interface AiContext {
  /** A random id for this request, never an account or record identifier. */
  requestId: string;
  safety: SafetyPrecheck;
  needs: IdentifiedNeeds;
  categories: { used: AiCategory[]; leftOut: Array<{ category: AiCategory; reason: LeftOutReason }> };
  facts: AiFact[];
  /** Facts that did not fit the limits. */
  dropped: number;
  /** The last turns of the conversation she named, oldest first; null when none was named, `[]` when it is not hers. */
  turns: Array<{ role: 'USER' | 'ASSISTANT'; content: string }> | null;
  findingsDropped: Array<{ findingId: string; reason: FindingDropReason }>;
  layersDropped: Array<{ key: string; reason: string; by?: string }>;
  /** What was there and what was not, kind by kind. */
  coverage: CategoryCoverage[];
  /** What FEMME AI cannot say about this request, in plain words. */
  limits: string[];
  window: { from: string; to: string };
  /** Which version of her experience settings this request used, and the style worked out from it (M14.5): the same one the home shows. */
  experience: { version: string; style: AiStyle };
  steps: AiStep[];
}

const elapsed = (from: number) => Date.now() - from;

/**
 * Assembles what FEMME AI would be given for one question (M13.2): the safety placeholder; her own condition and medicine names; the
 * kinds of records the question needs, its intent and its period; her authorised records as facts; her stored findings; what the
 * contributors add (her memory, the pregnancy dating, descriptive series, her cycle position); the last turns of her conversation; then
 * the hierarchy, the links between facts, the coverage and the limits. Permissions are read **at each call**. **It calls no model and
 * stores nothing**; the orchestrator wraps it with the trace and the audit event.
 */
@Injectable()
export class AiContextAssembler {
  private readonly logger = new Logger(AiContextAssembler.name);

  constructor(
    private readonly retrieval: AiRetrievalService,
    private readonly findings: AiFindingsContext,
    private readonly conversations: AiConversationsService,
    @Inject(AI_CONTRIBUTORS) private readonly contributors: readonly AiContextContributor[],
    private readonly experienceContext: ExperienceContextService,
  ) {}

  /** Her own condition and medicine names, so a question that names one is understood (plan D10). Only from kinds she allowed. */
  private async namesOf(userId: string): Promise<HerNames> {
    const read = await this.retrieval.retrieveRaw(userId, ['CONDITIONS', 'MEDICATIONS']);
    const labels = (domain: string) => [...new Set(read.facts.filter((fact) => fact.domain === domain && fact.subject).map((fact) => fact.subject!))];
    return { conditions: labels('conditions'), medications: labels('medications') };
  }

  private windowFor(needs: IdentifiedNeeds, today: string): { days: number; note: string | null } {
    const scope = needs.timeScope;
    if (scope && 'days' in scope) return { days: Math.min(scope.days, MAX_WINDOW_DAYS), note: null };
    if (scope) {
      const wanted = Math.max(Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${scope.sinceYear}-01-01T00:00:00Z`)) / 86_400_000), 1);
      return { days: Math.min(wanted, MAX_WINDOW_DAYS), note: wanted > MAX_WINDOW_DAYS ? `The question asks for records since ${scope.sinceYear}; only the last ${MAX_WINDOW_DAYS} days are used.` : null };
    }
    return { days: INTENT_PROFILES[needs.intent].windowDays, note: null };
  }

  async assemble(userId: string, input: { question: string; conversationId?: string }, screen?: ScreenSummary): Promise<AiContext> {
    const steps: AiStep[] = [];
    const step = async <T>(name: string, run: () => Promise<T>, summarise: (value: T) => Pick<AiStep, 'outcome' | 'count'>): Promise<T> => {
      const started = Date.now();
      try {
        const value = await run();
        steps.push({ step: name, ...summarise(value), ms: elapsed(started) });
        return value;
      } catch (error) {
        steps.push({ step: name, outcome: 'FAILED', ms: elapsed(started) });
        throw error;
      }
    };

    // her settings and chosen preferences, read once for the whole request: contributors and the style use this one reading
    const experienceStarted = Date.now();
    const experience = await this.experienceContext.read(userId);
    const style = styleOf({ interactionMode: experience.interactionMode, explanationDetail: experience.explanationDetail, chosen: experience.chosen });
    steps.push({ step: 'experience', outcome: 'OK', ref: experience.version, ms: elapsed(experienceStarted) });

    const safety = safetyPrecheck(input.question);
    const screened = screen !== undefined && (screen.state === 'MATCHED' || screen.reasons.includes('NO_PHRASE_MATCHED'));
    steps.push({ step: 'safety-precheck', outcome: screened ? 'OK' : 'SKIPPED', ...(screen ? { count: screen.matches } : {}), ms: 0 });
    // her earlier turns of this conversation, read once: the prompt's context and the topic a follow-up leans on (M13.4 D10).
    // the question being asked has already been stored as her newest message (M13.4): it is the question, not an earlier turn
    const stored = input.conversationId ? await this.conversations.recentTurns(userId, input.conversationId, RECENT_TURNS, RECENT_TURN_CHARACTERS) : null;
    const earlierTurns = stored && stored.length > 0 && stored[stored.length - 1].role === 'USER' && stored[stored.length - 1].content.trim() === input.question.trim() ? stored.slice(0, -1) : stored;
    const names = await step('names', () => this.namesOf(userId), (value) => ({ outcome: 'OK', count: value.conditions.length + value.medications.length }));
    const started = Date.now();
    const needs = carryOver(identifyNeeds(input.question, names), input.question, (earlierTurns ?? []).filter((turn) => turn.role === 'USER').map((turn) => turn.content), names);
    steps.push({ step: 'understand', outcome: 'OK', count: needs.categories.length, ms: elapsed(started) });

    // whether she is pregnant decides whether a cycle position applies, so the pregnancy kind is asked for beside the cycle kind
    const requested = needs.categories.includes('REPRODUCTIVE') && !needs.categories.includes('PREGNANCY') ? [...needs.categories, 'PREGNANCY' as const] : needs.categories;
    const window = this.windowFor(needs, await this.retrieval.todayFor(userId));
    const raw = await step(
      'retrieve',
      () => this.retrieval.retrieveRaw(userId, requested, { windowDays: window.days }),
      (value: RawRetrieval) => ({ outcome: value.leftOut.some((entry) => entry.reason === 'TIME_BUDGET' || entry.reason === 'READ_FAILED') ? 'PARTIAL' : 'OK', count: value.facts.length }),
    );

    const found: FindingsContext = await step(
      'findings',
      async () => (raw.used.length > 0 ? this.findings.facts(userId, raw.used) : { facts: [], dropped: [], estimates: [] }),
      (value) => ({ outcome: 'OK', count: value.facts.length }),
    );
    const wide = this.retrieval.longitudinal(raw);
    const facts: Array<Omit<AiFact, 'token'>> = [...raw.facts, ...found.facts];
    const failedContributors: string[] = [];
    const contributorLimits: string[] = [];
    for (const contributor of this.contributors) {
      if (!applies(contributor, raw.used)) {
        steps.push({ step: `contributor:${contributor.id}`, outcome: 'SKIPPED', ms: 0 });
        continue;
      }
      const began = Date.now();
      try {
        const result = await contributor.contribute({ userId, question: input.question, needs, raw, wide, findings: found, experience });
        // a contributor adds only what it declared: its own kind of fact, of the kinds it depends on
        const own = result.facts.filter((fact) => fact.origin === contributor.origin && (contributor.categories === null ? fact.category === null : fact.category !== null && contributor.categories.includes(fact.category)));
        facts.push(...own);
        contributorLimits.push(...(result.limits ?? []));
        steps.push({ step: `contributor:${contributor.id}`, outcome: 'OK', count: own.length, ms: elapsed(began) });
      } catch (error) {
        // the contributor's name and that it failed; never the error's own words
        this.logger.warn({ msg: 'ai context: a contributor failed', contributor: contributor.id, error: error instanceof Error ? error.name : 'unknown' });
        failedContributors.push(contributor.id);
        steps.push({ step: `contributor:${contributor.id}`, outcome: 'FAILED', ms: elapsed(began) });
      }
    }

    // the hierarchy: permissions first; a statement resting on a kind that was not used is dropped, whichever layer made it
    // (a kind that was not used for any reason, including "not needed by this question", supports nothing in this request)
    const resolved = await step(
      'hierarchy',
      async () => {
        const excluded = new Set(raw.leftOut.map((entry) => entry.category));
        // what a statement is about: its kind and its record, so a worked-out statement about a record never contends with the record itself
        const keyOf = (fact: Omit<AiFact, 'token'>) => `${fact.origin}|${fact.domain}|${fact.ref.table}:${fact.ref.id}`;
        const assertions: Assertion[] = facts.map((fact) => ({
          layer: fact.origin === 'FINDING' ? 'FINDINGS' : 'DETERMINISTIC', // records, series and worked-out facts are the deterministic layer
          key: keyOf(fact),
          value: fact.text,
          categories: fact.categories ?? (fact.category ? [fact.category] : []),
        }));
        const resolution = resolveLayers(assertions, excluded);
        const kept = new Set(resolution.kept.map((assertion) => `${assertion.key}|${assertion.value}`));
        return { allowed: facts.filter((fact) => kept.has(`${keyOf(fact)}|${fact.text}`)), dropped: resolution.dropped };
      },
      (value) => ({ outcome: 'OK', count: value.dropped.length }),
    );

    const focus = needs.subjects.map((subject) => subject.label);
    const arranged = arrange(resolved.allowed, focus, wordsOf(input.question));
    const linked = linkFacts(arranged.facts);
    const turns = earlierTurns === null && input.conversationId ? [] : earlierTurns;
    steps.push({ step: 'turns', outcome: input.conversationId ? 'OK' : 'SKIPPED', ...(turns ? { count: turns.length } : {}), ms: 0 });

    const coverage = coverageOf({ leftOut: raw.leftOut, reports: raw.reports, wide, facts: [...raw.facts, ...linked.filter((fact) => fact.origin === 'DOCUMENT' || fact.domain.startsWith('journey-'))], droppedByCategory: arranged.droppedByCategory });
    const hadRelationshipFinding = linked.some((fact) => fact.origin === 'FINDING' && fact.domain === 'cross-condition-relationship');
    const limits = [
      screenLimit(screen),
      ...(needs.withheld.length > 0 ? [`The question touches ${needs.withheld.map((category) => category.toLowerCase()).join(' and ')} information, which FEMME AI cannot use yet.`] : []),
      ...(needs.carried ? ['The question named no topic, so the topic of your previous question was used.'] : []),
      ...contributorLimits,
      ...(needs.overview ? ['No topic was recognised, so only an outline of her health records was prepared.'] : []),
      ...(raw.leftOut.some((entry) => entry.reason === 'NOT_ALLOWED_BY_HER' && needs.categories.includes(entry.category)) ? ['Some kinds of records the question needs are not ones she has allowed FEMME AI to use.'] : []),
      ...(needs.intent === 'FIND_PATTERN' && !hadRelationshipFinding ? ['No approved relationship between her records was available for this question, so no link between them can be stated.'] : []),
      ...coverageLimits(coverage, needs.categories, raw.today),
      ...(window.note ? [window.note] : []),
      ...failedContributors.map((id) => `Part of the context (${id}) could not be prepared.`),
    ];
    return {
      requestId: randomUUID(),
      safety,
      needs,
      categories: { used: raw.used, leftOut: raw.leftOut.map(({ category, reason }) => ({ category, reason })) },
      facts: linked,
      dropped: arranged.dropped,
      turns,
      findingsDropped: found.dropped,
      layersDropped: resolved.dropped.map((entry) => ({ key: entry.assertion.key, reason: entry.reason, ...(entry.by ? { by: entry.by } : {}) })),
      coverage,
      limits,
      window: raw.window,
      experience: { version: experience.version, style },
      steps,
    };
  }
}
