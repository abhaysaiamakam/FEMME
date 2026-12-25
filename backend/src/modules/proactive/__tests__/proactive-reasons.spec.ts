import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REASONS, sentenceFor } from '../copy/reasons.js';
import { lintText } from '../copy/gate.js';

/** M14.4 D29 (PRO-061): every reason the policy can give has a plain sentence, and no sentence names a value. */
const HERE = join(import.meta.dirname, '..');
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (entry.name === '__tests__' ? [] : sources(join(dir, entry.name))) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []));

describe('the sentences for why nothing was said', () => {
  it('has one for every code the policy, the guard, the caps, the threads, the support rule and the engine can give', () => {
    const codes = [
      'MASTER_OFF', 'KIND_OFF', 'OUTSIDE_WINDOW', 'NO_SUPPORT', 'SUPPORT_UNKNOWN', 'FINDING_STALE', 'FINDING_SUPERSEDED', 'FINDING_NO_RESULT', 'RECORD_DELETED', 'RECORD_CHANGED',
      'EXPIRED', 'NOT_YET_VALID', 'LOW_VALUE', 'NOT_SELECTED', 'CAP_DAY', 'CAP_WEEK', 'GAP', 'KIND_PAUSED', 'DUPLICATE', 'THREAD_ACTIVE', 'THREAD_CLOSED', 'FOLLOW_UP_LIMIT',
      'FOLLOW_UP_TOO_SOON', 'SAME_INPUT', 'SUBJECT_NOT_SELF', 'SAFETY_HOLD', 'CRISIS_HOLD', 'SAFETY_HANDOFF', 'CONTEXT_PREGNANCY_ENDED', 'CONTEXT_NOT_TRYING', 'CONTEXT_PERIODS_STOPPED',
      'MODULE_NOT_ENABLED', 'DOMAIN_NOT_AVAILABLE', 'TONE_NOT_ALLOWED', 'PROVIDER_FAILED', 'LOOK_NOW_REQUEST',
    ];
    for (const code of codes) expect(REASONS[code], code).toBeDefined();
    // and the reverse: a sentence for a code nothing gives is dead text
    expect(Object.keys(REASONS).sort()).toEqual([...codes].sort());
  });

  it('is complete against the source: every reason code a policy file can give is in the list above', () => {
    const given = new Set<string>();
    for (const file of sources(join(HERE, 'policy')).filter((name) => !name.endsWith('ranking.ts'))) { // the ranking's own reasons say why something scored, and are only shown on an item
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/(?:hold\([^,]+, \[|reasons\.push\(|out\.push\(|reason: )'([A-Z_]+)'/g)) given.add(match[1] as string);
      for (const match of text.matchAll(/return \{ (?:valid: false, )?(?:allowed: false, )?reason: '([A-Z_]+)'/g)) given.add(match[1] as string);
    }
    expect(given.size).toBeGreaterThan(20);
    for (const code of given) expect(REASONS[code], code).toBeDefined();
  });

  it('says the same thing for a consent of any domain, naming what FEMME was not allowed to look at', () => {
    expect(sentenceFor('NO_CONSENT_FINDINGS')).toBe('You have not allowed FEMME to look at the comparisons FEMME made from your records.');
    expect(sentenceFor('NO_CONSENT_UNHEARD_OF')).toContain('this kind of information');
    expect(sentenceFor('SOMETHING_NEW')).toBe('FEMME held this back.');
  });

  it('passes the copy gate: no diagnosis, advice, cause, urgency or blame', () => {
    for (const [code, sentence] of Object.entries(REASONS)) expect(lintText(sentence, 'en', code), code).toEqual([]);
  });

  it('names no record, value or condition', () => {
    const text = Object.values(REASONS).join(' ');
    expect(text).not.toMatch(/migraine|pcos|thyroid|medicine|diagnos|\d/i);
  });
});
