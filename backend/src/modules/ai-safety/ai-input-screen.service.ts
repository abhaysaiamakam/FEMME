import { Injectable, Logger } from '@nestjs/common';

import { ContentServingService } from '../governance/content-serving.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { DEFAULT_REGION, HelpResourcesService, type HelpAnswer } from '../safety/help-resources.service.js';
import { NOT_CHECKED, screenText, type ScreenAssessment } from './ai-input-screen.js';
import { isTextRule } from './safety-text-rule.js';

export interface ScreenedGuidance {
  key: string;
  title: string;
  body: string;
  /** Always true: only reviewed, published content is served (GOV-036). */
  clinicallyReviewed: true;
}

export interface ScreenResult extends ScreenAssessment {
  /** The reviewed guidance of each matched rule, most urgent first. */
  guidance: ScreenedGuidance[];
  /** Guidance a matched rule names that is not published or not servable now: said, never replaced by invented text. */
  guidanceMissing: string[];
  /** The verified help lines of her region and language, only when something matched. */
  help: HelpAnswer | null;
}

const MAX_GUIDANCE = 5;

/**
 * The input screen of FEMME AI (M13.3 stage A). It reads the approved text rules at each call, screens the question, and for a match
 * fetches **only reviewed content and verified help resources**: no wording of an emergency or a crisis is ever the model's. It
 * stores nothing and logs no question text. A failure is NOT_ASSESSED, never "safe".
 */
@Injectable()
export class AiInputScreenService {
  private readonly logger = new Logger(AiInputScreenService.name);

  constructor(
    private readonly rules: RuleRegistryService,
    private readonly content: ContentServingService,
    private readonly help: HelpResourcesService,
  ) {}

  async screen(question: string, options: { language?: string; region?: string } = {}): Promise<ScreenResult> {
    const language = options.language ?? 'en';
    const region = options.region ?? DEFAULT_REGION;
    let assessment: ScreenAssessment;
    try {
      const approved = await this.rules.approvedSafetyRules();
      assessment = screenText(question, approved.filter((rule) => isTextRule(rule.parameters)).map((rule) => ({ key: rule.key, version: rule.version, parameters: rule.parameters })), language);
    } catch (error) {
      this.logger.warn({ msg: 'ai input screen failed', error: error instanceof Error ? error.name : 'unknown' });
      return { ...NOT_CHECKED, guidance: [], guidanceMissing: [], help: null };
    }
    if (assessment.state !== 'MATCHED') return { ...assessment, guidance: [], guidanceMissing: [], help: null };

    const guidance: ScreenedGuidance[] = [];
    const guidanceMissing: string[] = [];
    const written = new Map(assessment.matches.map((match) => [match.guidanceContentKey, match.language]));
    for (const key of [...new Set(assessment.matches.map((match) => match.guidanceContentKey))].slice(0, MAX_GUIDANCE)) {
      try {
        // the reviewed guidance in her language when there is one, else in the language its rule is written in: urgent guidance is never withheld for want of a translation
        const item = await this.content.get(key, language).catch(() => this.content.get(key, written.get(key) ?? language));
        guidance.push({ key, title: item.title, body: item.body, clinicallyReviewed: true });
      } catch {
        guidanceMissing.push(key);
      }
    }
    let help: HelpAnswer | null = null;
    try {
      help = await this.help.answer(region, language);
    } catch (error) {
      this.logger.warn({ msg: 'ai input screen: help resources failed', error: error instanceof Error ? error.name : 'unknown' });
    }
    return { ...assessment, guidance, guidanceMissing, help };
  }
}
