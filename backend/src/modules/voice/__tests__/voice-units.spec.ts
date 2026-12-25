import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { detectLanguage } from '../../ai-safety/ai-language.js';
import { AudioRefused, MAX_AUDIO_BYTES, prepareAudio, secondsOfWav, sniffAudio } from '../audio.js';
import { LOW_CONFIDENCE, needsRepeat, reviewFlags } from '../voice-review.js';
import { DisabledSpeechEngine, FakeSpeechEngine, LocalWhisperEngine, SpeechUnavailable, parseWhisper, resolveSpeechEngine } from '../speech-engine.js';
import { toSpeakable } from '../speakable.js';

const bytes = (...head: number[]) => Uint8Array.from([...head, ...Array.from({ length: Math.max(0, 64 - head.length) }, () => 0)]);
const text = (s: string) => Uint8Array.from(Array.from(s, (c) => c.charCodeAt(0)).concat(Array.from({ length: 32 }, () => 0)));
const WAV = text('RIFF\u0000\u0000\u0000\u0000WAVE');

/** A stand-in converter: a script that logs its arguments and writes a wav of the size asked for (the last argument is the output file). */
function fakeConverter(kind: 'ok' | 'fail' | 'long' | 'empty', seconds = 3) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-ffmpeg-'));
  const bin = join(dir, 'ffmpeg');
  const log = join(dir, 'args.log');
  const size = kind === 'long' ? 44 + 32000 * 70 : kind === 'empty' ? 44 : 44 + 32000 * seconds;
  const body = kind === 'fail' ? 'exit 1' : `out="\${@: -1}"; head -c ${size} /dev/zero > "$out"`;
  writeFileSync(bin, `#!/bin/bash\nprintf '%s\\n' "$@" > '${log}'\n${body}\n`);
  chmodSync(bin, 0o755);
  return { bin, log, args: () => readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}
const leftovers = () => readdirSync(tmpdir()).filter((name) => name.startsWith('femme-voice-'));

// Counting leftover files in the shared temporary folder raced with other tests creating their own (it failed one run in three): this
// file works in a temporary folder of its own, so only what these tests create is counted.
let ownTmp = '';
let savedTmp: string | undefined;
beforeAll(() => {
  savedTmp = process.env.TMPDIR;
  ownTmp = mkdtempSync(join(tmpdir(), 'voice-units-'));
  process.env.TMPDIR = ownTmp;
});
afterAll(() => {
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
});

describe('audio checks (S1 D6, D2)', () => {
  it('knows a recording from its first bytes, not its name', () => {
    expect(sniffAudio(WAV)).toBe('wav');
    expect(sniffAudio(text('OggS'))).toBe('ogg');
    expect(sniffAudio(text('ID3'))).toBe('mp3');
    expect(sniffAudio(bytes(0xff, 0xfb, 0x90))).toBe('mp3');
    expect(sniffAudio(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20))).toBe('m4a');
    expect(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('webm');
    for (const bad of [text('#!/bin/sh\nrm -rf /'), text('<html>'), text('MZ'), bytes(), text('#EXTM3U http://x')]) expect(sniffAudio(bad)).toBeNull();
  });

  it('refuses empty, oversized and non-audio files before any converter runs', async () => {
    const converter = fakeConverter('ok');
    await expect(prepareAudio(new Uint8Array(0), converter.bin)).rejects.toMatchObject({ reason: 'EMPTY' });
    await expect(prepareAudio(new Uint8Array(MAX_AUDIO_BYTES + 1), converter.bin)).rejects.toMatchObject({ reason: 'TOO_LARGE' });
    await expect(prepareAudio(text('#!/bin/sh'), converter.bin)).rejects.toMatchObject({ reason: 'NOT_AUDIO' });
    expect(existsSync(converter.log)).toBe(false);
  });

  it('converts with fixed arguments and no shell, forces the reader for the kind, limits the length, and deletes everything it wrote', async () => {
    const converter = fakeConverter('ok', 3);
    const before = leftovers().length;
    const prepared = await prepareAudio(WAV, converter.bin);
    expect(prepared.seconds).toBeCloseTo(3, 1);
    expect(existsSync(prepared.wavPath)).toBe(true);
    const args = converter.args();
    expect(args).toEqual(expect.arrayContaining(['-nostdin', '-protocol_whitelist', 'file', '-f', 'wav', '-vn', '-ac', '1', '-ar', '16000', '-t', '65']));
    expect(args.indexOf('-protocol_whitelist')).toBeLessThan(args.indexOf('-i'));
    expect(args[args.indexOf('-i') + 1]).toMatch(/femme-voice-[0-9a-f-]+\/in\.bin$/);
    await prepared.remove();
    expect(existsSync(prepared.wavPath)).toBe(false);
    expect(leftovers().length).toBe(before);
  });

  it('refuses a recording over 60 seconds, a converter failure and an empty result, and leaves no file behind', async () => {
    const before = leftovers().length;
    await expect(prepareAudio(WAV, fakeConverter('long').bin)).rejects.toMatchObject({ reason: 'TOO_LONG' });
    await expect(prepareAudio(WAV, fakeConverter('fail').bin)).rejects.toMatchObject({ reason: 'UNREADABLE' });
    await expect(prepareAudio(WAV, fakeConverter('empty').bin)).rejects.toMatchObject({ reason: 'EMPTY' });
    await expect(prepareAudio(WAV, '/nonexistent/ffmpeg')).rejects.toBeInstanceOf(AudioRefused);
    expect(leftovers().length).toBe(before);
    expect(secondsOfWav(44 + 32000 * 10)).toBe(10);
  });

  it('picks the reader by kind so a file cannot choose another format', async () => {
    const converter = fakeConverter('ok');
    for (const [head, demuxer] of [[text('OggS'), 'ogg'], [bytes(0x1a, 0x45, 0xdf, 0xa3), 'matroska,webm'], [bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20), 'mov,mp4,m4a,3gp,3g2,mj2']] as const) {
      await (await prepareAudio(head, converter.bin)).remove();
      const args = converter.args();
      expect(args[args.indexOf('-f') + 1]).toBe(demuxer);
    }
  });
});

