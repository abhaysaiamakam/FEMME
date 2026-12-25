import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { AGREEMENT_BONUS, CommandIndicRunner, ENGLISH_MIN, INDIC_FLOOR, RoutedSpeechEngine, chooseTranscript, parseCandidates, readManifest, verifyModels, type IndicCandidate, type IndicRunner } from '../routed-speech-engine.js';
import { FakeSpeechEngine, SpeechUnavailable, resolveSpeechEngine, type Transcription } from '../speech-engine.js';

const heardBy = (text: string, language: Transcription['language'], confidence: number | null): Transcription => ({ text, language, confidence });
const cand = (language: IndicCandidate['language'], text: string, confidence: number): IndicCandidate => ({ language, text, confidence });
const folders: string[] = [];
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), 'femme-routed-'));
  folders.push(made);
  return made;
};
afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

describe('choosing the transcript (S1c D1)', () => {
  const none: IndicCandidate[] = [];
  it('uses Whisper for English it is sure of, and does not ask the Indian-language models for it', () => {
    const chosen = chooseTranscript(heardBy('my period started', 'en', 0.97), [cand('te', 'xxx', 0.9)]);
    expect(chosen.route).toBe('ENGLISH');
    expect(chosen.heard.text).toBe('my period started');
  });

  it('takes the most confident Indian-language model otherwise', () => {
    const chosen = chooseTranscript(heardBy('garbage', null, null), [cand('te', 'a', 0.62), cand('kn', 'b', 0.97), cand('hi', 'c', 0.7)]);
    expect(chosen).toMatchObject({ route: 'INDIC', heard: { text: 'b', language: 'kn' } });
  });

  it('keeps Hindi with the Hindi model when Whisper is sure it heard Hindi', () => {
    const chosen = chooseTranscript(heardBy('सुबह से सिर में दर्द', 'hi', 0.95), [cand('te', 'telugu', 0.99), cand('hi', 'hindi', 0.8)]);
    expect(chosen).toMatchObject({ route: 'INDIC', heard: { text: 'hindi', language: 'hi' } });
  });

  it('lets the language Whisper also heard win a close call', () => {
    const chosen = chooseTranscript(heardBy('x', 'kn', 0.4), [cand('te', 't', 0.8), cand('kn', 'k', 0.8 - AGREEMENT_BONUS / 2)]);
    expect(chosen.heard.language).toBe('kn');
  });

  it('falls back to Whisper English or Hindi when no Indian-language model is sure', () => {
    expect(chooseTranscript(heardBy('hello', 'en', ENGLISH_MIN - 0.1), [cand('te', 'x', INDIC_FLOOR - 0.1)])).toMatchObject({ route: 'WHISPER', heard: { text: 'hello' } });
  });

  it('hands back a low-confidence guess so that she is asked to say it again, and never an empty success', () => {
    const unsure = chooseTranscript(heardBy('', null, null), [cand('te', 'guess', 0.2)]);
    expect(unsure).toMatchObject({ route: 'UNSURE', heard: { confidence: 0.2 } });
    expect(chooseTranscript(null, none)).toMatchObject({ route: 'UNSURE', heard: { text: '', confidence: 0 } });
    const capped = chooseTranscript(heardBy('tamil words', null, 0.99), none);
    expect(capped.heard.confidence).toBeLessThanOrEqual(0.3);
  });

  it('ignores an empty candidate', () => {
    expect(chooseTranscript(null, [cand('te', '  ', 0.99), cand('kn', 'ok', 0.7)]).heard.text).toBe('ok');
  });
});

describe('the router engine', () => {
  const wav = '/tmp/none.wav';
  const signal = new AbortController().signal;
  it('runs both at once and uses the choice', async () => {
    const order: string[] = [];
    const whisper = new FakeSpeechEngine(async () => {
      order.push('whisper');
      return heardBy('', null, null);
    });
    const indic: IndicRunner = {
      async run() {
        order.push('indic');
        return [cand('te', 'తెలుగు', 0.9)];
      },
    };
    const engine = new RoutedSpeechEngine(whisper, indic);
    expect(await engine.transcribe(wav, signal)).toMatchObject({ text: 'తెలుగు', language: 'te' });
    expect(engine.lastRoute).toBe('INDIC');
    expect(order.sort()).toEqual(['indic', 'whisper']);
  });

  it('still answers English and Hindi when the Indian-language models fail, and says unavailable only when both fail', async () => {
    const broken: IndicRunner = { run: () => Promise.reject(new SpeechUnavailable()) };
    expect(await new RoutedSpeechEngine(new FakeSpeechEngine(heardBy('it hurts', 'en', 0.9)), broken).transcribe(wav, signal)).toMatchObject({ text: 'it hurts' });
    const deaf = new FakeSpeechEngine(() => Promise.reject(new SpeechUnavailable()));
    await expect(new RoutedSpeechEngine(deaf, broken).transcribe(wav, signal)).rejects.toBeInstanceOf(SpeechUnavailable);
    const working: IndicRunner = { run: async () => [cand('kn', 'ಕನ್ನಡ', 0.9)] };
    expect(await new RoutedSpeechEngine(deaf, working).transcribe(wav, signal)).toMatchObject({ text: 'ಕನ್ನಡ' });
  });

  it('with an English hint (evaluation only) does not run the Indian-language models', async () => {
    let ran = false;
    const engine = new RoutedSpeechEngine(new FakeSpeechEngine(heardBy('hi', 'en', 0.9)), {
      run: async () => {
        ran = true;
        return [];
      },
    });
    await engine.transcribe(wav, signal, 'en');
    expect(ran).toBe(false);
  });
});

