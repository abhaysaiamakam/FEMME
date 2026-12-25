import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AuditAction } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { toSpeakable } from '../voice/speakable.js';
import type { AssistantReply } from './ai-assistant.service.js';
import { splitSentences } from './sentences.js';

/** How often a still-working answer says so, so that no proxy closes the stream and the app can show that FEMME is thinking. */
export const HEARTBEAT_MS = 5_000;

export interface Released {
  sentences: number;
  released: number;
  interrupted: boolean;
}

/**
 * One Server-Sent-Events response (S1b). **A sentence is released only from an answer the safety pipeline has already finished and
 * stored** (M13.4 D2 stands: nothing unchecked is ever shown or spoken); this class only paces a finished answer out one sentence at a
 * time and notices when she cuts in (the app closes the stream), after which nothing more is sent.
 */
export class SseSession {
  closed = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly res: Pick<Response, 'write' | 'end' | 'setHeader' | 'flushHeaders' | 'writableEnded' | 'on'>,
    _req?: Pick<Request, 'on'>,
  ) {
    // the connection going away is seen on the response (a request's own "close" only says its body was read)
    res.on('close', () => {
      this.closed = true;
      this.stopBeat();
    });
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    this.send('working', {});
  }

  /** False once she has closed the stream. */
  send(event: string, data: unknown): boolean {
    if (this.closed || this.res.writableEnded) return false;
    this.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  }

  private stopBeat(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Runs `work`, saying "working" every few seconds until it ends. */
  async whileWorking<T>(work: () => Promise<T>, everyMs = HEARTBEAT_MS): Promise<T> {
    this.stopBeat();
    this.timer = setInterval(() => this.send('working', {}), everyMs);
    this.timer.unref?.();
    try {
      return await work();
    } finally {
      this.stopBeat();
    }
  }

  /** The finished answer, a sentence at a time, then everything else about it. */
  release(reply: AssistantReply): Released {
    const parts = splitSentences(reply.answer);
    let released = 0;
    for (const [index, text] of parts.entries()) {
      const spoken = toSpeakable(text);
      if (!this.send('sentence', { index, total: parts.length, text, speakable: spoken.text, language: spoken.language })) return { sentences: parts.length, released, interrupted: true };
      released += 1;
    }
    const finished = this.send('done', reply);
    return { sentences: parts.length, released, interrupted: !finished };
  }

  /** An error in the shape of the ordinary error body, as an event (the status line was sent when the stream opened). */
  fail(error: unknown): void {
    if (error instanceof HttpException) {
      const body = error.getResponse();
      const { statusCode, error: code, message, retryAfterSeconds } = (typeof body === 'object' && body !== null ? body : { message: String(body) }) as Record<string, unknown>;
      this.send('error', { statusCode: statusCode ?? error.getStatus(), error: code ?? null, message: typeof message === 'string' ? message : 'The request could not be completed.', retryAfterSeconds: retryAfterSeconds ?? null });
    } else {
      this.send('error', { statusCode: 500, error: 'INTERNAL', message: 'Something went wrong. Please try again.', retryAfterSeconds: null });
    }
  }

  end(): void {
    this.stopBeat();
    if (!this.res.writableEnded) this.res.end();
  }
}

@Injectable()
export class AnswerStreamService {
  private readonly logger = new Logger(AnswerStreamService.name);
  constructor(private readonly audit: AuditService) {}

  open(req: Request, res: Response): SseSession {
    return new SseSession(res, req);
  }

  /** Numbers only: how many sentences there were, how many she heard before she cut in. Never words. */
  async record(userId: string, released: Released, voice: boolean): Promise<void> {
    try {
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.READ, resourceType: 'AI_ANSWER_STREAM', resourceId: null, metadata: { ...released, voice } });
    } catch {
      this.logger.warn('the stream record could not be written');
    }
  }
}
