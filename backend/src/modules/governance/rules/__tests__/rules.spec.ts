import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { StaffRole } from '../../../../generated/prisma/client.js';
import type { StaffPrincipal } from '../../../staff/staff-auth.guard.js';
import { RuleAdminService } from '../rule-admin.service.js';
import { RULE_KIND_KEYS, RULE_KINDS, PARAMETERS_MAX_BYTES } from '../rule-kinds.js';
import { assertParametersAllowed, jsonDepth } from '../rule-parameters.js';
import { RULE_DEPENDENCIES } from '../rule-dependencies.js';

describe('rule kinds (M3.3, plan D2)', () => {
  it('are exactly the four names of GOV-030', () => {
    expect(RULE_KIND_KEYS).toEqual(['THRESHOLD', 'CALCULATION_METHOD', 'RELATIONSHIP', 'SAFETY_RULE']);
    for (const kind of RULE_KIND_KEYS) expect(RULE_KINDS[kind].title.length).toBeGreaterThan(0);
  });
});

describe('the registry ships empty (plan D10)', () => {
  it('declares no module dependency on any rule', () => {
    expect(RULE_DEPENDENCIES).toEqual([]);
  });

  it('seeds no rule in any migration', () => {
    const migrations = join(resolve(import.meta.dirname, '../../../../../prisma/migrations'));
    for (const dir of readdirSync(migrations).filter((name) => /rule_registry/.test(name))) {
      const sql = readFileSync(join(migrations, dir, 'migration.sql'), 'utf8');
      expect(sql, dir).not.toMatch(/INSERT\s+INTO\s+"Rule/i);
    }
  });
});

describe('parameters guardrails (plan D3)', () => {
  const rejects = (value: unknown) => {
    try {
      assertParametersAllowed(value);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect(((error as BadRequestException).getResponse() as { error: string }).error).toBe('RULE_PARAMETERS_INVALID');
      return true;
    }
    return false;
  };

  it('accepts an absent value and a plain object, and measures depth', () => {
    expect(assertParametersAllowed(undefined)).toEqual({});
    expect(assertParametersAllowed({ a: 1, b: { c: [1, 2, { d: 3 }] } })).toEqual({ a: 1, b: { c: [1, 2, { d: 3 }] } });
    expect(jsonDepth(1)).toBe(0);
    expect(jsonDepth({})).toBe(1);
    expect(jsonDepth({ a: { b: { c: 1 } } })).toBe(3);
  });

  it('refuses a non-object, nesting deeper than 6 and anything over the size limit', () => {
    for (const bad of [null, 5, 'text', [1, 2]]) expect(rejects(bad), String(bad)).toBe(true);
    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 6; i += 1) deep = { n: deep };
    expect(rejects(deep)).toBe(true);
    expect(rejects({ a: 'x'.repeat(PARAMETERS_MAX_BYTES) })).toBe(true);
    expect(rejects({ a: 'x'.repeat(100) })).toBe(false);
  });
});

describe('only the rule registry reads the rule tables (GOV-030)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (name === 'generated' || name === 'node_modules') return [];
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });

  it('no file outside governance/rules touches a rule delegate', () => {
    const delegate = /\.(ruleDefinition|ruleVersion|ruleVersionEvidence|ruleUsage)\b/;
    const offenders = files(root)
      .filter((file) => !relative(root, file).startsWith('modules/governance/rules/') && !file.includes('/__tests__/') && !file.endsWith('.spec.ts'))
      .filter((file) => delegate.test(readFileSync(file, 'utf8')))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});

describe('the review actions check the clinical reviewer role themselves (CXI-040, R-34)', () => {
  // A principal that holds the review permission but not the role: no role mapping does today,
  // so only this unit test can prove the service does not rely on the permission alone.
  const withoutRole = (role: StaffRole): StaffPrincipal => ({
    staffId: 'staff-1',
    sessionId: 'session-1',
    email: 'synthetic@staff.test',
    roles: [role],
    permissions: new Set(['GOVERNANCE_RULE_REVIEW', 'GOVERNANCE_RULE_DRAFT', 'GOVERNANCE_RULE_READ']),
  });
  // The service must refuse before it touches the database: both collaborators throw if used.
  const service = new RuleAdminService(
    new Proxy({}, { get: () => { throw new Error('database touched'); } }) as never,
    new Proxy({}, { get: () => { throw new Error('audit touched'); } }) as never,
  );
  const due = '2099-01-01';

  it.each([StaffRole.ADMIN, StaffRole.SECURITY, StaffRole.SUPPORT, StaffRole.MODERATOR, StaffRole.VERIFIER])('refuses approve, request changes and retire for %s even with the permission', (role) => {
    const staff = withoutRole(role);
    for (const call of [
      () => service.approve(staff, 'rule', 'version', { reason: 'synthetic reason', nextReviewDueOn: due }),
      () => service.requestChanges(staff, 'rule', 'version', 'synthetic reason'),
      () => service.retire(staff, 'rule', 'version', 'synthetic reason'),
    ]) {
      try {
        // A service that did not refuse would return a promise; keep it from leaking as an unhandled rejection.
        void Promise.resolve(call()).catch(() => undefined);
        throw new Error('not refused');
      } catch (error) {
        expect(error).toBeInstanceOf(ForbiddenException);
        expect(((error as ForbiddenException).getResponse() as { error: string }).error).toBe('RULE_REVIEW_ROLE_REQUIRED');
      }
    }
  });
});
