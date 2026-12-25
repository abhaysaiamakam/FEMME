import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { mapGovernanceDatabaseError } from '../governance-errors.js';
import { GOVERNED_LISTS_VERSION, HEALTH_DOMAINS, HEALTH_DOMAIN_KEYS, SPECIALTIES, SPECIALTY_KEYS, isHealthDomain, isSpecialty } from '../governed-lists.js';

describe('governed lists (M3.1, D4 as confirmed by the owner on 2026-12-06)', () => {
  it('holds exactly the confirmed keys, in order', () => {
    expect(HEALTH_DOMAIN_KEYS).toEqual([
      'cycle-and-reproductive-health', 'fertility', 'pregnancy', 'postpartum', 'perimenopause-menopause', 'pcos',
      'thyroid', 'migraine', 'endometriosis', 'adenomyosis', 'pmdd', 'general-womens-health',
    ]);
    expect(SPECIALTY_KEYS).toEqual(['gynaecology', 'obstetrics', 'endocrinology', 'neurology', 'general-practice', 'clinical-pharmacy']);
  });

  it('does not add the two optional domains the owner did not approve', () => {
    for (const key of ['laboratory-results', 'medication-safety']) expect(isHealthDomain(key)).toBe(false);
  });

  it('keeps every key within the database format check', () => {
    for (const key of HEALTH_DOMAIN_KEYS) expect(key).toMatch(/^[a-z][a-z0-9-]{0,47}$/);
    for (const key of SPECIALTY_KEYS) expect(key).toMatch(/^[a-z][a-z0-9-]{0,95}$/);
  });

  it('has the same format checks in the migration as the code assumes', () => {
    const sql = readFileSync(resolve(import.meta.dirname, '../../../../prisma/migrations/20261206110000_governance_registries/migration.sql'), 'utf8');
    expect(sql).toContain(`"healthDomain" ~ '^[a-z][a-z0-9-]{0,47}$'`);
    expect(sql).toContain(`"specialty" ~ '^[a-z][a-z0-9-]{0,95}$'`);
  });

  it('has unique keys, a title for each, and rejects anything else (including prototype names)', () => {
    expect(new Set(HEALTH_DOMAIN_KEYS).size).toBe(HEALTH_DOMAIN_KEYS.length);
    expect(new Set(SPECIALTY_KEYS).size).toBe(SPECIALTY_KEYS.length);
    for (const value of Object.values(HEALTH_DOMAINS)) expect(value.title.length).toBeGreaterThan(0);
    for (const value of Object.values(SPECIALTIES)) expect(value.title.length).toBeGreaterThan(0);
    for (const bad of ['', 'Fertility', 'toString', '__proto__', 'constructor', undefined, 7]) {
      expect(isHealthDomain(bad)).toBe(false);
      expect(isSpecialty(bad)).toBe(false);
    }
  });

  it('pins the lists: changing one needs a reviewed change to this digest and the version', () => {
    const digest = createHash('sha256').update(JSON.stringify({ d: HEALTH_DOMAINS, s: SPECIALTIES })).digest('hex');
    expect(GOVERNED_LISTS_VERSION).toBe('v1');
    expect(digest).toBe(PINNED_DIGEST);
  });
});

describe('governance database error mapping', () => {
  const sql = ['20261206110000_governance_registries', '20261206120000_governance_integrity', '20261206130000_rule_registry']
    .map((name) => readFileSync(resolve(import.meta.dirname, `../../../../prisma/migrations/${name}/migration.sql`), 'utf8'))
    .join('\n');
  const sentences = [...sql.matchAll(/RAISE EXCEPTION '([^']+)'/g)].map((m) => m[1]);

  const mapped = (message: string, code = 'P0001') => {
    try {
      mapGovernanceDatabaseError({ meta: { driverAdapterError: { cause: { originalCode: code, originalMessage: message } } } });
    } catch (error) {
      return error as HttpException;
    }
    throw new Error('not mapped');
  };

  it('maps every sentence the migration raises to a stable 409 code, and echoes none of the text', () => {
    expect(sentences.length).toBeGreaterThanOrEqual(20);
    for (const sentence of sentences) {
      const error = mapped(sentence);
      expect(error.getStatus(), sentence).toBe(409);
      const body = error.getResponse() as { error: string; message: string };
      expect(body.error).toMatch(/^[A-Z_]+$/);
      expect(body.message).not.toContain(sentence);
    }
  });

  it('maps every rule-registry sentence to a RULE_ code, never to a content code', () => {
    const ruleSql = readFileSync(resolve(import.meta.dirname, '../../../../prisma/migrations/20261206130000_rule_registry/migration.sql'), 'utf8');
    const ruleSentences = [...ruleSql.matchAll(/RAISE EXCEPTION '([^']+)'/g)].map((m) => m[1]);
    expect(ruleSentences.length).toBe(11);
    for (const sentence of ruleSentences) {
      const body = mapped(sentence).getResponse() as { error: string };
      expect(body.error, sentence).toMatch(/^(RULE_|EVIDENCE_SOURCE_NOT_ACTIVE)/);
    }
  });

  it('maps unique, foreign-key and named check violations without echoing values', () => {
    expect(mapped('duplicate key value violates unique constraint "ContentItem_key_key"', '23505').getStatus()).toBe(409);
    expect(mapped('insert violates foreign key constraint', '23503').getStatus()).toBe(400);
    const check = mapped('new row for relation "ContentItem" violates check constraint "ContentItem_key_format"', '23514');
    expect(check.getStatus()).toBe(400);
    expect((check.getResponse() as { message: string }).message).toContain('ContentItem_key_format');
  });

  it('rethrows an error it does not recognise', () => {
    expect(() => mapGovernanceDatabaseError(new Error('boom'))).toThrow('boom');
  });
});

const PINNED_DIGEST = '4fa02617a3df337e989f50dcae566eb805dcfd531c181ebf27378eb4ef2f63e3';
