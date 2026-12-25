import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AiOrchestrator } from '../ai-orchestrator/ai-orchestrator.service.js';
import { AiFailure } from '../ai-platform/ai-provider.js';
import { AiGateway } from '../ai-platform/ai-gateway.service.js';
import { fallbackAnswer, nothingRecordedAnswer, type FallbackReason } from './ai-fallback.js';
import { visitSheet } from './ai-visit-sheet.js';
import { AiInputScreenService, type ScreenResult } from './ai-input-screen.service.js';
import { guardAnswer, renderAnswer, type GuardReason, type Statement } from './ai-output-guard.js';
import { buildPrompt, PROMPT_VERSION } from './ai-prompt.js';
import { AiSafetyMetrics } from './ai-safety-metrics.service.js';
import { AiEducationService, type EducationCandidate } from './ai-education.service.js';
import type { CareCode } from './ai-answer-codes.js';
import { isAnswerLanguage, type AnswerLanguage } from './ai-language.js';
import { backTranslationAgrees } from './ai-gloss.js';
import { AiLanguagePackService } from './ai-language-pack.service.js';
import { ENGLISH_WORDING } from './ai-wording.js';
import { citedSources, usedSummary, type CitedSource, type UsedSummary } from './ai-answer-view.js';

export interface PipelineInput {
  question: string;
  conversationId?: string;
  /** The language of her question, **worked out by FEMME** (M13.7 F1, D2); never the client's. */
  language?: string;
  region?: string;
  /** Set when her message is in a language that cannot be answered in: a fixed answer is given and no model is called. */
  languageNotice?: 'NONE' | 'LANGUAGE_NOT_READY' | 'UNSUPPORTED_LANGUAGE';
  /** She wrote in English letters; the answer is in the script of her language. */
  romanised?: boolean;
}

export interface PipelineResult {
  requestId: string;
  traceId: string;
  /** What she reads. Built by FEMME from validated statements or from her records; never the model's raw text. */
  answer: string;
  source: 'MODEL' | 'FALLBACK' | 'FIXED';
  fallbackReason: FallbackReason | null;
  screen: { state: ScreenResult['state']; level: ScreenResult['level']; reasons: ScreenResult['reasons']; matched: number; guidanceShown: number; guidanceMissing: number };
  guardReasons: GuardReason[];
  cited: string[];
  /** The records the answer cited, with where to find each (M13.4 D1). */
  sources: CitedSource[];
  /** What was used and what was not (AI-093). */
  used: UsedSummary;
  limits: string[];
  /** The reviewed content the answer showed, with the library's own titles. */
  education: Array<{ key: string; title: string; lastReviewedOn: string | null }>;
}

/** What the verification call is told: a plain translation of the model's own sentence, so that it can be compared with the gloss. */
export const BACK_TRANSLATION_SYSTEM = 'Translate the following text into plain English. Reply with the translation only, with no comments, no explanation and no additions.';

const FAILURES: Record<string, FallbackReason> = {
  AI_CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  AI_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  AI_TIMEOUT: 'TIMEOUT',
  AI_PAYLOAD_REFUSED: 'PAYLOAD_REFUSED',
};

/**
 * The one way an answer is made (M13.3 plan D1): screen what she wrote, prepare the context from her authorised records, build the
 * prompt, call the gateway, **check what comes back** and show her only what FEMME built from statements that passed. When the model
 * cannot answer, may not, or fails the guard, she gets the model-free answer of her own records instead (D8). Nothing here is a route
 * and no part of it stores her question or the answer: the trace and one audit event hold counts and codes (D9).
 */
@Injectable()
export class AiAnswerPipeline {
  private readonly logger = new Logger(AiAnswerPipeline.name);

  constructor(
    private readonly screens: AiInputScreenService,
    private readonly orchestrator: AiOrchestrator,
    private readonly gateway: AiGateway,
    private readonly prisma: PrismaService,
    private readonly metrics: AiSafetyMetrics,
    private readonly educationService: AiEducationService,
    private readonly packs: AiLanguagePackService,
  ) {}

  /** Whether she has allowed AI to process her records now: the assistant refuses before reading anything when she has not (M13.4 D3). */
  hasConsent(userId: string): Promise<boolean> {
    return this.gateway.hasConsent(userId);
  }

