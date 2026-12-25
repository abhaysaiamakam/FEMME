import { Injectable, Logger } from '@nestjs/common';

import type { AiContext } from '../ai-orchestrator/ai-context.service.js';
import { ContentServingService } from '../governance/content-serving.service.js';
import { wellnessKeysFor } from './ai-wellness-topics.js';

export const MAX_EDUCATION_CANDIDATES = 4;
export const MAX_EDUCATION_KEYS_TRIED = 12;
/** Reviewed text longer than this is not offered: an answer is not a library page. */
export const MAX_EDUCATION_CHARACTERS = 3000;

export interface EducationCandidate {
  /** E1, E2 ...: what the model may name; never a content key it could guess. */
  id: string;
  key: string;
  kind: 'GLOSSARY' | 'EDUCATION';
  title: string;
  body: string;
  lastReviewedOn: string | null;
  sources: Array<{ title: string; publisher: string }>;
}

/** A name made into the part of a content key it would be found under: lower case, letters and digits, single hyphens. */
export const slugOf = (value: string): string => value.toLowerCase().normalize('NFKC').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/**
 * The reviewed explanations FEMME AI may show for a question (M13.4 D7, D8, D24, AC5). **Deterministic**: the names her question and her
 * records bring up (her conditions and medicines the question mentions, the tests in her results) are looked up under the keys
 * `glossary-<name>` and `education-<name>` among published, reviewed, servable content. The model never sees a key and never writes an
 * explanation: it may name a candidate by its id, and FEMME shows the library's own text. Nothing is stored or logged about what was looked
 * up. With no reviewed content published, there are no candidates and the assistant says it has no reviewed explanation.
 */
@Injectable()
export class AiEducationService {
  private readonly logger = new Logger(AiEducationService.name);

  constructor(private readonly content: ContentServingService) {}

  /** The names to look for, most specific first: what the question names, then the tests and conditions of the facts. */
  namesFor(context: AiContext): string[] {
    const fromQuestion = context.needs.subjects.map((subject) => subject.label);
    const fromFacts = context.facts.filter((fact) => fact.subject && ['laboratory-results', 'conditions', 'medications', 'document-observations'].includes(fact.domain)).map((fact) => fact.subject!);
    return [...new Set([...fromQuestion, ...fromFacts].map(slugOf).filter((slug) => slug.length >= 2))];
  }

  /**
   * `question` is her words, read in memory for the wellness topics only (H5 E4) and never stored. Reviewed wellness items are tried first: she asked for
   * them by topic, and they say nothing about her records.
   */
  async candidates(context: AiContext, language = 'en', question?: string): Promise<EducationCandidate[]> {
    const wanted: Array<{ key: string; kind: EducationCandidate['kind'] }> = wellnessKeysFor(question).map((key) => ({ key, kind: 'EDUCATION' as const }));
    for (const slug of this.namesFor(context)) {
      wanted.push({ key: `glossary-${slug}`, kind: 'GLOSSARY' }, { key: `education-${slug}`, kind: 'EDUCATION' });
      if (wanted.length >= MAX_EDUCATION_KEYS_TRIED) break;
    }
    const found: EducationCandidate[] = [];
    for (const { key, kind } of wanted.slice(0, MAX_EDUCATION_KEYS_TRIED)) {
      if (found.length >= MAX_EDUCATION_CANDIDATES) break;
      try {
        const item = await this.content.get(key, language);
        if (item.body.length > MAX_EDUCATION_CHARACTERS) continue;
        found.push({
          id: `E${found.length + 1}`,
          key,
          kind,
          title: item.title,
          body: item.body,
          lastReviewedOn: item.review.lastReviewedOn ?? null,
          sources: item.sources.map((source) => ({ title: typeof source.title === 'string' ? source.title : '', publisher: typeof source.publisher === 'string' ? source.publisher : '' })).filter((source) => source.title),
        });
      } catch (error) {
        // not published or not servable is the ordinary case; anything else is reported by name only
        if ((error as { status?: number }).status !== 404) this.logger.warn({ msg: 'ai education: a lookup failed', error: error instanceof Error ? error.name : 'unknown' });
      }
    }
    return found;
  }
}

/** How reviewed content is shown: the library's own title and text, then when it was reviewed and from what. Built here, never by a model. */
export function educationText(candidate: EducationCandidate): string {
  const sources = candidate.sources.length > 0 ? ` Sources: ${candidate.sources.map((source) => (source.publisher ? `${source.title} (${source.publisher})` : source.title)).join('; ')}.` : '';
  const reviewed = candidate.lastReviewedOn ? `Reviewed content, last reviewed ${candidate.lastReviewedOn}.` : 'Reviewed content.';
  return `${candidate.title}\n${candidate.body}\n${reviewed}${sources}`;
}
