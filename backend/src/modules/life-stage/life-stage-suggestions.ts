import type { LifeStage, LifeStageSupportKind } from '../../generated/prisma/client.js';
import type { CurrentStage } from './life-stage-catalogue.js';

/**
 * What FEMME may point out, on request, from her own records (M12.1 plan §4, D4, D8). A suggestion is computed when she asks, is
 * never stored, never sent and never acted on; she may hide it for that one response and it comes back on the next while the
 * records still say so. It reads only whether records exist and their kind: never an outcome, a date, an age or how she uses the
 * app. Only her confirmed request changes a stage.
 */
export interface StageFacts {
  ongoingPregnancyId: string | null;
  /** The most recently ended pregnancy record; its outcome is never read. */
  endedPregnancyId: string | null;
  openTryingPeriodId: string | null;
  periodsStoppedStatementId: string | null;
}

export type SuggestionCode = 'ONGOING_PREGNANCY_RECORD' | 'OPEN_TRYING_PERIOD' | 'PREGNANCY_RECORD_ENDED' | 'PERIODS_STOPPED_STATEMENT';

export interface StageSuggestion {
  code: SuggestionCode;
  /** The stages she may choose from; the suggestion never picks one for her. */
  candidateStages: readonly LifeStage[];
  basedOn: { kind: LifeStageSupportKind; id: string };
  note: string;
}

export const SUGGESTION_CODES: readonly SuggestionCode[] = ['ONGOING_PREGNANCY_RECORD', 'OPEN_TRYING_PERIOD', 'PREGNANCY_RECORD_ENDED', 'PERIODS_STOPPED_STATEMENT'];

const NOTE = 'You may confirm a stage if it fits. Nothing changes unless you do.';

export function suggestStages(current: CurrentStage, facts: StageFacts, hidden: ReadonlySet<string> = new Set()): StageSuggestion[] {
  const found: StageSuggestion[] = [];
  if (facts.ongoingPregnancyId && current !== 'PREGNANT') {
    found.push({ code: 'ONGOING_PREGNANCY_RECORD', candidateStages: ['PREGNANT'], basedOn: { kind: 'PREGNANCY', id: facts.ongoingPregnancyId }, note: `You have an ongoing pregnancy record. ${NOTE}` });
  }
  if (facts.openTryingPeriodId && current !== 'CONCEIVING') {
    found.push({ code: 'OPEN_TRYING_PERIOD', candidateStages: ['CONCEIVING'], basedOn: { kind: 'TRYING_PERIOD', id: facts.openTryingPeriodId }, note: `You have a period of trying that has not ended. ${NOTE}` });
  }
  if (!facts.ongoingPregnancyId && facts.endedPregnancyId && current === 'PREGNANT') {
    found.push({ code: 'PREGNANCY_RECORD_ENDED', candidateStages: ['PREGNANCY_ENDED', 'POSTPARTUM'], basedOn: { kind: 'PREGNANCY', id: facts.endedPregnancyId }, note: `Your pregnancy record has ended, and your stage has not changed. ${NOTE}` });
  }
  if (facts.periodsStoppedStatementId && current !== 'PERIMENOPAUSE' && current !== 'MENOPAUSE') {
    found.push({ code: 'PERIODS_STOPPED_STATEMENT', candidateStages: ['PERIMENOPAUSE', 'MENOPAUSE'], basedOn: { kind: 'PERIODS_STOPPED_STATEMENT', id: facts.periodsStoppedStatementId }, note: `You said your periods have stopped. ${NOTE}` });
  }
  return found.filter((suggestion) => !hidden.has(suggestion.code));
}