describe('speech engines (S1 D3)', () => {
  it('is disabled unless configured, never the fake in production, and needs a binary and a model for the local engine', () => {
    for (const env of [{}, { FEMME_VOICE_ENGINE: '' }, { FEMME_VOICE_ENGINE: 'disabled' }, { FEMME_VOICE_ENGINE: 'cloud-thing' }]) expect(resolveSpeechEngine(env as never).engine).toBeInstanceOf(DisabledSpeechEngine);
    expect(resolveSpeechEngine({ FEMME_VOICE_ENGINE: 'fake' } as never).engine.key).toBe('fake');
    expect(resolveSpeechEngine({ NODE_ENV: 'production', FEMME_VOICE_ENGINE: 'fake', FEMME_VOICE_ALLOW_PRODUCTION: 'yes' } as never).reason).toBe('FAKE_NOT_ALLOWED_IN_PRODUCTION');
    expect(resolveSpeechEngine({ NODE_ENV: 'production', FEMME_VOICE_ENGINE: 'local' } as never).reason).toBe('PRODUCTION_NOT_ALLOWED');
    expect(resolveSpeechEngine({ FEMME_VOICE_ENGINE: 'local' } as never).reason).toBe('LOCAL_NOT_FULLY_CONFIGURED');
    expect(resolveSpeechEngine({ FEMME_VOICE_ENGINE: 'local', FEMME_WHISPER_BIN: '/x/whisper', FEMME_WHISPER_MODEL: '/x/m.bin' } as never).engine.key).toBe('local');
  });

  it('reads whisper output: the text without sound labels, the language and its probability', () => {
    const out = parseWhisper('\n  my period started today [BLOOD]\n\n (music) and I have a headache \n', 'whisper: auto-detected language: en (p = 0.97)\n');
    expect(out).toEqual({ text: 'my period started today and I have a headache', language: 'en', confidence: 0.97 });
    expect(parseWhisper('नमस्ते', 'auto-detected language: hi (p = 0.88)')).toMatchObject({ language: 'hi', confidence: 0.88 });
    expect(parseWhisper('x', 'auto-detected language: fr (p = 0.9)').language).toBeNull();
    expect(parseWhisper('x', '').confidence).toBeNull();
  });

  it('runs the local command with fixed arguments, and fails closed when it fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-whisper-'));
    const log = join(dir, 'args.log');
    const ok = join(dir, 'whisper-ok');
    writeFileSync(ok, `#!/bin/bash\nprintf '%s\\n' "$@" > '${log}'\necho "auto-detected language: te (p = 0.91)" >&2\necho "నాకు తలనొప్పి ఉంది"\n`);
    const bad = join(dir, 'whisper-bad');
    writeFileSync(bad, '#!/bin/bash\nexit 3\n');
    chmodSync(ok, 0o755);
    chmodSync(bad, 0o755);
    const heard = await new LocalWhisperEngine(ok, '/models/m.bin').transcribe('/tmp/x.wav', new AbortController().signal);
    expect(heard).toEqual({ text: 'నాకు తలనొప్పి ఉంది', language: 'te', confidence: 0.91 });
    expect(readFileSync(log, 'utf8').split('\n').filter(Boolean)).toEqual(['-m', '/models/m.bin', '-f', '/tmp/x.wav', '-l', 'auto', '-nt']);
    await new LocalWhisperEngine(ok, '/models/m.bin').transcribe('/tmp/x.wav', new AbortController().signal, 'kn');
    expect(readFileSync(log, 'utf8').split('\n').filter(Boolean).slice(4, 6)).toEqual(['-l', 'kn']);
    await expect(new LocalWhisperEngine(bad, '/m').transcribe('/tmp/x.wav', new AbortController().signal)).rejects.toBeInstanceOf(SpeechUnavailable);
    await expect(new LocalWhisperEngine('/nonexistent/w', '/m').transcribe('/tmp/x.wav', new AbortController().signal)).rejects.toBeInstanceOf(SpeechUnavailable);
    const fake = new FakeSpeechEngine();
    expect((await fake.transcribe('/p')).text).toBe('my period started today');
    expect(fake.seen).toEqual(['/p']);
  });
});

