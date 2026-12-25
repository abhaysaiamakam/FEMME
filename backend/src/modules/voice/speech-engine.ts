import { execFile } from 'node:child_process';

import { resolve as resolvePath } from 'node:path';

import type { AnswerLanguage } from '../ai-safety/ai-language.js';
import { CommandIndicRunner, readManifest, RoutedSpeechEngine } from './routed-speech-engine.js';

/** What a speech engine hands back. No audio, no names. */
export interface Transcription {
  text: string;
  /** The language the engine heard, when it says. FEMME reads the text's language again itself. */
  language: AnswerLanguage | null;
  /** 0 to 1, or null when the engine does not say. */
  confidence: number | null;
}

export type SpeechEngineKey = 'disabled' | 'fake' | 'local' | 'routed';

export interface SpeechEngine {
  readonly key: SpeechEngineKey;
  /** `languageHint` is for evaluation only (what the speaker really spoke); the product never has one, because she never picks a language. */
  transcribe(wavPath: string, signal: AbortSignal, languageHint?: AnswerLanguage): Promise<Transcription>;
}

export class SpeechUnavailable extends Error {
  constructor() {
    super('SPEECH_UNAVAILABLE');
    this.name = 'SpeechUnavailable';
  }
}

/** The default: no engine is reachable. */
export class DisabledSpeechEngine implements SpeechEngine {
  readonly key = 'disabled' as const;
  async transcribe(): Promise<never> {
    throw new SpeechUnavailable();
  }
}

/** For tests: answers from a script, never reads the file. */
export class FakeSpeechEngine implements SpeechEngine {
  readonly key = 'fake' as const;
  readonly seen: string[] = [];
  constructor(private readonly reply: Transcription | ((path: string) => Transcription | Promise<Transcription>) = { text: 'my period started today', language: 'en', confidence: 0.95 }) {}
  async transcribe(wavPath: string): Promise<Transcription> {
    this.seen.push(wavPath);
    return typeof this.reply === 'function' ? this.reply(wavPath) : this.reply;
  }
}

const LANGUAGE_LINE = /auto-detected language:\s*([a-z]{2,3})\s*\(p\s*=\s*([0-9.]+)\)/i;
const CODES: Readonly<Record<string, AnswerLanguage>> = { en: 'en', hi: 'hi', te: 'te', kn: 'kn' };

/**
 * whisper.cpp run as a command on this machine: free, no key, nothing leaves the laptop. Fixed arguments, no shell, the model path
 * from configuration only, a time limit. The language is detected by the engine (`-l auto`) and read from its log line (which is why the quiet flag `-np` is not used).
 */
export class LocalWhisperEngine implements SpeechEngine {
  readonly key = 'local' as const;
  constructor(
    private readonly binary: string,
    private readonly model: string,
    private readonly timeoutMs = 60_000,
  ) {}

  transcribe(wavPath: string, signal: AbortSignal, languageHint?: AnswerLanguage): Promise<Transcription> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.binary,
        ['-m', this.model, '-f', wavPath, '-l', languageHint ?? 'auto', '-nt'],
        { timeout: this.timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, shell: false },
        (error, stdout, stderr) => {
          if (error) return reject(new SpeechUnavailable());
          resolve(parseWhisper(stdout, stderr));
        },
      );
      signal.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
    });
  }
}

/** The transcript is stdout with the empty lines and any bracketed sound labels removed; the language and its probability come from the log. */
export function parseWhisper(stdout: string, stderr: string): Transcription {
  const text = stdout
    .split('\n')
    .map((line) => line.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  const found = LANGUAGE_LINE.exec(`${stderr}\n${stdout}`);
  const language = found ? (CODES[found[1].toLowerCase()] ?? null) : null;
  const probability = found ? Number(found[2]) : NaN;
  return { text, language, confidence: Number.isFinite(probability) ? Math.min(1, Math.max(0, probability)) : null };
}

export function resolveSpeechEngine(env: NodeJS.ProcessEnv = process.env): { engine: SpeechEngine; reason: string } {
  const wanted = (env.FEMME_VOICE_ENGINE ?? 'disabled').trim().toLowerCase();
  const off = (reason: string) => ({ engine: new DisabledSpeechEngine(), reason });
  if (wanted === '' || wanted === 'disabled') return off('NOT_CONFIGURED');
  if (env.NODE_ENV === 'production' && env.FEMME_VOICE_ALLOW_PRODUCTION !== 'yes') return off('PRODUCTION_NOT_ALLOWED');
  if (wanted === 'fake') return env.NODE_ENV === 'production' ? off('FAKE_NOT_ALLOWED_IN_PRODUCTION') : { engine: new FakeSpeechEngine(), reason: 'FAKE' };
  if (wanted === 'local') {
    const binary = env.FEMME_WHISPER_BIN?.trim();
    const model = env.FEMME_WHISPER_MODEL?.trim();
    if (!binary || !model) return off('LOCAL_NOT_FULLY_CONFIGURED');
    return { engine: new LocalWhisperEngine(binary, model), reason: 'LOCAL' };
  }
  if (wanted === 'routed') {
    const binary = env.FEMME_WHISPER_BIN?.trim();
    const model = env.FEMME_WHISPER_MODEL?.trim();
    const python = env.FEMME_INDIC_PYTHON?.trim();
    const models = env.FEMME_INDIC_MODELS?.trim();
    if (!binary || !model || !python || !models) return off('ROUTED_NOT_FULLY_CONFIGURED');
    try {
      const script = resolvePath(env.FEMME_INDIC_SCRIPT?.trim() || 'voice-indic/transcribe.py');
      const manifest = readManifest(resolvePath(env.FEMME_INDIC_MANIFEST?.trim() || 'voice-indic/models.sha256.json'));
      return { engine: new RoutedSpeechEngine(new LocalWhisperEngine(binary, model), new CommandIndicRunner(python, script, models, manifest)), reason: 'ROUTED' };
    } catch {
      return off('ROUTED_MANIFEST_UNREADABLE');
    }
  }
  return off('UNKNOWN_ENGINE');
}
