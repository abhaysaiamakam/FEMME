import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Hard limits for one recording (S1 D6). */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_SECONDS = 60;
export const CONVERT_TIMEOUT_MS = 20_000;
const SAMPLE_RATE = 16_000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2;
const WAV_HEADER_BYTES = 44;

export type AudioKind = 'wav' | 'ogg' | 'mp3' | 'm4a' | 'webm';

/** What a file really is, from its first bytes. Never from the name or the type the client declared. */
export function sniffAudio(bytes: Uint8Array): AudioKind | null {
  const at = (offset: number, text: string) => text.split('').every((c, i) => bytes[offset + i] === c.charCodeAt(0));
  if (bytes.length < 12) return null;
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'wav';
  if (at(0, 'OggS')) return 'ogg';
  if (at(0, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'mp3';
  if (at(4, 'ftyp')) return 'm4a';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  return null;
}

/** The reader forced for each kind, so a file cannot talk the converter into another format (a playlist that fetches addresses, say). */
const DEMUXER: Readonly<Record<AudioKind, string>> = { wav: 'wav', ogg: 'ogg', mp3: 'mp3', m4a: 'mov,mp4,m4a,3gp,3g2,mj2', webm: 'matroska,webm' };

export class AudioRefused extends Error {
  constructor(readonly reason: 'TOO_LARGE' | 'NOT_AUDIO' | 'TOO_LONG' | 'UNREADABLE' | 'EMPTY') {
    super(reason);
    this.name = 'AudioRefused';
  }
}

/** Seconds of speech in a 16 kHz 16-bit mono wav of the given size. */
export const secondsOfWav = (bytes: number) => Math.max(0, bytes - WAV_HEADER_BYTES) / BYTES_PER_SECOND;

export interface PreparedAudio {
  /** A 16 kHz mono wav, in a private temporary folder that {@link PreparedAudio.remove} deletes. */
  wavPath: string;
  seconds: number;
  remove(): Promise<void>;
}

/**
 * Checks the recording and turns it into a plain wav for the speech engine. The converter runs with fixed arguments and **no shell**
 * (the file name is made here and never comes from the client), under a time limit, and reads at most a little more than the longest
 * allowed recording. Everything it wrote is deleted by `remove()`, which the caller must call even when a later step fails (D2).
 */
export async function prepareAudio(bytes: Uint8Array, ffmpeg = process.env.FEMME_FFMPEG_BIN?.trim() || 'ffmpeg'): Promise<PreparedAudio> {
  if (bytes.length === 0) throw new AudioRefused('EMPTY');
  if (bytes.length > MAX_AUDIO_BYTES) throw new AudioRefused('TOO_LARGE');
  const kind = sniffAudio(bytes);
  if (!kind) throw new AudioRefused('NOT_AUDIO');
  const folder = join(tmpdir(), `femme-voice-${randomUUID()}`);
  await mkdir(folder, { mode: 0o700 });
  const remove = () => rm(folder, { recursive: true, force: true });
  try {
    const input = join(folder, 'in.bin');
    const output = join(folder, 'out.wav');
    await writeFile(input, bytes, { mode: 0o600 });
    await new Promise<void>((resolve, reject) => {
      execFile(
        ffmpeg,
        ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file', '-f', DEMUXER[kind], '-i', input, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-t', String(MAX_AUDIO_SECONDS + 5), '-f', 'wav', output],
        { timeout: CONVERT_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 64 * 1024, shell: false },
        (error) => (error ? reject(error) : resolve()),
      );
    }).catch(() => {
      throw new AudioRefused('UNREADABLE');
    });
    const size = (await stat(output).catch(() => null))?.size ?? 0;
    const seconds = secondsOfWav(size);
    if (seconds <= 0) throw new AudioRefused('EMPTY');
    if (seconds > MAX_AUDIO_SECONDS) throw new AudioRefused('TOO_LONG');
    return { wavPath: output, seconds: Math.round(seconds * 10) / 10, remove };
  } catch (error) {
    await remove();
    throw error;
  }
}
