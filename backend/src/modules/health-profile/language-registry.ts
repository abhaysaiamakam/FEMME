/**
 * Language registry (M1.5, OD-3, ADR-049). Only SUPPORTED languages can be
 * chosen. The language roadmap (which regional languages, when) is DD-044
 * settled by the owner on 2026-12-19 as English, Telugu, Hindi and Kannada
 * (M13.7). The three Indian languages are PLANNED (refused as a preference):
 * the application has no translations of its own yet, and FEMME AI answers in
 * a language by that language's published, reviewed language pack and not by
 * this registry. A language becomes SUPPORTED here only when its translations
 * exist and a reviewed pack is published; a test holds that none is before.
 */
export const LANGUAGES = {
  en: { status: 'SUPPORTED', name: 'English' },
  te: { status: 'PLANNED', name: 'Telugu' },
  hi: { status: 'PLANNED', name: 'Hindi' },
  kn: { status: 'PLANNED', name: 'Kannada' },
} as const satisfies Record<string, { status: 'SUPPORTED' | 'PLANNED'; name: string }>;

export type LanguageCode = keyof typeof LANGUAGES;

export function isSupportedLanguage(code: unknown): code is LanguageCode {
  return (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(LANGUAGES, code) &&
    LANGUAGES[code as LanguageCode].status === 'SUPPORTED'
  );
}

/** Capture default for new users and the display default (plan §4.2). */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
export const DEFAULT_LANGUAGE: LanguageCode = 'en';
