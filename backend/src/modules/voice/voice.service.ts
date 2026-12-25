import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';

import { AuditAction } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { detectLanguage, type AnswerLanguage } from '../ai-safety/ai-language.js';
import { AiInputScreenService } from '../ai-safety/ai-input-screen.service.js';
import type { ScreenResult } from '../ai-safety/ai-input-screen.service.js';
import { AudioRefused, prepareAudio } from './audio.js';
import { numberWordsToDigits } from './number-words.js';
import { needsRepeat, reviewFlags, type RepeatReason, type ReviewFlag } from './voice-review.js';
import { SpeechUnavailable, type SpeechEngine } from './speech-engine.js';

export const SPEECH_ENGINE = Symbol('SPEECH_ENGINE');
const TRANSCRIBE_TIMEOUT_MS = 90_000;
/** One account may send this many recordings in a minute. */
const PER_MINUTE = 10;

export interface TranscriptionResult {
  /** What was heard, for her to read and correct. Nothing has been saved. */
  transcript: string;
  /** The words exactly as the engine wrote them, when they differ from the transcript (spoken numbers written as digits, S1c); otherwise null. */
  heardAs: string | null;
  /** The language of the words, read by FEMME from the text. */
  language: AnswerLanguage | 'other' | 'unknown';
  /** Romanised Hindi, Telugu or Kannada, or a mix of scripts: still understood, answered in the language of the words. */
  romanised: boolean;
  mixed: boolean;
  seconds: number;
  confidence: number | null;
  /** Set when she should say it again rather than use this transcript. */
  repeat: RepeatReason | null;
  /** Words to look at twice: numbers, doses, dates. */
  review: ReviewFlag[];
  /** The urgent-symptom check on what was heard. When it matched, show the urgent guidance, not a chat reply. */
  urgent: { matched: boolean; level: ScreenResult['level']; guidance: ScreenResult['guidance']; help: ScreenResult['help'] };
}

/**
 * Turns a recording into a transcript she can check (S1). Consent first, then the checks on the file, then the engine, and the
 * temporary files are removed whatever happens. The transcript is **not saved here**: it becomes a message only when she confirms it
 * through the ordinary message route, where every text safeguard applies again. Only numbers go to the audit record, never audio or words.
 */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);
  private readonly recent = new Map<string, number[]>();

  constructor(
    @Inject(SPEECH_ENGINE) private readonly engine: SpeechEngine,
    private readonly consent: ConsentService,
    private readonly screen: AiInputScreenService,
    private readonly audit: AuditService,
  ) {}

  get available(): boolean {
    return this.engine.key !== 'disabled';
  }

  async transcribe(userId: string, bytes: Uint8Array): Promise<TranscriptionResult> {
    for (const purpose of [CONSENT_PURPOSES.AI_VOICE_INPUT, CONSENT_PURPOSES.AI_HEALTH_ASSISTANCE]) {
      if (!(await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized) {
        await this.record(userId, 'CONSENT_REFUSED');
        throw new HttpException({ statusCode: 403, error: 'AI_VOICE_CONSENT_REQUIRED', message: 'Speaking to FEMME AI needs your consent first.' }, 403);
      }
    }
    if (!this.available) {
      await this.record(userId, 'UNAVAILABLE');
      throw new HttpException({ statusCode: 503, error: 'VOICE_UNAVAILABLE', message: 'Voice is not available right now. You can type instead.' }, 503);
    }
    this.limit(userId);
    let prepared;
    try {
      prepared = await prepareAudio(bytes);
    } catch (error) {
      const reason = error instanceof AudioRefused ? error.reason : 'UNREADABLE';
      await this.record(userId, `REFUSED_${reason}`);
      throw new HttpException({ statusCode: reason === 'TOO_LARGE' ? 413 : 422, error: `VOICE_AUDIO_${reason}`, message: REFUSAL_TEXT[reason as keyof typeof REFUSAL_TEXT] ?? REFUSAL_TEXT.UNREADABLE }, reason === 'TOO_LARGE' ? 413 : 422);
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TRANSCRIBE_TIMEOUT_MS);
      let heard;
      try {
        heard = await this.engine.transcribe(prepared.wavPath, controller.signal);
      } catch (error) {
        await this.record(userId, 'ENGINE_FAILED');
        this.logger.warn({ msg: 'speech engine failed', error: error instanceof SpeechUnavailable ? 'unavailable' : 'other' });
        throw new HttpException({ statusCode: 503, error: 'VOICE_UNAVAILABLE', message: 'Voice is not available right now. You can type instead.' }, 503);
      } finally {
        clearTimeout(timer);
      }
      const words = heard.text.replace(/\s+/g, ' ').trim().slice(0, 2000);
      // spoken numbers as digits, so that doses and dates are read; the words as heard are kept beside them (S1c D3)
      const transcript = numberWordsToDigits(words).text;
      const detection = detectLanguage(transcript);
      const repeat = needsRepeat(transcript, heard.confidence, detection);
      // the urgent check runs on whatever was heard, in every language, whether or not she is asked to repeat
      const screened = transcript === '' ? null : await this.screen.screen(transcript, { language: detection.language === 'other' || detection.language === 'unknown' ? 'en' : detection.language });
      await this.record(userId, repeat ? `REPEAT_${repeat}` : 'OK', { seconds: prepared.seconds, language: detection.language, urgent: screened?.state === 'MATCHED' });
      return {
        transcript,
        heardAs: transcript === words ? null : words,
        language: detection.language,
        romanised: detection.romanised,
        mixed: detection.mixed,
        seconds: prepared.seconds,
        confidence: heard.confidence,
        repeat,
        review: reviewFlags(transcript),
        urgent: { matched: screened?.state === 'MATCHED', level: screened?.level ?? null, guidance: screened?.guidance ?? [], help: screened?.help ?? null },
      };
    } finally {
      await prepared.remove();
    }
  }

  private limit(userId: string): void {
    const now = Date.now();
    const recent = (this.recent.get(userId) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= PER_MINUTE) {
      const retryAfterSeconds = Math.max(1, Math.ceil((60_000 - (now - recent[0])) / 1000));
      throw new HttpException({ statusCode: 429, error: 'VOICE_RATE_LIMITED', message: 'Please wait a moment before sending another recording.', retryAfterSeconds }, 429);
    }
    recent.push(now);
    this.recent.set(userId, recent);
  }

  /** Numbers only: never audio, words or the transcript. */
  private async record(userId: string, outcome: string, numbers: { seconds?: number; language?: string; urgent?: boolean } = {}) {
    await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.READ, resourceType: 'VOICE_TRANSCRIPTION', resourceId: null, metadata: { engine: this.engine.key, outcome, ...numbers } });
  }
}

const REFUSAL_TEXT = {
  TOO_LARGE: 'That recording is too large. Please keep it under 60 seconds.',
  NOT_AUDIO: 'That file is not a recording FEMME can read.',
  TOO_LONG: 'That recording is longer than 60 seconds. Please say it in shorter parts.',
  UNREADABLE: 'FEMME could not read that recording. Please try again.',
  EMPTY: 'That recording is empty. Please try again.',
} as const;
