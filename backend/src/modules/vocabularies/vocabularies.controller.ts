import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { SearchVocabularyDto } from './dto/search-vocabulary.dto.js';
import { VOCABULARIES } from './vocabularies.js';
import { getVocabulary, searchTerms } from './vocabulary-registry.js';
import type { LabTestTerm } from './laboratory-tests.js';

/**
 * Reference data for clients (M2.3, D5): the FEMME vocabularies, plain-language labels marked as not clinically
 * reviewed. Any signed-in user may read it; it contains no health data.
 */
@Controller('health/vocabularies')
@UseGuards(JwtAuthGuard)
export class VocabulariesController {
  @Get()
  list() {
    return {
      vocabularies: VOCABULARIES.map((vocabulary) => ({
        key: vocabulary.key,
        title: vocabulary.title,
        version: vocabulary.version,
        reviewStatus: vocabulary.reviewStatus,
        source: vocabulary.source,
        termCount: vocabulary.terms.filter((term) => term.status === 'ACTIVE').length,
      })),
    };
  }

  @Get(':key')
  get(@Param('key') key: string, @Query() query: SearchVocabularyDto) {
    const vocabulary = getVocabulary(key);

    if (!vocabulary) {
      throw new NotFoundException('Vocabulary not found');
    }

    return {
      key: vocabulary.key,
      title: vocabulary.title,
      version: vocabulary.version,
      reviewStatus: vocabulary.reviewStatus,
      source: vocabulary.source,
      terms: searchTerms(key, query.q, query.limit ?? 50).map((term) => ({
        code: term.code,
        display: term.display,
        synonyms: term.synonyms ?? [],
        status: term.status,
        // M5.5: a laboratory test also says its LOINC code and its panel
        ...('loinc' in term ? { loinc: (term as LabTestTerm).loinc, loincDisplay: (term as LabTestTerm).loincDisplay, panel: (term as LabTestTerm).panel } : {}),
      })),
    };
  }
}
