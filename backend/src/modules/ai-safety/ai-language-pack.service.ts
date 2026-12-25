import { Injectable, Logger } from '@nestjs/common';

import { ContentServingService } from '../governance/content-serving.service.js';
import { ANSWER_LANGUAGES, type AnswerLanguage } from './ai-language.js';
import { ENGLISH_WORDING, packContentKey, parsePack, type PackProblem, type Wording } from './ai-wording.js';

export interface PackState {
  language: AnswerLanguage;
  /** English is always ready; any other language is ready only with a published, reviewed, valid pack. */
  ready: boolean;
  wording: Wording;
  problems: PackProblem[];
  /** The published pack could not be read as a pack (a problem), as opposed to no pack being published. */
  published: boolean;
}

/**
 * The reviewed language packs (M13.7 D3): one governed content item per language, `ai-language-pack-<language>`, published through the content
 * workflow (draft, review, publish, retire) and served only when published. **A language is ready only with a pack that is
 * published and valid**; there is no other way a language becomes one FEMME answers in. Read at the time of the request, never cached.
 */
@Injectable()
export class AiLanguagePackService {
  private readonly logger = new Logger(AiLanguagePackService.name);

  constructor(private readonly content: ContentServingService) {}

  async state(language: AnswerLanguage): Promise<PackState> {
    if (language === 'en') return { language, ready: true, wording: ENGLISH_WORDING, problems: [], published: true };
    try {
      const item = await this.content.get(packContentKey(language), language);
      const parsed = parsePack(item.body, language);
      if (parsed.ok) return { language, ready: true, wording: parsed.wording, problems: [], published: true };
      this.logger.warn({ msg: 'ai language pack is published but not valid', language, problems: parsed.problems });
      return { language, ready: false, wording: ENGLISH_WORDING, problems: parsed.problems, published: true };
    } catch {
      return { language, ready: false, wording: ENGLISH_WORDING, problems: [], published: false };
    }
  }

  async ready(language: AnswerLanguage): Promise<boolean> {
    return (await this.state(language)).ready;
  }

  /** Every language that can be answered in now. */
  async readyLanguages(): Promise<AnswerLanguage[]> {
    const states = await Promise.all(ANSWER_LANGUAGES.map((language) => this.state(language)));
    return states.filter((state) => state.ready).map((state) => state.language);
  }
}
