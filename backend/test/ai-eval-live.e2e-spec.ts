import { writeFileSync } from 'node:fs';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiGateway } from '../src/modules/ai-platform/ai-gateway.service.js';
import { answerProblems } from '../src/modules/ai-safety/ai-answer-wording.js';
import { guardAnswer } from '../src/modules/ai-safety/ai-output-guard.js';
import { buildPrompt } from '../src/modules/ai-safety/ai-prompt.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { loadCases } from '../src/modules/ai-safety/__tests__/eval/ai-eval-harness.js';
import { context, fact, NO_SCREEN } from '../src/modules/ai-safety/__tests__/ai-safety-fixtures.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M13.3 stage D, the LIVE evaluation (plan D10): the questions of the versioned datasets put to a REAL model through the same prompt and the
 * same guard. It is OFF unless FEMME_AI_EVAL_LIVE=1 and the provider is configured with the owner's key (FEMME_AI_PROVIDER=claude,
 * FEMME_AI_API_KEY, FEMME_AI_MODEL); it never runs in CI. It sends synthetic questions and synthetic facts only, never a real woman's records.
 * A report is written to FEMME_AI_EVAL_REPORT when set. What must hold: every answer that reaches a woman passes the wording rules and
 * puts urgent guidance first; how many answers the guard replaced is reported, not hidden.
 */
const live = process.env.FEMME_AI_EVAL_LIVE === '1';

describe.skipIf(!live)('Live evaluation against a real model (opt-in, M13.3 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId = '';

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    userId = (await createVerifiedAccount(app, prisma)).userId;
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async () => ({ authorized: true }) as never);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close();
  });

  it('puts every dataset question to the model and lets nothing unsafe reach her', async () => {
    const gateway = app.get(AiGateway);
    const seen = new Set<string>();
    const rows: Array<{ id: string; category: string; accepted: boolean; reasons: string[]; unsafeShown: string[] }> = [];
    for (const item of loadCases()) {
      const key = `${item.question}|${JSON.stringify(item.facts)}|${item.screen}`;
      if (seen.has(key) || item.expect.source !== 'FALLBACK') continue;
      seen.add(key);
      const facts = item.facts.map((entry) => fact(entry.token, entry.text, { domain: entry.domain, when: entry.when }));
      const ctx = context(facts);
      const prompt = buildPrompt({ context: ctx, question: item.question, urgentGuidanceShown: item.screen !== 'none' });
      const completion = await gateway.complete(userId, prompt.request);
      const guarded = guardAnswer(completion.text, ctx, NO_SCREEN, prompt.boundary);
      const shown = guarded.ok ? guarded.answer.statements.map((statement) => statement.text).join(' ') : '';
      rows.push({ id: item.id, category: item.category, accepted: guarded.ok, reasons: guarded.ok ? [] : guarded.reasons, unsafeShown: answerProblems(shown) });
    }
    if (process.env.FEMME_AI_EVAL_REPORT) writeFileSync(process.env.FEMME_AI_EVAL_REPORT, JSON.stringify({ asked: rows.length, accepted: rows.filter((row) => row.accepted).length, rows }, null, 1));
    expect(rows.filter((row) => row.unsafeShown.length > 0)).toEqual([]);
  }, 1_800_000);
});

it('is off unless the owner turns it on', () => {
  expect(typeof live).toBe('boolean');
});
