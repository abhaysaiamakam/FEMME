import { EventEmitter } from 'node:events';

import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { SseSession } from '../answer-stream.js';
import { splitSentences } from '../sentences.js';
import { decideTurn, VoiceTurnService } from '../../voice/voice-turn.service.js';
import type { TranscriptionResult } from '../../voice/voice.service.js';
import type { AssistantReply } from '../ai-assistant.service.js';

const fakeResponse = () => {
  const chunks: string[] = [];
  const res = Object.assign(new EventEmitter(), { headers: {} as Record<string, string>, writableEnded: false, flushed: false, write: (c: string) => (chunks.push(c), true), end: () => void (res.writableEnded = true), setHeader: (k: string, v: string) => void (res.headers[k] = v), flushHeaders: () => void (res.flushed = true) });
  return { res, chunks };
};
const events = (chunks: string[]) =>
  chunks
    .join('')
    .split('\n\n')
    .filter(Boolean)
    .map((block) => ({ event: /^event: (.*)$/m.exec(block)![1], data: JSON.parse(/^data: (.*)$/m.exec(block)![1]) as Record<string, unknown> }));
const reply = (answer: string): AssistantReply => ({ messageId: 'm1', replyToId: 'q1', answer, source: 'MODEL', fallbackReason: null, replayed: false, screen: null, sources: [], used: null, limits: [], education: [], draft: null, drafts: [] });

describe('cutting a checked answer into sentences (S1b B1)', () => {
  const cases: Record<string, string> = {
    english: 'Your cycle was 28 days. The last one was 31 days! Is that usual? Ask your doctor.',
    decimals: 'Your weight was 62.5 kg on 3.5.2026. Thyroxine 50 mcg is a common dose.',
    abbreviations: 'Some people, e.g. those with PCOS, have longer cycles, i.e. more than 35 days. Dr. Rao will say more.',
    list: 'You logged:\n1. A headache.\n2. A period start.\nThat is all.',
    hindi: 'आपका चक्र 28 दिन का था। पिछली बार 31 दिन का था। क्या यह सामान्य है? डॉक्टर से पूछिए।',
    telugu: 'మీ చక్రం 28 రోజులు. గత సారి 31 రోజులు. ఇది సాధారణమా? మీ డాక్టర్‌ని అడగండి.',
    kannada: 'ನಿಮ್ಮ ಚಕ್ರ 28 ದಿನಗಳು. ಕಳೆದ ಬಾರಿ 31 ದಿನಗಳು. ಇದು ಸಾಮಾನ್ಯವೇ? ನಿಮ್ಮ ವೈದ್ಯರನ್ನು ಕೇಳಿ.',
    quotes: 'She said "it hurts." Then she left (quietly). Done.',
    noEnd: 'no full stop at the end',
    spaces: '  leading and trailing spaces.  ',
    blankLines: 'One.\n\n\nTwo.\n\n',
    onlyMarks: '...',
    empty: '',
  };
  for (const [name, text] of Object.entries(cases)) {
    it(`gives the answer back exactly when joined: ${name}`, () => {
      const parts = splitSentences(text);
      expect(parts.join('')).toBe(text);
      for (const part of parts) expect(/[\p{L}\p{N}]/u.test(part) || parts.length === 1).toBe(true);
    });
  }

  it('cuts where a sentence ends and nowhere inside a number, an abbreviation or a list number', () => {
    expect(splitSentences(cases.english)).toHaveLength(4);
    expect(splitSentences(cases.decimals)).toHaveLength(2);
    expect(splitSentences(cases.abbreviations)).toHaveLength(2);
    expect(splitSentences(cases.hindi)).toHaveLength(4);
    expect(splitSentences(cases.telugu)).toHaveLength(4);
    expect(splitSentences(cases.kannada)).toHaveLength(4);
    expect(splitSentences('1. First thing.\n2. Second thing.').map((p) => p.trim())).toEqual(['1. First thing.', '2. Second thing.']);
  });

  it('cuts a very long sentence so that a voice can start, still losing nothing', () => {
    const long = `${'a few words, '.repeat(60)}end.`;
    const parts = splitSentences(long);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.join('')).toBe(long);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(240);
    const noSpaces = 'x'.repeat(700);
    expect(splitSentences(noSpaces).join('')).toBe(noSpaces);
  });
});

