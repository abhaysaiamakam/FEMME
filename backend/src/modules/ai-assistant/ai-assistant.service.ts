import { ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { AiConversationsService, ANSWER_IN_PROGRESS_SECONDS } from '../ai-platform/ai-conversations.service.js';
import { AiOrchestrator } from '../ai-orchestrator/ai-orchestrator.service.js';
import { AiAnswerPipeline, type PipelineResult } from '../ai-safety/ai-answer-pipeline.service.js';
import { AiInputScreenService } from '../ai-safety/ai-input-screen.service.js';
import { guidanceText } from '../ai-safety/ai-output-guard.js';
import { DEFAULT_LANGUAGE, isSupportedLanguage } from '../health-profile/language-registry.js';
import { AiLanguagePackService } from '../ai-safety/ai-language-pack.service.js';
import { detectLanguage, isAnswerLanguage, resolveLanguage, type AnswerLanguage, type Resolved } from '../ai-safety/ai-language.js';
import { PreferencesService } from '../health-profile/preferences.service.js';
import { AiDraftsService } from '../ai-logging/ai-drafts.service.js';
import type { DraftView } from '../ai-logging/ai-draft-view.js';
import { AiQuotaService } from './ai-quota.service.js';

/** A question that was stored but never answered can be asked again after this long (a crashed request must not block her for ever). */
export { ANSWER_IN_PROGRESS_SECONDS };
/** What a stored assistant message may hold (the conversation tables' own limit). */
const MAX_STORED = 8000;

export interface AssistantReply {
  messageId: string;
  replyToId: string;
  answer: string;
  source: 'MODEL' | 'FALLBACK' | 'FIXED';
  fallbackReason: string | null;
  /** True when this is the stored answer to a question she had already asked with the same client message id. */
  replayed: boolean;
  screen: { state: string; level: string | null; guidanceShown: number } | null;
  sources: PipelineResult['sources'] | Array<{ token: string; ref: { table: string; id: string } }>;
  used: PipelineResult['used'] | { used: Array<Record<string, unknown>>; leftOut: Array<Record<string, unknown>> } | null;
  limits: string[];
  /** The reviewed content the answer showed (AI-003): the library's own titles and review dates. */
  education: Array<{ key: string; title?: string; lastReviewedOn?: string | null }>;
  /** M13.5: when what she wrote was something to record, the draft FEMME prepared for her to confirm; otherwise null. A draft is not a record. */
  draft: DraftView | null;
  /** Everything FEMME prepared from this message (at most three); `draft` is the first. */
  drafts: DraftView[];
}

/**
 * The assistant (M13.4): one question in one of her conversations. In order: she must have allowed AI (no consent: nothing is read and no
 * model is called); the conversation must be hers; a question asked twice with the same client message id is answered once; one question
 * at a time per conversation; her quota; then the question is stored, the pipeline of M13.3 makes the answer, and the answer is stored
 * with the trace that made it. **Only the pipeline reaches a model**; this service stores and links.
 */
@Injectable()
export class AiAssistantService {
  constructor(
    private readonly conversations: AiConversationsService,
    private readonly pipeline: AiAnswerPipeline,
    private readonly orchestrator: AiOrchestrator,
    private readonly quota: AiQuotaService,
    private readonly drafts: AiDraftsService,
    private readonly screens: AiInputScreenService,
    private readonly preferences: PreferencesService,
    private readonly packs: AiLanguagePackService,
  ) {}

  /** The language of her answers, from her stored preference and the registry of supported languages; **never from the request** (M13.7 F1). */
  private async languageOf(userId: string): Promise<AnswerLanguage> {
    try {
      const stored = (await this.preferences.getMine(userId)).language;
      return isSupportedLanguage(stored) && isAnswerLanguage(stored) ? stored : DEFAULT_LANGUAGE;
    } catch {
      return DEFAULT_LANGUAGE;
    }
  }

  /**
   * The language of this answer (M13.7 D2): the language of her message when it is one of the four and its pack is ready, so she can change
   * language in mid-conversation; her stored preference only for a message with no language of its own; **never the request**.
   */
  private async resolve(userId: string, text: string): Promise<Resolved> {
    const ready = new Set(await this.packs.readyLanguages());
    return resolveLanguage(detectLanguage(text), await this.languageOf(userId), (language) => ready.has(language));
  }

  async create(userId: string): Promise<{ id: string }> {
    return this.conversations.create(userId);
  }

  async ask(userId: string, conversationId: string, input: { question: string; clientMessageId: string; language?: string }): Promise<AssistantReply> {
    if (!(await this.pipeline.hasConsent(userId))) throw new ForbiddenException({ statusCode: 403, error: 'AI_CONSENT_REQUIRED', message: 'Allow FEMME AI to use your records in your AI settings first.' });
    if (!(await this.conversations.owns(userId, conversationId))) throw new NotFoundException('Conversation not found');

    // the same question asked again
    const previous = await this.conversations.findQuestion(userId, conversationId, input.clientMessageId);
    if (previous?.reply) return this.replay(userId, previous.question.id, previous.reply);
    if (previous && Date.now() - previous.question.createdAt.getTime() < ANSWER_IN_PROGRESS_SECONDS * 1000) this.inProgress();

    const quota = await this.quota.check(userId);
    if (!quota.allowed) {
      // the error envelope carries a code and a message; when she may ask again goes in the Retry-After header too
      throw new HttpException({ statusCode: 429, error: `AI_QUESTION_LIMIT_${quota.window}`, message: `You have reached the number of questions FEMME AI can answer for now. You can ask again in ${quota.retryAfterSeconds} seconds.`, retryAfterSeconds: quota.retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);
    }

    let questionId = previous?.question.id;
    if (!questionId) {
      // one question at a time: a question still waiting for its answer holds the conversation
      const newest = await this.conversations.newest(userId, conversationId);
      if (newest?.unanswered && Date.now() - newest.createdAt.getTime() < ANSWER_IN_PROGRESS_SECONDS * 1000) this.inProgress();
      try {
        questionId = (await this.conversations.append(userId, conversationId, 'USER', input.question, { clientMessageId: input.clientMessageId })).id;
      } catch (error) {
        // the same client id arrived twice at once: the database refused the second
        if ((error as { code?: string }).code === 'P2002') this.inProgress();
        throw error;
      }
    }

    // something she is recording, not asking (M13.5): FEMME prepares a draft for her to confirm; nothing is saved and no model is asked here
    // what the request says about language is not used: a client must not be able to switch the urgent-symptom screen or the answer guard off
    const resolved = await this.resolve(userId, input.question);
    // the urgent-symptom screen reads every language whatever the answer language is; the language here only picks the language of its guidance
    const logging = await this.tryLogging(userId, conversationId, questionId, { ...input, language: resolved.language });
    if (logging) return logging;

    const result = await this.pipeline.run(userId, userId, { question: input.question, conversationId, language: resolved.language, languageNotice: resolved.notice, romanised: resolved.romanised });
    const stored = await this.conversations.append(userId, conversationId, 'ASSISTANT', fit(result.answer), { replyToId: questionId, traceId: result.traceId, answerSource: result.source });
    return {
      messageId: stored.id,
      replyToId: questionId,
      answer: result.answer,
      source: result.source,
      fallbackReason: result.fallbackReason,
      replayed: false,
      screen: { state: result.screen.state, level: result.screen.level, guidanceShown: result.screen.guidanceShown },
      sources: result.sources,
      used: result.used,
      limits: result.limits,
      education: result.education,
      draft: null,
      drafts: [],
    };
  }

  /**
   * An answer to the question FEMME asked about a draft, or a statement to record (M13.5). The urgent-symptom screen runs first, so a woman
   * who writes something urgent is shown the reviewed guidance before any draft. Returns null when the message is neither (it is a question).
   */
  private async tryLogging(userId: string, conversationId: string, questionId: string, input: { question: string; language?: string }): Promise<AssistantReply | null> {
    const answered = await this.drafts.answer(userId, conversationId, input.question);
    const prepared = answered.outcome === 'NONE' ? await this.drafts.prepare(userId, conversationId, questionId, input.question) : answered;
    if (prepared.outcome === 'NONE') return null;
    const screen = await this.screens.screen(input.question, { language: input.language });
    const urgent = guidanceText(screen);
    const reply = [...urgent, prepared.reply].join('\n\n');
    const drafts = prepared.outcome === 'DRAFT' ? prepared.drafts : [];
    const draft = drafts[0] ?? null;
    const stored = await this.conversations.append(userId, conversationId, 'ASSISTANT', fit(reply), { replyToId: questionId, answerSource: 'FIXED', ...(draft ? { draftId: draft.id } : {}) });
    return {
      messageId: stored.id,
      replyToId: questionId,
      answer: reply,
      source: 'FIXED',
      fallbackReason: null,
      replayed: false,
      screen: { state: screen.state, level: screen.level, guidanceShown: screen.guidance.length },
      sources: [],
      used: null,
      limits: [],
      education: [],
      draft,
      drafts,
    };
  }

  private inProgress(): never {
    throw new ConflictException({ statusCode: 409, error: 'ANSWER_IN_PROGRESS', message: 'FEMME AI is still answering your last question.' });
  }

  /** The stored answer to a question asked again: no second model call, no second message. */
  private async replay(userId: string, questionId: string, reply: { id: string; content: string; traceId: string | null; answerSource: string | null; draftId: string | null }): Promise<AssistantReply> {
    const trace = reply.traceId ? await this.orchestrator.traceSummary(userId, reply.traceId) : null;
    const drafts = reply.draftId ? await this.drafts.batchViews(userId, reply.draftId) : [];
    const refs = (trace?.factRefs ?? []) as Array<{ token: string; table: string; id: string }>;
    return {
      messageId: reply.id,
      replyToId: questionId,
      answer: reply.content,
      source: (reply.answerSource as AssistantReply['source'] | null) ?? 'FALLBACK',
      fallbackReason: trace?.fallbackReason ?? null,
      replayed: true,
      screen: trace?.screenState ? { state: trace.screenState, level: trace.screenLevel, guidanceShown: 0 } : null,
      sources: (trace?.cited ?? []).flatMap((token) => refs.filter((ref) => ref.token === token).map((ref) => ({ token, ref: { table: ref.table, id: ref.id } }))),
      used: trace ? { used: (trace.coverage as Array<Record<string, unknown>>) ?? [], leftOut: (trace.leftOut as Array<Record<string, unknown>>) ?? [] } : null,
      limits: [],
      education: (trace?.education ?? []).map((key) => ({ key })),
      draft: drafts[0] ?? null,
      drafts,
    };
  }
}

/** The stored answer must fit the conversation tables; an answer that cannot is cut at a line break and says so, never in the middle of a sentence. */
function fit(answer: string): string {
  if (answer.length <= MAX_STORED) return answer;
  const note = '\n\n[This answer was shortened to fit. Ask again for the rest.]';
  const cut = answer.slice(0, MAX_STORED - note.length);
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0) || cut.length).trimEnd()}${note}`;
}
