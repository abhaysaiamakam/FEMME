import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AnswerLanguage } from '../ai-safety/ai-language.js';
import { SpeechUnavailable, type SpeechEngine, type Transcription } from './speech-engine.js';

/**
 * Speech for the four languages without asking her which one (S1c). Whisper hears every recording (it is good at English and Hindi and at
 * saying which of those it heard) and the three Indian-language models (Telugu, Kannada, Hindi) hear it at the same time; the transcript
 * of the most confident one is used. The numbers below were chosen from the evaluation (`S1C-STAGES.md`), and are tested.
 */
export type IndicLanguage = 'te' | 'kn' | 'hi';
export interface IndicCandidate {
  language: IndicLanguage;
  text: string;
  /** 0 to 1: high when the model is sure of what it wrote. Not a probability of being right. */
  confidence: number;
}
export interface IndicRunner {
  run(wavPath: string, signal: AbortSignal): Promise<IndicCandidate[]>;
}

/** Whisper must be at least this sure it heard English for its transcript to be used without the Indian-language models. */
export const ENGLISH_MIN = 0.6;
/** An Indian-language model is used only when it is at least this confident; below it she is asked to say it again. */
export const INDIC_FLOOR = 0.5;
/** Extra weight for the language Whisper also heard (it is right about Hindi and English), so a close call goes the way the two agree. */
export const AGREEMENT_BONUS = 0.05;
/** Whisper's own Hindi call this sure keeps the Hindi model in charge: Hindi speech is not given to Telugu or Kannada. */
export const HINDI_MIN = 0.8;

export type Route = 'ENGLISH' | 'INDIC' | 'WHISPER' | 'UNSURE';

export function chooseTranscript(whisper: Transcription | null, candidates: readonly IndicCandidate[]): { heard: Transcription; route: Route } {
  const spoken = whisper && whisper.text.trim() !== '';
  if (spoken && whisper.language === 'en' && (whisper.confidence ?? 0) >= ENGLISH_MIN) return { heard: whisper, route: 'ENGLISH' };
  const hindiHeard = spoken && whisper.language === 'hi' && (whisper.confidence ?? 0) >= HINDI_MIN;
  const usable = candidates.filter((candidate) => candidate.text.trim() !== '' && (!hindiHeard || candidate.language === 'hi'));
  const scored = usable
    .map((candidate) => ({ candidate, score: candidate.confidence + (whisper?.language === candidate.language ? AGREEMENT_BONUS : 0) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.candidate;
  if (best && best.confidence >= INDIC_FLOOR) return { heard: { text: best.text, language: best.language, confidence: best.confidence }, route: 'INDIC' };
  if (spoken && (whisper.language === 'en' || whisper.language === 'hi')) return { heard: whisper, route: 'WHISPER' };
  // nobody is sure: the best guess goes back with its low confidence, so that she is asked to say it again
  if (best) return { heard: { text: best.text, language: best.language, confidence: best.confidence }, route: 'UNSURE' };
  return { heard: spoken ? { ...whisper, confidence: Math.min(whisper.confidence ?? 0, 0.3) } : { text: '', language: null, confidence: 0 }, route: 'UNSURE' };
}

export class RoutedSpeechEngine implements SpeechEngine {
  readonly key = 'routed' as const;
  /** The route of the last recording heard: for the evaluation only. */
  lastRoute: Route | null = null;
  constructor(
    private readonly whisper: SpeechEngine,
    private readonly indic: IndicRunner,
  ) {}

  async transcribe(wavPath: string, signal: AbortSignal, languageHint?: AnswerLanguage): Promise<Transcription> {
    if (languageHint === 'en') {
      this.lastRoute = 'ENGLISH';
      return this.whisper.transcribe(wavPath, signal, 'en');
    }
    // both listen at once; one failing does not stop the other (an Indian-language failure still lets English and Hindi work)
    const [heard, candidates] = await Promise.allSettled([this.whisper.transcribe(wavPath, signal), this.indic.run(wavPath, signal)]);
    if (heard.status === 'rejected' && candidates.status === 'rejected') throw new SpeechUnavailable();
    const chosen = chooseTranscript(heard.status === 'fulfilled' ? heard.value : null, candidates.status === 'fulfilled' ? candidates.value : []);
    this.lastRoute = chosen.route;
    return chosen.heard;
  }
}

/** The models' files are a community conversion, so each file's SHA-256 must match the one written in the repository before they are used (S1c D7). */
export interface Manifest {
  files: Record<string, string>;
}

export function readManifest(path: string): Manifest {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
  if (!parsed.files || typeof parsed.files !== 'object') throw new SpeechUnavailable();
  return parsed;
}

const sha256 = (path: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });

export async function verifyModels(folder: string, manifest: Manifest): Promise<void> {
  const names = Object.keys(manifest.files);
  if (names.length === 0) throw new SpeechUnavailable();
  for (const name of names) {
    let actual: string;
    try {
      actual = await sha256(join(folder, name));
    } catch {
      throw new SpeechUnavailable();
    }
    if (actual !== manifest.files[name]) throw new SpeechUnavailable();
  }
}

const LANGUAGES = new Set<string>(['te', 'kn', 'hi']);

/** What the Python command printed, checked: anything else is a failure, never a transcript. */
export function parseCandidates(stdout: string): IndicCandidate[] {
  const line = stdout.trim().split('\n').pop() ?? '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new SpeechUnavailable();
  }
  const list = (parsed as { candidates?: unknown })?.candidates;
  if (!Array.isArray(list) || list.length === 0 || list.length > 3) throw new SpeechUnavailable();
  return list.map((item) => {
    const { language, text, confidence } = (item ?? {}) as Record<string, unknown>;
    if (typeof language !== 'string' || !LANGUAGES.has(language) || typeof text !== 'string' || typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) throw new SpeechUnavailable();
    return { language: language as IndicLanguage, text: text.slice(0, 4000), confidence };
  });
}

/** The Python command of `voice-indic/transcribe.py`, run with fixed arguments and no shell. */
export class CommandIndicRunner implements IndicRunner {
  private verified: Promise<void> | null = null;
  constructor(
    private readonly python: string,
    private readonly script: string,
    private readonly models: string,
    private readonly manifest: Manifest,
    private readonly timeoutMs = 60_000,
  ) {}

  private check(): Promise<void> {
    this.verified ??= verifyModels(this.models, this.manifest).catch((error) => {
      this.verified = null; // a failed check is tried again, never remembered as good
      throw error;
    });
    return this.verified;
  }

  async run(wavPath: string, signal: AbortSignal): Promise<IndicCandidate[]> {
    await this.check();
    return new Promise((resolve, reject) => {
      const child = execFile(this.python, [this.script, '--models', this.models, '--wav', wavPath], { timeout: this.timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, shell: false }, (error, stdout) => {
        if (error) return reject(new SpeechUnavailable());
        try {
          resolve(parseCandidates(stdout));
        } catch (failure) {
          reject(failure);
        }
      });
      signal.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
    });
  }
}
