import { describe, expect, it } from 'vitest';

import { REDACTED, redact, redactText } from '../redaction.js';

// Synthetic values only. None of these are real credentials or patient data.
const JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyIsInNpZCI6InNlc3MifQ.c2lnbmF0dXJlLXZhbHVl';
const HEALTH_NOTE = 'Severe pelvic pain on day 2, heavy bleeding';

function serialised(value: unknown): string {
  return JSON.stringify(redact(value));
}

describe('redact', () => {
  it('redacts credential keys at any depth and in arrays', () => {
    const input = {
      user: { password: 'hunter2-synthetic', profile: { apiKey: 'k-123456' } },
      sessions: [{ refreshToken: 'r-abcdef' }, { accessToken: JWT }],
      JWT_ACCESS_SECRET: 's3cr3t-synthetic',
      clientSecret: 'cs-0001',
    };

    const output = serialised(input);

    for (const secret of ['hunter2-synthetic', 'k-123456', 'r-abcdef', JWT, 's3cr3t-synthetic', 'cs-0001']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain(REDACTED);
  });

  it('redacts sensitive request headers', () => {
    const headers = {
      authorization: `Bearer ${JWT}`,
      cookie: 'femme_refresh=synthetic-refresh-cookie',
      'set-cookie': ['femme_refresh=another-synthetic'],
      'x-femme-service-token': 'service-token-synthetic',
      'content-type': 'application/json',
    };

    const output = redact(headers) as Record<string, unknown>;

    expect(output.authorization).toBe(REDACTED);
    expect(output.cookie).toBe(REDACTED);
    expect(output['set-cookie']).toBe(REDACTED);
    expect(output['x-femme-service-token']).toBe(REDACTED);
    expect(output['content-type']).toBe('application/json');
  });

  it('redacts health and personal fields including whole nested payloads', () => {
    const input = {
      method: 'POST',
      route: '/health/cycles',
      body: { periodStart: '2026-01-01', cycleNotes: HEALTH_NOTE },
      record: {
        cycleNotes: HEALTH_NOTE,
        notes: HEALTH_NOTE,
        description: HEALTH_NOTE,
        value: '7.2',
        testName: 'TSH',
        originalEvidence: 'TSH 7.2 mIU/L (0.4-4.0) H',
        email: 'patient@example.com',
        dateOfBirth: '1990-01-01',
        reproductiveHistory: { pregnancies: 2 },
      },
    };

    const output = serialised(input);

    for (const sensitive of [HEALTH_NOTE, 'TSH', '7.2', 'patient@example.com', '1990-01-01', '2026-01-01', 'pregnancies']) {
      expect(output).not.toContain(sensitive);
    }
    expect(output).toContain('"method":"POST"');
    expect(output).toContain('"route":"/health/cycles"');
  });

  it('redacts errors: message patterns, stack and metadata properties', () => {
    const error = new Error(
      `Request failed with Bearer ${JWT} for postgresql://femme_app:pw-synthetic@db:5432/femme`,
    ) as Error & { meta: unknown; config: unknown };
    error.meta = { target: ['email'], cycleNotes: HEALTH_NOTE };
    error.config = { headers: { Authorization: 'Bearer abc.def.ghi' } };

    const output = serialised({ err: error });

    expect(output).not.toContain(JWT);
    expect(output).not.toContain('pw-synthetic');
    expect(output).not.toContain(HEALTH_NOTE);
    expect(output).not.toContain('abc.def.ghi');
    expect(output).toContain('"name":"Error"');
    expect(output).toContain('postgresql://femme_app:[REDACTED]@db:5432/femme');
  });

  it('redacts error causes recursively', () => {
    const cause = new Error('password=hunter2-synthetic rejected');
    const error = new Error('outer failure', { cause });

    expect(serialised(error)).not.toContain('hunter2-synthetic');
  });

  it('handles circular references, depth limits and does not mutate input', () => {
    const input: Record<string, unknown> = { level: 0, token: 't-1' };
    input.self = input;
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let index = 0; index < 20; index += 1) {
      deep.child = {};
      deep = deep.child as Record<string, unknown>;
    }

    expect(() => serialised({ input, root })).not.toThrow();
    expect(serialised(input)).toContain('[Circular]');
    expect(serialised(root)).toContain('[Truncated]');
    expect(input.token).toBe('t-1');
  });

  it('replaces binary data and truncates large arrays', () => {
    const output = redact({
      file: Buffer.from('%PDF-synthetic'),
      ids: Array.from({ length: 60 }, (_, index) => index),
    }) as { file: unknown; ids: unknown[] };

    expect(output.file).toBe('[Binary]');
    expect(output.ids).toHaveLength(51);
  });
});

describe('redactText', () => {
  it.each([
    [`Authorization: Bearer ${JWT}`, JWT],
    [`token ${JWT}`, JWT],
    ['password=hunter2-synthetic&x=1', 'hunter2-synthetic'],
    ['api_key: "k-777777"', 'k-777777'],
    ['redis://default:redis-pw-synthetic@localhost:6380', 'redis-pw-synthetic'],
    ['contact jane.doe@example.com now', 'jane.doe@example.com'],
  ])('removes secrets from %s', (text, secret) => {
    expect(redactText(text)).not.toContain(secret);
  });

  it('truncates very long strings', () => {
    expect(redactText('x'.repeat(5_000)).length).toBeLessThan(2_100);
  });
});
