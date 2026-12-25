import type { AiContext } from '../../ai-orchestrator/ai-context.service.js';
import type { AiFact } from '../../ai-orchestrator/ai-facts.js';
import type { ScreenResult } from '../ai-input-screen.service.js';

/** Made-up facts for tests: nothing here is a real woman's record. */
export function fact(token: string, text: string, extra: Partial<AiFact> = {}): AiFact {
  return {
    token,
    category: 'CONDITIONS',
    origin: 'RECORD',
    domain: 'conditions',
    kind: 'record',
    text,
    when: '2026-11-03',
    ref: { table: 'Condition', id: `id-${token}` },
    provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
    flags: [],
    ...extra,
  } as AiFact;
}

export function context(facts: AiFact[] = [], extra: Partial<AiContext> = {}): AiContext {
  return {
    requestId: 'req-1',
    safety: { state: 'NOT_ASSESSED', reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE' },
    needs: { categories: [], overview: false, withheld: [], intent: 'GENERAL', subjects: [], timeScope: null } as AiContext['needs'],
    categories: { used: ['CONDITIONS'], leftOut: [] },
    facts,
    dropped: 0,
    turns: null,
    findingsDropped: [],
    layersDropped: [],
    coverage: [],
    limits: [],
    window: { from: '2025-01-01', to: '2026-12-18' },
    steps: [],
    ...extra,
  } as AiContext;
}

export const NO_SCREEN: ScreenResult = { state: 'NOT_ASSESSED', level: null, matches: [], reasons: ['NO_PHRASE_MATCHED'], guidance: [], guidanceMissing: [], help: null };

export const answer = (...statements: Array<{ type: string; text?: string; code?: string; id?: string; cites?: string[] }>) => JSON.stringify({ statements });
export const BOUNDARY = 'b0und4ry00000000000000aa';