describe('checking what was heard (S1 D8)', () => {
  it('names numbers, doses with the word before them, and dates, in any of the four scripts', () => {
    const flags = reviewFlags('took thyroxine 50 mcg this morning, started on 3 March, weight 62 kg, pain 7');
    expect(flags).toEqual(expect.arrayContaining([
      { kind: 'DOSE', text: 'thyroxine 50 mcg' },
      { kind: 'DATE', text: '3 March' },
      { kind: 'NUMBER', text: '7' },
    ]));
    expect(flags.some((flag) => flag.kind === 'DOSE' && flag.text.includes('62 kg'))).toBe(true);
    expect(reviewFlags('मुझे ५ दिन से दर्द है').map((f) => f.text)).toContain('5');
    expect(reviewFlags('నాకు ౩ రోజులుగా తలనొప్పి').map((f) => f.text)).toContain('3');
    expect(reviewFlags('ನನಗೆ ೨ ದಿನಗಳಿಂದ').map((f) => f.text)).toContain('2');
    expect(reviewFlags('मैंने थायरॉक्सिन 50 एमसीजी ली').some((f) => f.kind === 'DOSE' && f.text.includes('50'))).toBe(true);
    expect(reviewFlags('నేను థైరాక్సిన్ 50 ఎంసిజి వేసుకున్నాను').some((f) => f.kind === 'DOSE')).toBe(true);
    expect(reviewFlags('ನಾನು ಥೈರಾಕ್ಸಿನ್ 50 ಎಂಸಿಜಿ ತೆಗೆದುಕೊಂಡೆ').some((f) => f.kind === 'DOSE')).toBe(true);
    expect(reviewFlags('I feel tired and low today')).toEqual([]);
  });

  it('asks her to say it again when nothing, an unsupported language, or low confidence was heard', () => {
    const en = detectLanguage('my period started');
    expect(needsRepeat('my period started', 0.9, en)).toBeNull();
    expect(needsRepeat('my period started', null, en)).toBeNull();
    expect(needsRepeat('   ...  ', 0.9, en)).toBe('NOTHING_HEARD');
    expect(needsRepeat('my period started', LOW_CONFIDENCE - 0.01, en)).toBe('LOW_CONFIDENCE');
    expect(needsRepeat('வணக்கம் எனக்கு தலைவலி', 0.9, detectLanguage('வணக்கம் எனக்கு தலைவலி'))).toBe('NOT_A_SUPPORTED_LANGUAGE');
  });
});

describe('words a phone can read aloud (S1 D5)', () => {
  it('removes markup, links and symbols and writes common units out, without changing the words', () => {
    const out = toSpeakable('**You recorded** thyroxine 50 mcg.\n- Take care\n- See [your report](https://x.example/r) https://x.example/y\n`ok` 12%');
    expect(out.language).toBe('en');
    expect(out.text).toBe('You recorded thyroxine 50 micrograms. Take care. See your report. ok 12 percent');
  });
  it('reads the language, and leaves native-script text alone', () => {
    expect(toSpeakable('మీరు తలనొప్పిని నమోదు చేశారు.')).toEqual({ text: 'మీరు తలనొప్పిని నమోదు చేశారు.', language: 'te' });
    expect(toSpeakable('आपने सिरदर्द दर्ज किया है।').language).toBe('hi');
  });
});