  async run(actorId: string, subjectId: string, input: PipelineInput): Promise<PipelineResult> {
    // the language is the one FEMME worked out; a language whose reviewed pack is not published is not answered in (M13.7 D3, D8)
    const requested: AnswerLanguage = isAnswerLanguage(input.language) ? input.language : 'en';
    const pack = await this.packs.state(requested);
    const language: AnswerLanguage = pack.ready ? requested : 'en';
    const wording = pack.ready ? pack.wording : ENGLISH_WORDING;
    const notice = input.languageNotice && input.languageNotice !== 'NONE' ? input.languageNotice : pack.ready ? 'NONE' : 'LANGUAGE_NOT_READY';
    const screen = await this.screens.screen(input.question, { language: requested, region: input.region });
    const context = await this.orchestrator.prepare(actorId, subjectId, { question: input.question, conversationId: input.conversationId }, { state: screen.state, reasons: screen.reasons, matches: screen.matches.length });
    this.metrics.recordScreen(screen.state, screen.level, screen.reasons);

    let source: 'MODEL' | 'FALLBACK' | 'FIXED' = 'FALLBACK';
    let fallbackReason: FallbackReason | null = null;
    let guardReasons: GuardReason[] = [];
    let modelMs: number | null = null;
    // reviewed explanations FEMME may show, and care that every answer about medicines must carry whatever the model said (MED-054)
    const education: EducationCandidate[] = await this.educationService.candidates(context, language, input.question).catch(() => []);
    const requiredCare: CareCode[] = context.needs.categories.includes('MEDICATIONS') ? ['ASK_PRESCRIBER'] : [];
    // a line before the answer when she wrote in English letters and is answered in the script of her language (after any urgent guidance)
    const leadNotice = input.romanised && language !== 'en' ? wording.notices.romanisedAnswer : undefined;
    const options = { education, requiredCare, wording, question: input.question, ...(leadNotice ? { leadNotice } : {}) };
    let answer = fallbackAnswer(context, screen, options);
    let promptVersion: string | null = null;

    // nothing recorded for the question, or a visit sheet of her own records: FEMME writes the answer and no model is called (D6, D12)
    // (a woman who has not agreed to AI gets the consent refusal from the gateway, so it is reported as that and not as an empty record)
    const nothing = context.facts.length === 0 && education.length === 0 && (await this.gateway.hasConsent(subjectId));
    const sheet = !nothing && context.needs.intent === 'PREPARE_VISIT';
    if (notice === 'UNSUPPORTED_LANGUAGE') {
      // a language or script FEMME AI does not answer in: one fixed notice (in English and in every ready language), the care line, and any urgent guidance first; no model, no records dump
      source = 'FIXED';
      fallbackReason = 'LANGUAGE_UNSUPPORTED';
      const ready = await this.packs.readyLanguages();
      const lines = [ENGLISH_WORDING.notices.unsupportedLanguage, ...(await Promise.all(ready.filter((code) => code !== 'en').map(async (code) => (await this.packs.state(code)).wording.notices.unsupportedLanguage)))];
      answer = renderAnswer([{ type: 'LIMIT', text: lines.join('\n'), cites: [] }, { type: 'CARE', text: ENGLISH_WORDING.care.TALK_TO_PROFESSIONAL, cites: [] }], context, screen, ENGLISH_WORDING);
    } else if (notice === 'LANGUAGE_NOT_READY') {
      // her language is not ready (no reviewed pack): her own records in English, with a notice that says so, and no model
      source = 'FIXED';
      fallbackReason = 'LANGUAGE_NOT_READY';
      answer = fallbackAnswer(context, screen, { education, requiredCare, wording: ENGLISH_WORDING, leadNotice: ENGLISH_WORDING.notices.languageNotReady, question: input.question });
    } else if (nothing || sheet) {
      source = 'FIXED';
      fallbackReason = nothing ? 'NOTHING_RECORDED' : 'VISIT_SHEET';
      answer = nothing ? nothingRecordedAnswer(context, screen, { requiredCare, wording }) : visitSheet(context, screen, requiredCare, wording);
    } else {
      const prompt = buildPrompt({ context, question: input.question, urgentGuidanceShown: screen.state === 'MATCHED', education, language, romanised: input.romanised });
      promptVersion = PROMPT_VERSION;
      const started = Date.now();
      try {
        const completion = await this.gateway.complete(subjectId, {
          ...prompt.request,
          knownIdentifiers: await this.identifiersOf(subjectId),
          ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        });
        modelMs = Date.now() - started;
        let guarded = guardAnswer(completion.text, context, screen, prompt.boundary, language, options);
        // an answer in another language is also translated back by the model and compared with its gloss (M13.7 D6h); a failure to check is a refusal
        if (guarded.ok && language !== 'en' && this.verifyEnabled()) {
          const agreed = await this.backTranslationAgrees(subjectId, guarded.answer.statements, input.conversationId);
          if (!agreed) guarded = { ok: false, reasons: ['BACK_TRANSLATION_MISMATCH'] };
        }
        if (guarded.ok) {
          source = 'MODEL';
          answer = guarded.answer;
        } else {
          fallbackReason = 'GUARD_REJECTED';
          guardReasons = guarded.reasons;
        }
      } catch (error) {
        modelMs = Date.now() - started;
        fallbackReason = error instanceof AiFailure ? (FAILURES[error.code] ?? 'PROVIDER_ERROR') : 'PROVIDER_ERROR';
        if (!(error instanceof AiFailure)) this.logger.warn({ msg: 'ai pipeline: the model call failed unexpectedly', error: error instanceof Error ? error.name : 'unknown' });
      }
      if (source === 'FALLBACK') promptVersion = prompt.version;
    }

    const outcome = {
      screenState: screen.state,
      screenLevel: screen.level,
      screenReasons: [...screen.reasons],
      matchedRules: screen.matches.map((match) => `${match.ruleKey}@${match.version}`),
      guidanceShown: screen.guidance.length,
      guidanceMissing: screen.guidanceMissing.length,
      answerSource: source,
      fallbackReason,
      guardReasons: [...guardReasons],
      citedCount: answer.cited.length,
      cited: [...answer.cited],
      education: [...answer.educationKeys],
      promptVersion,
      modelMs,
    } as const;
    try {
      await this.orchestrator.recordOutcome(subjectId, context.traceId, { ...outcome, matchedRules: [...outcome.matchedRules], screenReasons: [...outcome.screenReasons], guardReasons: [...outcome.guardReasons], cited: [...outcome.cited], education: [...outcome.education] });
    } catch (error) {
      // the answer is already safe; a failure to record it is reported, never hidden, and never shown to her as a failure of the answer
      this.logger.error({ msg: 'ai pipeline: the outcome could not be recorded', error: error instanceof Error ? error.name : 'unknown' });
    }
    this.metrics.recordAnswer(source, fallbackReason, guardReasons);

    return {
      requestId: context.requestId,
      traceId: context.traceId,
      answer: answer.text,
      source,
      fallbackReason,
      screen: { state: screen.state, level: screen.level, reasons: screen.reasons, matched: screen.matches.length, guidanceShown: screen.guidance.length, guidanceMissing: screen.guidanceMissing.length },
      guardReasons,
      cited: answer.cited,
      sources: citedSources(context, answer.cited),
      used: usedSummary(context),
      limits: context.limits,
      education: education.filter((item) => answer.educationKeys.includes(item.key)).map((item) => ({ key: item.key, title: item.title, lastReviewedOn: item.lastReviewedOn })),
    };
  }