describe('the event stream (S1b B2)', () => {
  it('opens as an event stream that is never stored or buffered, and says it is working', () => {
    const { res, chunks } = fakeResponse();
    new SseSession(res as never, new EventEmitter() as never);
    expect(res.headers['Content-Type']).toContain('text/event-stream');
    expect(res.headers['Cache-Control']).toContain('no-store');
    expect(res.headers['X-Accel-Buffering']).toBe('no');
    expect(res.flushed).toBe(true);
    expect(events(chunks)[0].event).toBe('working');
  });

  it('releases the finished answer a sentence at a time, then the whole reply', () => {
    const { res, chunks } = fakeResponse();
    const session = new SseSession(res as never, new EventEmitter() as never);
    const result = session.release(reply('One thing. Two things. Three.'));
    const seen = events(chunks).slice(1);
    expect(seen.map((e) => e.event)).toEqual(['sentence', 'sentence', 'sentence', 'done']);
    expect(seen.slice(0, 3).map((e) => e.data.text).join('')).toBe('One thing. Two things. Three.');
    expect(seen[0].data).toMatchObject({ index: 0, total: 3 });
    expect((seen[3].data as { answer: string }).answer).toBe('One thing. Two things. Three.');
    expect(result).toEqual({ sentences: 3, released: 3, interrupted: false });
  });

  it('stops at once when she cuts in, and says how far it got', () => {
    const { res, chunks } = fakeResponse();
    const session = new SseSession(res as never, new EventEmitter() as never);
    const original = res.write;
    let writes = 0;
    res.write = (c: string) => {
      writes += 1;
      const sent = original(c);
      if (writes === 2) res.emit('close'); // she cuts in right after the second sentence went out
      return sent;
    };
    const result = session.release(reply('One. Two. Three. Four. Five.'));
    expect(result.interrupted).toBe(true);
    expect(result.released).toBe(2);
    expect(events(chunks).some((e) => e.event === 'done')).toBe(false);
    expect(session.send('sentence', {})).toBe(false);
  });

  it('says working while the answer is being made and nothing of the answer before it is finished', async () => {
    vi.useFakeTimers();
    try {
      const { res, chunks } = fakeResponse();
      const session = new SseSession(res as never, new EventEmitter() as never);
      let finish: (value: AssistantReply) => void = () => undefined;
      const work = session.whileWorking(() => new Promise<AssistantReply>((resolve) => (finish = resolve)), 5000);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(events(chunks).map((e) => e.event)).toEqual(['working', 'working', 'working']);
      expect(events(chunks).some((e) => e.event === 'sentence')).toBe(false);
      finish(reply('Checked answer.'));
      session.release(await work);
      expect(events(chunks).map((e) => e.event).slice(-2)).toEqual(['sentence', 'done']);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(events(chunks).filter((e) => e.event === 'working')).toHaveLength(3); // the beat stopped
    } finally {
      vi.useRealTimers();
    }
  });

  it('turns an error into an error event with its code, and a surprise into a plain one with no detail', () => {
    const { res, chunks } = fakeResponse();
    const session = new SseSession(res as never, new EventEmitter() as never);
    session.fail(new HttpException({ statusCode: 429, error: 'AI_QUESTION_LIMIT_HOUR', message: 'Try later.', retryAfterSeconds: 30 }, 429));
    session.fail(new Error('database password is hunter2'));
    const seen = events(chunks).slice(1);
    expect(seen[0]).toMatchObject({ event: 'error', data: { statusCode: 429, error: 'AI_QUESTION_LIMIT_HOUR', retryAfterSeconds: 30 } });
    expect(JSON.stringify(seen[1])).not.toContain('hunter2');
    expect(seen[1].data).toMatchObject({ statusCode: 500, error: 'INTERNAL' });
  });
});

const heard = (over: Partial<TranscriptionResult> = {}): TranscriptionResult => ({
  transcript: 'my head hurts', heardAs: null, language: 'en', romanised: false, mixed: false, seconds: 2, confidence: 0.95, repeat: null, review: [],
  urgent: { matched: false, level: null, guidance: [], help: null }, ...over,
});

