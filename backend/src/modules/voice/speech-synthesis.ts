/**
 * The door for a spoken voice, defined now and switched off (S1 D5). A real voice, and any consented loved-one voice, belong to M13.8;
 * in S1 the phone reads the speakable text with its own voice.
 */
export interface SpeechSynthesizer {
  readonly key: 'disabled';
  synthesize(text: string, language: string, signal: AbortSignal): Promise<never>;
}

export class DisabledSynthesizer implements SpeechSynthesizer {
  readonly key = 'disabled' as const;
  async synthesize(): Promise<never> {
    throw new Error('SYNTHESIS_UNAVAILABLE');
  }
}