  private verifyEnabled(): boolean {
    return process.env.FEMME_AI_GLOSS_VERIFY !== 'off';
  }

  /**
   * The verification call of M13.7 D6(h): for each record statement, the model translates its own native text back into English, and the
   * back-translation must agree with the gloss it gave (numbers, negation, at least half the content words). Any statement that does not
   * agree, or a check that cannot be made, refuses the whole answer.
   */
  private async backTranslationAgrees(subjectId: string, statements: readonly Statement[], conversationId?: string): Promise<boolean> {
    const records = statements.filter((statement) => statement.type === 'RECORD' && statement.gloss !== undefined);
    const known = await this.identifiersOf(subjectId);
    try {
      for (const statement of records) {
        const back = await this.gateway.complete(subjectId, {
          system: BACK_TRANSLATION_SYSTEM,
          messages: [{ role: 'user', content: statement.text }],
          maxOutputTokens: 400,
          knownIdentifiers: known,
          ...(conversationId ? { conversationId } : {}),
        } as never);
        if (!backTranslationAgrees(statement.gloss!, back.text)) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** What names her, so the gateway removes it from the text and checks once more before sending (M13.1). */
  private async identifiersOf(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } }).catch(() => null);
    return [userId, user?.email].filter((value): value is string => typeof value === 'string' && value.length > 1);
  }
}
