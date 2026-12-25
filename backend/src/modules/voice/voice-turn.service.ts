import { BadRequestException, HttpException, Injectable } from '@nestjs/common';

import { AiAssistantService } from '../ai-assistant/ai-assistant.service.js';
import { AnswerStreamService, type SseSession } from '../ai-assistant/answer-stream.js';
import { VoiceService, type TranscriptionResult } from './voice.service.js';

/** A transcript at least this sure, with no number, dose or date in it, goes straight to an answer; anything less is shown to her first. */
export const CLEAR_CONFIDENCE = 0.7;
/** A new turn waits this long for the answer to her last one, one second at a time, instead of failing with a conflict (S1b B4). */
export const WAIT_FOR_PREVIOUS_MS = 25_000;
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

export type TurnDecision = 'REPEAT' | 'CONFIRM' | 'ANSWER';

/**
 * What a spoken turn does with what was heard (S1b B3). Said again when nothing usable was heard; shown to her to check when a number,
 * a dose or a date was heard or the engine was unsure (a wrong "15" for "50" must never go further unseen); otherwise straight to an
 * answer, which is only a question to FEMME AI and writes no record: anything she says that could become a record still ends in a draft
 * she confirms, exactly as typing does. An urgent message is answered at once with the reviewed guidance.
 */
export function decideTurn(result: TranscriptionResult): TurnDecision {
  if (result.repeat) return 'REPEAT';
  if (result.urgent.matched) return 'ANSWER';
  if (result.review.length > 0 || result.confidence === null || result.confidence < CLEAR_CONFIDENCE) return 'CONFIRM';
  return 'ANSWER';
}

const isInProgress = (error: unknown): boolean =>
  error instanceof HttpException && (error.getResponse() as { error?: string })?.error === 'ANSWER_IN_PROGRESS';

@Injectable()
export class VoiceTurnService {
  constructor(
    private readonly voice: VoiceService,
    private readonly assistant: AiAssistantService,
    private readonly streams: AnswerStreamService,
  ) {}

  /** One spoken turn, sent as events on `session`. Ends the session. */
  async turn(userId: string, conversationId: string, clientMessageId: string, audio: Uint8Array, session: SseSession, waitMs = WAIT_FOR_PREVIOUS_MS, stepMs = 1000): Promise<void> {
    try {
      if (!CLIENT_ID.test(clientMessageId)) throw new BadRequestException('A client message id of 8 to 64 letters, digits, - or _ is needed.');
      const heard = await session.whileWorking(() => this.voice.transcribe(userId, audio));
      session.send('transcript', heard);
      const decision = decideTurn(heard);
      if (decision === 'REPEAT') {
        session.send('repeat', { reason: heard.repeat });
        return;
      }
      if (decision === 'CONFIRM') {
        session.send('confirm', { transcript: heard.transcript, heardAs: heard.heardAs, review: heard.review, confidence: heard.confidence });
        return;
      }
      const reply = await session.whileWorking(() => this.answer(userId, conversationId, clientMessageId, heard.transcript, session, waitMs, stepMs));
      await this.streams.record(userId, session.release(reply), true);
    } catch (error) {
      session.fail(error);
    } finally {
      session.end();
    }
  }

  private async answer(userId: string, conversationId: string, clientMessageId: string, question: string, session: SseSession, waitMs: number, stepMs: number) {
    const until = Date.now() + waitMs;
    for (;;) {
      try {
        return await this.assistant.ask(userId, conversationId, { question, clientMessageId });
      } catch (error) {
        // she cut in while the last answer was still being made: wait for it rather than fail (it is stored when it finishes)
        if (!isInProgress(error) || session.closed || Date.now() >= until) throw error;
        await new Promise((resolve) => setTimeout(resolve, stepMs));
      }
    }
  }
}