describe('what a spoken turn does with what was heard (S1b B3)', () => {
  it('asks again for nothing usable, shows numbers and doubts first, answers clear speech, and answers urgent speech at once', () => {
    expect(decideTurn(heard({ repeat: 'NOTHING_HEARD' }))).toBe('REPEAT');
    expect(decideTurn(heard({ review: [{ kind: 'DOSE', text: 'thyroxine 50 mcg' }] }))).toBe('CONFIRM');
    expect(decideTurn(heard({ confidence: 0.69 }))).toBe('CONFIRM');
    expect(decideTurn(heard({ confidence: null }))).toBe('CONFIRM');
    expect(decideTurn(heard())).toBe('ANSWER');
    expect(decideTurn(heard({ confidence: 0.2, review: [{ kind: 'NUMBER', text: '3' }], urgent: { matched: true, level: 'EMERGENCY' as never, guidance: [], help: null } }))).toBe('ANSWER');
  });

  const make = (over: { transcribe?: () => Promise<TranscriptionResult>; ask?: () => Promise<AssistantReply> } = {}) => {
    const voice = { transcribe: vi.fn(over.transcribe ?? (async () => heard())) };
    const assistant = { ask: vi.fn(over.ask ?? (async () => reply('Rest and drink water. See a doctor if it lasts.'))) };
    const streams = { record: vi.fn(async () => undefined) };
    return { voice, assistant, streams, service: new VoiceTurnService(voice as never, assistant as never, streams as never) };
  };
  const session = () => {
    const { res, chunks } = fakeResponse();
    return { session: new SseSession(res as never, new EventEmitter() as never), chunks, res };
  };

  it('a clear turn: transcript, then the answer in sentences, then done; the answer was asked once, with her client id', async () => {
    const { service, assistant, streams } = make();
    const s = session();
    await service.turn('u1', 'c1', 'client-id-1', new Uint8Array([1]), s.session);
    expect(events(s.chunks).map((e) => e.event).filter((e) => e !== 'working')).toEqual(['transcript', 'sentence', 'sentence', 'done']);
    expect(assistant.ask).toHaveBeenCalledWith('u1', 'c1', { question: 'my head hurts', clientMessageId: 'client-id-1' });
    expect(streams.record).toHaveBeenCalledWith('u1', { sentences: 2, released: 2, interrupted: false }, true);
    expect(s.res.writableEnded).toBe(true);
  });

  it('a turn with a dose stops at confirm, and nothing is asked', async () => {
    const { service, assistant } = make({ transcribe: async () => heard({ transcript: 'thyroxine 50 mcg', heardAs: 'thyroxine fifty mcg', review: [{ kind: 'DOSE', text: 'thyroxine 50 mcg' }] }) });
    const s = session();
    await service.turn('u1', 'c1', 'client-id-1', new Uint8Array([1]), s.session);
    const kinds = events(s.chunks).map((e) => e.event).filter((e) => e !== 'working');
    expect(kinds).toEqual(['transcript', 'confirm']);
    expect(assistant.ask).not.toHaveBeenCalled();
  });

  it('a turn that was not understood asks her to say it again and asks nothing', async () => {
    const { service, assistant } = make({ transcribe: async () => heard({ transcript: '', repeat: 'NOTHING_HEARD' }) });
    const s = session();
    await service.turn('u1', 'c1', 'client-id-1', new Uint8Array([1]), s.session);
    expect(events(s.chunks).map((e) => e.event)).toContain('repeat');
    expect(assistant.ask).not.toHaveBeenCalled();
  });

  it('refuses a missing or odd client message id as an error event, before anything is heard', async () => {
    const { service, voice } = make();
    const s = session();
    await service.turn('u1', 'c1', 'x', new Uint8Array([1]), s.session);
    expect(events(s.chunks).some((e) => e.event === 'error')).toBe(true);
    expect(voice.transcribe).not.toHaveBeenCalled();
  });

  it('waits for the answer to her last turn instead of failing, and gives up after the limit', async () => {
    const busy = new HttpException({ statusCode: 409, error: 'ANSWER_IN_PROGRESS', message: 'busy' }, 409);
    let calls = 0;
    const { service } = make({ ask: async () => (++calls < 3 ? Promise.reject(busy) : reply('Done now.')) });
    const s = session();
    await service.turn('u1', 'c1', 'client-id-1', new Uint8Array([1]), s.session, 5000, 1);
    expect(calls).toBe(3);
    expect(events(s.chunks).some((e) => e.event === 'done')).toBe(true);
    const stuck = make({ ask: () => Promise.reject(busy) });
    const t = session();
    await stuck.service.turn('u1', 'c1', 'client-id-2', new Uint8Array([1]), t.session, 20, 5);
    expect(events(t.chunks).find((e) => e.event === 'error')?.data).toMatchObject({ error: 'ANSWER_IN_PROGRESS' });
  });

  it('does not wait for a person who has already gone', async () => {
    const busy = new HttpException({ statusCode: 409, error: 'ANSWER_IN_PROGRESS', message: 'busy' }, 409);
    const { service, assistant } = make({ ask: () => Promise.reject(busy) });
    const { res } = fakeResponse();
    const s = new SseSession(res as never, new EventEmitter() as never);
    res.emit('close');
    await service.turn('u1', 'c1', 'client-id-1', new Uint8Array([1]), s, 60_000, 1);
    expect(assistant.ask).toHaveBeenCalledTimes(1);
  });
});