describe('the Indian-language command', () => {
  it('checks what the command printed and fails closed on anything else', () => {
    expect(parseCandidates('noise\n{"candidates":[{"language":"te","text":"హలో","confidence":0.5}]}\n')).toEqual([cand('te', 'హలో', 0.5)]);
    const four = '{"language":"te","text":"x","confidence":0.1}';
    for (const bad of ['', 'not json', '{}', '{"candidates":[]}', '{"candidates":[{"language":"ta","text":"x","confidence":0.5}]}', '{"candidates":[{"language":"te","text":"x","confidence":2}]}', '{"candidates":[{"language":"te","text":5,"confidence":0.5}]}', `{"candidates":[${four},${four},${four},${four}]}`]) {
      expect(() => parseCandidates(bad), bad).toThrow(SpeechUnavailable);
    }
  });

  it('refuses model files that do not match the pinned checksums, and accepts ones that do', async () => {
    const dir = folder();
    mkdirSync(join(dir, 'te'));
    writeFileSync(join(dir, 'te', 'vocab.txt'), 'abc');
    const right = createHash('sha256').update('abc').digest('hex');
    await expect(verifyModels(dir, { files: { 'te/vocab.txt': right } })).resolves.toBeUndefined();
    await expect(verifyModels(dir, { files: { 'te/vocab.txt': 'f'.repeat(64) } })).rejects.toBeInstanceOf(SpeechUnavailable);
    await expect(verifyModels(dir, { files: { 'te/missing.bin': right } })).rejects.toBeInstanceOf(SpeechUnavailable);
    await expect(verifyModels(dir, { files: {} })).rejects.toBeInstanceOf(SpeechUnavailable);
  });

  it('runs the command with fixed arguments only after the checksums pass, and does not use a shell', async () => {
    const dir = folder();
    mkdirSync(join(dir, 'm'));
    writeFileSync(join(dir, 'm', 'f'), 'x');
    const log = join(dir, 'args.txt');
    const fake = join(dir, 'python');
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\nprintf '{"candidates":[{"language":"hi","text":"नमस्ते","confidence":0.9}]}\\n'\n`);
    chmodSync(fake, 0o755);
    const manifest = { files: { f: createHash('sha256').update('x').digest('hex') } };
    const runner = new CommandIndicRunner(fake, '/repo/transcribe.py', join(dir, 'm'), manifest);
    const awkward = '/tmp/a b; echo $(whoami) `id`.wav'; // a shell would split or run this; an argument list does not
    expect(await runner.run(awkward, new AbortController().signal)).toEqual([cand('hi', 'नमस्ते', 0.9)]);
    expect(readFileSync(log, 'utf8').split('\n').filter(Boolean)).toEqual(['/repo/transcribe.py', '--models', join(dir, 'm'), '--wav', awkward]);
    const wrong = new CommandIndicRunner(fake, '/repo/transcribe.py', join(dir, 'm'), { files: { f: '0'.repeat(64) } });
    await expect(wrong.run('/tmp/a.wav', new AbortController().signal)).rejects.toBeInstanceOf(SpeechUnavailable);
  });

  it('is configured only with everything it needs, the pinned manifest in the repository is complete, and it is never on in production by itself', () => {
    const base = { FEMME_VOICE_ENGINE: 'routed', FEMME_WHISPER_BIN: '/w', FEMME_WHISPER_MODEL: '/m', FEMME_INDIC_PYTHON: '/p', FEMME_INDIC_MODELS: '/models' } as NodeJS.ProcessEnv;
    expect(resolveSpeechEngine({ FEMME_VOICE_ENGINE: 'routed' } as NodeJS.ProcessEnv).reason).toBe('ROUTED_NOT_FULLY_CONFIGURED');
    expect(resolveSpeechEngine({ ...base, FEMME_INDIC_MANIFEST: '/nonexistent.json' }).reason).toBe('ROUTED_MANIFEST_UNREADABLE');
    expect(resolveSpeechEngine({ ...base, NODE_ENV: 'production' }).reason).toBe('PRODUCTION_NOT_ALLOWED');
    const ok = resolveSpeechEngine(base);
    expect(ok.reason).toBe('ROUTED');
    expect(ok.engine.key).toBe('routed');
    const manifest = readManifest('voice-indic/models.sha256.json');
    expect(Object.keys(manifest.files).sort()).toEqual(['hi/config.json', 'hi/model.int8.onnx', 'hi/vocab.txt', 'kn/config.json', 'kn/model.int8.onnx', 'kn/vocab.txt', 'te/config.json', 'te/model.int8.onnx', 'te/vocab.txt']);
    for (const hash of Object.values(manifest.files)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
