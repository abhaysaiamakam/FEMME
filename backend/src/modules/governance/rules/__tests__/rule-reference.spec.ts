import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import {
  MAX_CONSUMER_REF,
  MAX_RULE_VERSION,
  assertConsumerRef,
  assertConsumerType,
  assertRuleKey,
  assertRuleVersion,
} from '../rule-reference.js';
import { RuleRegistryService } from '../rule-registry.service.js';
import { RuleUsageService } from '../rule-usage.service.js';

/**
 * M3.3 corrective stage (acceptance review F1 and F3): a malformed reference is
 * refused before any query, and can never resolve to a different version.
 */
const refused = (call: () => unknown) => {
  try {
    call();
  } catch (error) {
    return error instanceof BadRequestException && (error.getResponse() as { error: string }).error === 'RULE_REFERENCE_INVALID';
  }
  return false;
};

const BAD_VERSIONS: unknown[] = [undefined, null, Number.NaN, Infinity, -Infinity, 0, -1, 1.5, 1.0000001, 2.9, '1', true, [], {}, 2 ** 31, 2 ** 40, 1e21, 10n];
const BAD_KEYS: unknown[] = ['', undefined, null, 5, 'Upper', 'a b', 'x'.repeat(97), "'; DROP TABLE x; --", 'a\n', '1abc', '-abc', 'ключ', '../etc'];
const BAD_REFS: unknown[] = ['', '   ', '\t', undefined, null, 5, 'x'.repeat(201), 'a\u0000b', {}];
const BAD_TYPES: unknown[] = ['', 'OTHER', undefined, null, 'module_declaration', 5];

describe('the reference guards', () => {
  it('accept exactly a whole version from 1 to the database maximum', () => {
    expect(MAX_RULE_VERSION).toBe(2_147_483_647);
    for (const ok of [1, 2, 100, 2_147_483_647]) expect(assertRuleVersion(ok)).toBe(ok);
    for (const bad of BAD_VERSIONS) expect(refused(() => assertRuleVersion(bad)), String(bad)).toBe(true);
  });

  it('accept a well-formed key and refuse every other shape', () => {
    for (const ok of ['a', 'rule-1', 'x'.repeat(96)]) expect(assertRuleKey(ok)).toBe(ok);
    for (const bad of BAD_KEYS) expect(refused(() => assertRuleKey(bad)), String(bad)).toBe(true);
  });

  it('accept a consumer reference of 1 to 200 characters that is not blank, and refuse the rest', () => {
    // The literals pin the width of the database column; they do not follow the constant.
    expect(MAX_CONSUMER_REF).toBe(200);
    for (const ok of ['module:x', 'x'.repeat(200)]) expect(assertConsumerRef(ok)).toBe(ok);
    for (const bad of BAD_REFS) expect(refused(() => assertConsumerRef(bad)), String(bad)).toBe(true);
  });

  it('accept the three consumer types and refuse anything else', () => {
    for (const ok of ['MODULE_DECLARATION', 'CONTENT_VERSION', 'FINDING']) expect(assertConsumerType(ok)).toBe(ok);
    for (const bad of BAD_TYPES) expect(refused(() => assertConsumerType(bad)), String(bad)).toBe(true);
  });
});

describe('RuleRegistryService refuses a malformed reference before any query', () => {
  const make = () => {
    const prisma = { ruleVersion: { findFirst: vi.fn().mockResolvedValue(null) } };
    return { prisma, service: new RuleRegistryService(prisma as never) };
  };

  it('never queries for a bad version, so it cannot answer with another one', async () => {
    const { prisma, service } = make();
    for (const bad of BAD_VERSIONS) {
      await expect(service.get('ok-key', bad as never), String(bad)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.ruleVersion.findFirst).not.toHaveBeenCalled();
  });

  it('never queries for a bad key (get and latestApproved)', async () => {
    const { prisma, service } = make();
    for (const bad of BAD_KEYS) {
      await expect(service.get(bad as never, 1), String(bad)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.latestApproved(bad as never), String(bad)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.ruleVersion.findFirst).not.toHaveBeenCalled();
  });

  it('queries for exactly the version asked for when the reference is valid, and reports a missing one as not found', async () => {
    const { prisma, service } = make();
    await expect(service.get('ok-key', 3)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.ruleVersion.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.ruleVersion.findFirst.mock.calls[0][0].where).toMatchObject({ number: 3, ruleDefinition: { key: 'ok-key' } });
  });
});

describe('RuleUsageService refuses a malformed pin before any query', () => {
  const make = (found: { id: string } | null = { id: 'version-1' }, created = 1) => {
    const prisma = { ruleVersion: { findFirst: vi.fn().mockResolvedValue(found) }, ruleUsage: { createMany: vi.fn().mockResolvedValue({ count: created }) } };
    return { prisma, service: new RuleUsageService(prisma as never) };
  };

  it('refuses a bad type, reference, key or version without touching the database', async () => {
    const { prisma, service } = make();
    for (const type of BAD_TYPES) await expect(service.record(type as never, 'module:x', 'ok-key', 1), String(type)).rejects.toBeInstanceOf(BadRequestException);
    for (const ref of BAD_REFS) await expect(service.record('MODULE_DECLARATION', ref as never, 'ok-key', 1), String(ref)).rejects.toBeInstanceOf(BadRequestException);
    for (const key of BAD_KEYS) await expect(service.record('MODULE_DECLARATION', 'module:x', key as never, 1), String(key)).rejects.toBeInstanceOf(BadRequestException);
    for (const version of BAD_VERSIONS) await expect(service.record('MODULE_DECLARATION', 'module:x', 'ok-key', version as never), String(version)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.ruleVersion.findFirst).not.toHaveBeenCalled();
    expect(prisma.ruleUsage.createMany).not.toHaveBeenCalled();
  });

  it('records a valid pin once, reports a repeat or an unapproved version as false, and accepts a 200-character reference', async () => {
    const recorded = make();
    expect(await recorded.service.record('MODULE_DECLARATION', 'x'.repeat(200), 'ok-key', 1)).toBe(true);
    expect(recorded.prisma.ruleUsage.createMany.mock.calls[0][0].data[0].consumerRef).toHaveLength(200);
    expect(await make({ id: 'v' }, 0).service.record('FINDING', 'finding:1', 'ok-key', 1)).toBe(false);
    const missing = make(null);
    expect(await missing.service.record('CONTENT_VERSION', 'content:1', 'ok-key', 9)).toBe(false);
    expect(missing.prisma.ruleUsage.createMany).not.toHaveBeenCalled();
  });
});
