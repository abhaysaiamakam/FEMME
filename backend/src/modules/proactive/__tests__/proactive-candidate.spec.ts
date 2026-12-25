import { describe, expect, it } from 'vitest';

import { buildCandidate, CandidateError, refKey } from '../candidate.js';
import { candidate, DAY, finding, NOW, record } from './helpers.js';

/** M14.4 D19 (PRO-043, PRO-046, PRO-052): a candidate without support cannot be made. */
const base = { kind: 'NOTICE_CHANGE', subjectKey: 's', supportClass: 'FINDING_RESULT', support: [finding()], validFrom: NOW, validUntil: new Date(NOW.getTime() + DAY), whyCode: 'X', signals: { strength: 50, novelty: 50, actionability: 50, ageDays: 1 }, inputKey: 'k' };
const fails = (over: object, code: string) => expect(() => buildCandidate({ ...base, ...over } as never)).toThrowError(new RegExp(`^${code}:`));

describe('building a candidate', () => {
  it('makes one that rests on a finding', () => {
    const c = buildCandidate(base);
    expect(c).toMatchObject({ kind: 'NOTICE_CHANGE', domain: 'FINDINGS', tone: 'INFORMATIVE', threadKey: 's', estimate: null });
    expect(c.dedupeKey).toBe('NOTICE_CHANGE|s|k');
  });

  it('refuses a candidate with no support at all', () => fails({ support: [] }, 'NO_SUPPORT'));
  it('refuses a reference with no id', () => fails({ support: [{ type: 'FINDING', id: '' }] }, 'BAD_SUPPORT'));
  it('refuses a support class the kind does not allow', () => fails({ supportClass: 'OPEN_RECORD', support: [record()] }, 'SUPPORT_CLASS'));
  it('refuses a finding result with no finding in it', () => fails({ support: [record()] }, 'NO_FINDING'));
  it('refuses an unknown kind', () => fails({ kind: 'SCARE_HER' }, 'UNKNOWN_KIND'));
  it('refuses a window that does not run forward', () => fails({ validUntil: NOW }, 'WINDOW'));
  it('refuses a signal outside 0 to 100', () => { fails({ signals: { ...base.signals, strength: 101 } }, 'SIGNAL_RANGE'); fails({ signals: { ...base.signals, novelty: -1 } }, 'SIGNAL_RANGE'); fails({ signals: { ...base.signals, ageDays: -1 } }, 'SIGNAL_RANGE'); });
  it('refuses a sensitivity the kind may not carry', () => fails({ sensitivity: ['BABY'] }, 'SENSITIVITY'));
  it('refuses an empty subject or input key', () => { fails({ subjectKey: '' }, 'SUBJECT'); fails({ inputKey: '' }, 'INPUT_KEY'); });

  it('makes an estimate say how sure it is, and nothing else may', () => {
    const estimate = { kind: 'UPCOMING_EXPECTED', supportClass: 'PREDICTION_ESTIMATE', support: [{ type: 'PREDICTION', id: 'p' }] };
    fails({ ...estimate }, 'NO_ESTIMATE_BAND');
    expect(buildCandidate({ ...base, ...estimate, estimate: 'LOW' } as never).estimate).toBe('LOW');
    fails({ estimate: 'LOW' }, 'NOT_AN_ESTIMATE');
  });

  it('lets a template be filled only with whole numbers, dates and short codes', () => {
    expect(buildCandidate({ ...base, params: { n: 3, date: '2027-01-02', topic: 'CYCLE' } }).params).toEqual({ n: 3, date: '2027-01-02', topic: 'CYCLE' });
    fails({ params: { note: 'my head hurts' } }, 'PARAM_VALUE');
    fails({ params: { n: 1.5 } }, 'PARAM_VALUE');
    fails({ params: { n: -1 } }, 'PARAM_VALUE');
    fails({ params: { n: Number.NaN } }, 'PARAM_VALUE');
    fails({ params: { topic: 'migraine' } }, 'PARAM_VALUE');
    fails({ params: { date: '1 March 2027' } }, 'PARAM_VALUE');
    fails({ params: { 'bad name': 1 } }, 'PARAM_NAME');
  });

  it('keys a reference by type and id, and the thread by subject unless told otherwise', () => {
    expect(refKey(finding('f9'))).toBe('FINDING:f9');
    expect(candidate({ threadKey: 'T' }).threadKey).toBe('T');
    const c = candidate();
    expect(c.threadKey).toBe(c.subjectKey);
  });

  it('is an error type with a code, so a caller can tell why', () => {
    try { buildCandidate({ ...base, support: [] }); } catch (error) { expect(error).toBeInstanceOf(CandidateError); expect((error as CandidateError).code).toBe('NO_SUPPORT'); return; }
    throw new Error('should have thrown');
  });
});
