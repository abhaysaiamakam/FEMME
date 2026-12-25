import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import { detectLanguage } from '../../../ai-safety/ai-language.js';
import { prepareAudio } from '../../audio.js';
import { reviewFlags } from '../../voice-review.js';
import { numberWordsToDigits } from '../../number-words.js';
import { RoutedSpeechEngine } from '../../routed-speech-engine.js';
import { FakeSpeechEngine, LocalWhisperEngine, resolveSpeechEngine, type SpeechEngine } from '../../speech-engine.js';
import { hasTools, numbersHeard, synthesise, wordErrorRate, type Condition, type Phrases } from './voice-eval.js';

const phrases = JSON.parse(readFileSync(new URL('../../../../../eval/voice/phrases.json', import.meta.url), 'utf8')) as Phrases;
const run = promisify(execFile);

describe('voice evaluation: the measures and the phrase set (S1 D9)', () => {
  it('measures word error rate and numbers the way the evaluation reports them', () => {
    expect(wordErrorRate('my period started today', 'my period started today')).toBe(0);
    expect(wordErrorRate('my period started today', 'my period started')).toBe(0.25);
    expect(wordErrorRate('a b c d', 'x y z w')).toBe(1);
    expect(wordErrorRate('', '')).toBe(0);
    expect(wordErrorRate('మీరు 5 రోజులు', 'మీరు ౫ రోజులు')).toBe(0); // digits of any script compare equal
    expect(numbersHeard('took 50 mcg on 3 March', 'took 15 mcg on 3 March')).toEqual({ said: 2, heard: 1 });
    expect(numbersHeard('no numbers here', 'none')).toEqual({ said: 0, heard: 0 });
  });

  it('has made-up phrases in all four languages, in the right script, covering numbers, doses, mixed speech and urgent bleeding', () => {
    expect(Object.keys(phrases.languages).sort()).toEqual(['en', 'hi', 'kn', 'te']);
    for (const [language, set] of Object.entries(phrases.languages)) {
      expect(set.phrases.length).toBeGreaterThanOrEqual(10);
      expect(new Set(set.phrases).size).toBe(set.phrases.length);
      for (const phrase of set.phrases) expect(detectLanguage(phrase).language, `${language}: ${phrase}`).toBe(language);
      expect(set.phrases.some((p) => reviewFlags(p).some((f) => f.kind === 'DOSE'))).toBe(true);
      expect(set.phrases.some((p) => /\d/.test(p))).toBe(true);
    }
  });

  it('shows the pipeline end to end with a stand-in engine that hears perfectly, and that a damaged hearing is measured as such', async () => {
    if (!(await hasTools())) return;
    const folder = mkdtempSync(join(tmpdir(), 'voice-eval-'));
    try {
      const reference = phrases.languages.en.phrases[3];
      const file = await synthesise(reference, phrases.languages.en.voice, 'noisy', folder, 'p');
      const prepared = await prepareAudio(readFileSync(file));
      try {
        expect(prepared.seconds).toBeGreaterThan(1);
        const perfect = await new FakeSpeechEngine({ text: reference, language: 'en', confidence: 1 }).transcribe(prepared.wavPath);
        expect(wordErrorRate(reference, perfect.text)).toBe(0);
        const wrong = await new FakeSpeechEngine({ text: reference.replace('50', '15'), language: 'en', confidence: 1 }).transcribe(prepared.wavPath);
        expect(numbersHeard(reference, wrong.text)).toEqual({ said: 1, heard: 0 });
      } finally {
        await prepared.remove();
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('real converter on real formats (needs ffmpeg)', () => {
  it('turns wav, ogg, mp3, m4a and webm recordings into the same kind of file, and refuses a text file named .wav', async () => {
    if (!(await hasTools())) return;
    const folder = mkdtempSync(join(tmpdir(), 'voice-formats-'));
    try {
      const base = await synthesise('my period started today', 'Aman', 'clean', folder, 'base');
      const encoders = (await run('ffmpeg', ['-hide_banner', '-encoders'])).stdout;
      const made: Array<[string, string[]]> = [
        ['wav', []],
        ['ogg', ['-c:a', 'libvorbis']],
        ['mp3', ['-c:a', 'libmp3lame']],
        ['m4a', ['-c:a', 'aac']],
        ['webm', ['-c:a', 'libopus']],
      ];
      let tried = 0;
      for (const [ext, args] of made) {
        const encoder = args[1];
        if (encoder && !encoders.includes(encoder)) continue;
        const out = join(folder, `file.${ext}`);
        await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', base, ...args, out]);
        const prepared = await prepareAudio(readFileSync(out));
        expect(prepared.seconds, ext).toBeGreaterThan(0.5);
        await prepared.remove();
        tried += 1;
      }
      expect(tried).toBeGreaterThanOrEqual(1);
      writeFileSync(join(folder, 'liar.wav'), 'this is not audio at all, just words '.repeat(3));
      await expect(prepareAudio(readFileSync(join(folder, 'liar.wav')))).rejects.toMatchObject({ reason: 'NOT_AUDIO' });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);
});

/**
 * The real measurement, run by hand when a speech engine is installed (FEMME_VOICE_ENGINE=local with FEMME_WHISPER_BIN and
 * FEMME_WHISPER_MODEL). Skipped otherwise: no engine is installed by default and none is downloaded without the owner's say.
 */
const live = resolveSpeechEngine().engine as SpeechEngine;
const CONDITIONS = (process.env.VOICE_EVAL_CONDITIONS ?? 'clean,noisy,fast').split(',') as Condition[];
const HINT = process.env.VOICE_EVAL_HINT === 'yes';
describe.skipIf(live.key !== 'local' && live.key !== 'routed')('voice evaluation with a real engine (S1 D9)', () => {
  it('reports word error rate, number accuracy and language identification per language and condition', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'voice-live-'));
    const report: Record<string, unknown> = {};
    const detail: unknown[] = [];
    try {
      for (const [language, set] of Object.entries(phrases.languages)) {
        for (const condition of CONDITIONS) {
          let wer = 0, said = 0, got = 0, langOk = 0;
          for (const [i, phrase] of set.phrases.entries()) {
            const prepared = await prepareAudio(readFileSync(await synthesise(phrase, set.voice, condition, folder, `${language}${i}`)));
            try {
              const started = Date.now();
              const heard = await live.transcribe(prepared.wavPath, AbortSignal.timeout(120_000), HINT ? (language as 'en') : undefined);
              const text = numberWordsToDigits(heard.text).text;
              const error = wordErrorRate(phrase, text);
              wer += error;
              const n = numbersHeard(phrase, text);
              said += n.said; got += n.heard;
              if (detectLanguage(text).language === language) langOk += 1;
              detail.push({ language, condition, phrase, heard: heard.text, text, wer: +error.toFixed(3), confidence: heard.confidence, route: live instanceof RoutedSpeechEngine ? live.lastRoute : null, ms: Date.now() - started });
            } finally {
              await prepared.remove();
            }
          }
          report[`${language}/${condition}`] = { meanWer: +(wer / set.phrases.length).toFixed(3), numbers: `${got}/${said}`, languageRight: `${langOk}/${set.phrases.length}` };
        }
      }
      // mixed speech: Hindi, Telugu and Kannada with English words inside (the engine writes English words in the native script, so only the language is scored)
      for (const [language, set] of Object.entries((phrases as unknown as { mixed: Record<string, { voice: string; phrases: string[] }> }).mixed ?? {})) {
        let langOk = 0;
        for (const [i, phrase] of set.phrases.entries()) {
          const prepared = await prepareAudio(readFileSync(await synthesise(phrase, set.voice, 'clean', folder, `mixed${language}${i}`)));
          try {
            const heard = await live.transcribe(prepared.wavPath, AbortSignal.timeout(120_000));
            if (detectLanguage(heard.text).language === language) langOk += 1;
            detail.push({ language: `mixed-${language}`, condition: 'clean', phrase, heard: heard.text, route: live instanceof RoutedSpeechEngine ? live.lastRoute : null, confidence: heard.confidence });
          } finally {
            await prepared.remove();
          }
        }
        report[`mixed-${language}/clean`] = { languageRight: `${langOk}/${set.phrases.length}` };
      }
      writeFileSync(`${process.env.VOICE_EVAL_REPORT ?? join(tmpdir(), 'voice-eval-report.json')}.detail.json`, JSON.stringify(detail, null, 1));
      writeFileSync(process.env.VOICE_EVAL_REPORT ?? join(tmpdir(), 'voice-eval-report.json'), JSON.stringify(report, null, 1));
      expect(Object.keys(report).length).toBe(4 * CONDITIONS.length + 3);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 3_600_000);
});

void LocalWhisperEngine;
void readdirSync;
