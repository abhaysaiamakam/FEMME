import { describe, expect, it, vi } from 'vitest';

import { AI_TOOLS, NOT_OFFERED } from '../../ai-safety/ai-tools.js';
import { actionContentHash, AiActionTokens, TOKEN_MINUTES } from '../ai-action-tokens.service.js';
import { SLOTS } from '../ai-log-extraction.js';
import { ACTION_KINDS, CLINICAL_KINDS, CONFIRMABLE, EFFECTS, KINDS } from '../ai-log-kinds.js';

describe('the policy of FEMME AI\'s actions (M13.6)', () => {
  it('lists exactly the action kinds, each routine, each needing the app\'s token, none sensitive', () => {
    expect(AI_TOOLS.map((tool) => tool.name).sort()).toEqual([...ACTION_KINDS].sort());
    for (const tool of AI_TOOLS) {
      expect(tool.class, tool.name).toBe('ROUTINE');
      expect(tool.requiresUserConfirmationToken, tool.name).toBe(true);
      expect(tool.scope.length, tool.name).toBeGreaterThan(20);
    }
  });

  it('shows every action with what it changes, as a draft she confirms; none is a clinical statement and none can be named by a model', () => {
    for (const kind of ACTION_KINDS) {
      expect(CONFIRMABLE.has(kind), kind).toBe(true);
      expect(CLINICAL_KINDS.has(kind), kind).toBe(false);
      expect((EFFECTS[kind] ?? '').length, kind).toBeGreaterThan(40);
      expect(KINDS[kind].label, kind).toBeTruthy();
      expect(Object.keys(SLOTS), kind).not.toContain(kind);
    }
  });

  it('names what FEMME AI never does, and no tool\'s scope reaches it', () => {
    expect(NOT_OFFERED.map((item) => item.name)).toEqual(expect.arrayContaining(['SHARE_RECORDS', 'CHANGE_PERMISSIONS', 'CONSENT', 'DELETE_DATA', 'EDIT_OR_STOP_MEDICINE_SCHEDULE', 'ACCOUNT_AND_SECURITY', 'SWITCH_CONDITION_PAGE', 'ORGANISE_APPOINTMENTS']));
    for (const item of NOT_OFFERED) expect(item.why.length).toBeGreaterThan(20);
    for (const tool of AI_TOOLS) expect(tool.scope).not.toMatch(/\b(?:share|permission|consent|delete|schedule edit)\b/i);
  });
});

describe('the content a confirmation token is bound to', () => {
  it('is the same for the same action whatever the order of its fields, and ignores her words, flags and questions', () => {
    const a = actionContentHash('QUIET_HOURS', { quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', existingVersion: 3 });
    expect(actionContentHash('QUIET_HOURS', { existingVersion: 3, quietEnd: '07:00', quietStart: '22:00', quietEnabled: true })).toBe(a);
    expect(actionContentHash('QUIET_HOURS', { quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', existingVersion: 3, reviewed: true, asked: ['quietEnd'], notices: ['x'], alsoMentioned: ['SLEEP'] })).toBe(a);
  });

  it('changes with any value, the kind or the version', () => {
    const base = actionContentHash('QUIET_HOURS', { quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', existingVersion: 3 });
    expect(actionContentHash('QUIET_HOURS', { quietEnabled: true, quietStart: '22:00', quietEnd: '08:00', existingVersion: 3 })).not.toBe(base);
    expect(actionContentHash('QUIET_HOURS', { quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', existingVersion: 4 })).not.toBe(base);
    expect(actionContentHash('UNIT_PREFERENCE', { quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', existingVersion: 3 })).not.toBe(base);
  });
});

describe('the token service on its own (M13.6 D4)', () => {
  const make = () => {
    const prisma = { aiActionToken: { updateMany: vi.fn(async () => ({ count: 0 })) } };
    const audits = { record: vi.fn(async () => undefined) };
    return { service: new AiActionTokens(prisma as never, audits as never), prisma, audits };
  };
  const draft = { id: 'd1', revision: 1, kind: 'QUIET_HOURS' as const, fields: { quietEnabled: false } };

  it.each([undefined, '', 'short', 'x'.repeat(42), 'x'.repeat(44), `${'x'.repeat(42)}!`])('refuses %j without asking the database and says only that it is invalid', async (token) => {
    const { service, prisma, audits } = make();
    await expect(service.consume('u1', draft, token)).rejects.toMatchObject({ status: 403, response: { error: 'ACTION_TOKEN_INVALID' } });
    expect(prisma.aiActionToken.updateMany).not.toHaveBeenCalled();
    if (token) expect(JSON.stringify(audits.record.mock.calls)).not.toContain(token);
  });

  it('consumes in one atomic statement bound to her, the draft, its revision, kind, content and time, and refuses when nothing matched', async () => {
    const { service, prisma } = make();
    const token = 'A'.repeat(43);
    await expect(service.consume('u1', draft, token)).rejects.toMatchObject({ status: 403 });
    const where = (prisma.aiActionToken.updateMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(Object.keys(where).sort()).toEqual(['actionKind', 'contentHash', 'draftId', 'draftRevision', 'expiresAt', 'tokenHash', 'usedAt', 'userId']);
    expect(where.usedAt).toBeNull();
    expect(where.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(where.tokenHash).not.toBe(token);
  });

  it('lasts five minutes', () => {
    expect(TOKEN_MINUTES).toBe(5);
  });
});
