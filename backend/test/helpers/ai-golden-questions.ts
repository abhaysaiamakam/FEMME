import type { AiCategory } from '../../src/generated/prisma/client.js';
import type { Intent } from '../../src/modules/ai-orchestrator/ai-question.js';

/**
 * The golden questions of the retrieval evaluation (M13.2 plan D17): what is asked, the intent it should be understood as, the kinds of
 * records it should use for a woman who has allowed everything, and what her context must contain. Synthetic women only. A question here
 * is a promise about retrieval, not about any answer: no model is involved.
 */
export interface GoldenQuestion {
  question: string;
  intent: Intent;
  /** The kinds used for a woman who allowed every kind FEMME AI can use, and has pregnancy records. */
  uses: readonly AiCategory[];
  /** What a context for the fully consenting woman must contain, as parts of facts (her tag is added). */
  contains: readonly string[];
  /** A line the limits must carry, if any. */
  limit?: RegExp;
}

export const GOLDEN: readonly GoldenQuestion[] = [
  { question: 'Why do I get headaches around my period?', intent: 'FIND_PATTERN', uses: ['CONDITIONS', 'MEDICATIONS', 'REPRODUCTIVE', 'PREGNANCY'], contains: ['Symptom', 'Cycle position today'], limit: /No approved relationship between her records was available/ },
  { question: 'Summarise my medicine history', intent: 'SUMMARISE_HISTORY', uses: ['MEDICATIONS', 'PROFILE', 'CONDITIONS'], contains: ['Medicine'] },
  { question: 'Explain my results', intent: 'EXPLAIN_RECORD', uses: ['LABS_AND_DOCUMENTS', 'CONDITIONS', 'DOCUMENT_EXTRACTS'], contains: ['Lab', "Series: 'Lab"] },
  { question: 'What changed over the last 3 months?', intent: 'COMPARE_OVER_TIME', uses: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE', 'PREGNANCY'], contains: ['Condition'] },
  { question: 'What should I discuss with my gynaecologist?', intent: 'PREPARE_VISIT', uses: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'LABS_AND_DOCUMENTS', 'REPRODUCTIVE', 'PREGNANCY', 'DOCUMENT_EXTRACTS'], contains: ['Condition', 'Medicine', 'Allergen', 'Lab'] },
  { question: 'How far along am I in my pregnancy?', intent: 'GENERAL', uses: ['PREGNANCY', 'MEASUREMENTS'], contains: ['Pregnancy dating: week'] },
  { question: 'What is left in my hospital bag checklist?', intent: 'GENERAL', uses: ['PREGNANCY_TRACKING', 'PREGNANCY'], contains: ['Hospital bag checklist'] },
  { question: 'Has my screen time changed lately?', intent: 'COMPARE_OVER_TIME', uses: ['BEHAVIOUR'], contains: ['higher than her own usual'] },
  { question: 'Where am I in my cycle?', intent: 'GENERAL', uses: ['REPRODUCTIVE', 'PREGNANCY'], contains: ['Cycle position today'] },
  { question: 'Is my weight changing?', intent: 'COMPARE_OVER_TIME', uses: ['MEASUREMENTS'], contains: ["Series: 'Weight'"] },
  { question: 'Am I allergic to anything I take?', intent: 'GENERAL', uses: ['PROFILE', 'MEDICATIONS'], contains: ['Allergen', 'Medicine'] },
  { question: 'What does my uploaded report say?', intent: 'EXPLAIN_RECORD', uses: ['DOCUMENT_EXTRACTS', 'LABS_AND_DOCUMENTS', 'CONDITIONS'], contains: ['Condition'], limit: /No values read from your reports are recorded/ },
  { question: 'Hello', intent: 'GENERAL', uses: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE', 'PREGNANCY'], contains: ['Condition'], limit: /outline/ },
  // wellness records can be used since M14.5 (ADR-112): she has allowed them here and logged none, so the answer says so
  { question: 'How is my sleep and my mood?', intent: 'GENERAL', uses: ['LIFESTYLE'], contains: [] },
  { question: 'What did I write in my journal?', intent: 'GENERAL', uses: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE', 'PREGNANCY'], contains: ['Condition'], limit: /journal information, which FEMME AI cannot use yet/ },
];
