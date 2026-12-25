import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiAnswerPipeline, BACK_TRANSLATION_SYSTEM } from '../ai-answer-pipeline.service.js';
import { AiSafetyMetrics } from '../ai-safety-metrics.service.js';
import type { AnswerLanguage } from '../ai-language.js';
import { ENGLISH_WORDING, parsePack } from '../ai-wording.js';
import { answer, context, fact, NO_SCREEN } from './ai-safety-fixtures.js';

const PACKS = join(import.meta.dirname, '../../../../language-packs/draft');
const wordingOf = (code: 'hi' | 'te' | 'kn') => {
  const parsed = parsePack(readFileSync(join(PACKS, `${code}.json`), 'utf8'), code);
  if (!parsed.ok) throw new Error('draft pack invalid');
  return parsed.wording;
};
const HI = wordingOf('hi');

describe('the pipeline in another language (M13.7 D2, D6, D7)', () => {
  afterEach(() => void delete process.env.FEMME_AI_GLOSS_VERIFY);
  const ctx = context([fact('R1', "Condition: 'PCOS'")], { requestId: 'req' });
  const NATIVE = 'आपके रिकॉर्ड में PCOS दर्ज है।';
  const modelAnswer = answer({ type: 'RECORD', text: NATIVE, gloss: 'You recorded PCOS.', cites: ['R1'] } as never, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' });

  const build = (complete: (system: string) => Promise<{ text: string }>, ready: AnswerLanguage[] = ['en', 'hi'], screen = NO_SCREEN) => {
    const recordOutcome = vi.fn(async () => undefined);
    const gateway = { hasConsent: async () => true, complete: vi.fn(async (_user: string, request: { system: string }) => complete(request.system)) };
    const packs = {
      state: async (language: AnswerLanguage) => (ready.includes(language) && language !== 'en' ? { ready: true, published: true, problems: [], language, wording: HI } : { ready: language === 'en', published: language === 'en', problems: [], language, wording: ENGLISH_WORDING }),
      readyLanguages: async () => ready,
    };
    const pipeline = new AiAnswerPipeline({ screen: async () => screen } as never, { prepare: async () => ({ ...ctx, traceId: 't' }), recordOutcome } as never, gateway as never, { user: { findUnique: async () => ({ email: 'her@example.test' }) } } as never, new AiSafetyMetrics(), { candidates: async () => [] } as never, packs as never);
    return { pipeline, gateway, recordOutcome };
  };
  const ok = async (system: string) => (system === BACK_TRANSLATION_SYSTEM ? { text: 'You recorded PCOS.' } : { text: modelAnswer });
  const outcomes = (recordOutcome: ReturnType<typeof vi.fn>) => JSON.stringify((recordOutcome.mock.calls[0] as unknown[]).slice(1));

  it('answers in her language, asks the model once more to translate its own sentence back, and shows only the native text', async () => {
    const { pipeline, gateway } = build(ok);
    const out = await pipeline.run('u', 'u', { question: 'मुझे क्या दर्ज है', language: 'hi', languageNotice: 'NONE' });
    expect(out.source).toBe('MODEL');
    expect(out.answer).toContain(NATIVE);
    expect(out.answer).toContain(HI.standing);
    expect(out.answer).not.toContain('You recorded PCOS');
    expect(gateway.complete).toHaveBeenCalledTimes(2);
    expect((gateway.complete.mock.calls[1] as unknown[])[1]).toMatchObject({ system: BACK_TRANSLATION_SYSTEM, messages: [{ role: 'user', content: NATIVE }] });
  });

  it('refuses the answer when the translation back does not agree with the gloss, and answers from her records in her language', async () => {
    const { pipeline, recordOutcome } = build(async (system) => (system === BACK_TRANSLATION_SYSTEM ? { text: 'Your thyroid result is high.' } : { text: modelAnswer }));
    const out = await pipeline.run('u', 'u', { question: 'q', language: 'hi', languageNotice: 'NONE' });
    expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
    expect(out.answer).toContain(HI.fallback.intro);
    expect(out.answer).not.toContain(NATIVE);
    expect(outcomes(recordOutcome)).toContain('BACK_TRANSLATION_MISMATCH');
  });

  it('refuses the answer when the check itself cannot be made: a check that fails is not a pass', async () => {
    const { pipeline } = build(async (system) => {
      if (system === BACK_TRANSLATION_SYSTEM) throw new Error('provider down');
      return { text: modelAnswer };
    });
    expect(await pipeline.run('u', 'u', { question: 'q', language: 'hi', languageNotice: 'NONE' })).toMatchObject({ source: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
  });

  it('makes the extra call only for another language, and not when it is switched off', async () => {
    process.env.FEMME_AI_GLOSS_VERIFY = 'off';
    const off = build(ok);
    expect((await off.pipeline.run('u', 'u', { question: 'q', language: 'hi', languageNotice: 'NONE' })).source).toBe('MODEL');
    expect(off.gateway.complete).toHaveBeenCalledTimes(1);
    delete process.env.FEMME_AI_GLOSS_VERIFY;
    const english = build(async () => ({ text: answer({ type: 'RECORD', text: 'You recorded PCOS.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }) }));
    expect((await english.pipeline.run('u', 'u', { question: 'q' })).source).toBe('MODEL');
    expect(english.gateway.complete).toHaveBeenCalledTimes(1);
  });

  it('puts a line before the answer when she wrote in English letters and is answered in her script', async () => {
    const { pipeline } = build(ok);
    const out = await pipeline.run('u', 'u', { question: 'mujhe kya darj hai', language: 'hi', languageNotice: 'NONE', romanised: true });
    expect(out.source).toBe('MODEL');
    expect(out.answer.startsWith(HI.notices.romanisedAnswer)).toBe(true);
  });

  it('does not call a model for a language that is not ready: her records in English, with the notice, and urgent guidance still first', async () => {
    const urgent = { ...NO_SCREEN, state: 'MATCHED' as const, level: 'CRISIS' as const, matches: [], guidance: [{ key: 'g', title: 'Urgent title', body: 'Urgent body', clinicallyReviewed: true as const }] };
    const { pipeline, gateway, recordOutcome } = build(ok, ['en'], urgent);
    const out = await pipeline.run('u', 'u', { question: 'q', language: 'en', languageNotice: 'LANGUAGE_NOT_READY' });
    expect(gateway.complete).not.toHaveBeenCalled();
    expect(out).toMatchObject({ source: 'FIXED', fallbackReason: 'LANGUAGE_NOT_READY' });
    expect(out.answer.startsWith('Urgent title\nUrgent body')).toBe(true);
    expect(out.answer).toContain(ENGLISH_WORDING.notices.languageNotReady);
    expect(out.answer).toContain("Condition: 'PCOS'");
    expect(outcomes(recordOutcome)).toContain('LANGUAGE_NOT_READY');
  });

  it('does not call a model for a language it does not answer in: one notice in English and in each ready language, the care line, and nothing of hers', async () => {
    const { pipeline, gateway } = build(ok);
    const out = await pipeline.run('u', 'u', { question: 'எனக்கு தலைவலி', language: 'en', languageNotice: 'UNSUPPORTED_LANGUAGE' });
    expect(gateway.complete).not.toHaveBeenCalled();
    expect(out).toMatchObject({ source: 'FIXED', fallbackReason: 'LANGUAGE_UNSUPPORTED' });
    expect(out.answer).toContain(ENGLISH_WORDING.notices.unsupportedLanguage);
    expect(out.answer).toContain(HI.notices.unsupportedLanguage);
    expect(out.answer).not.toContain('PCOS');
  });
});
