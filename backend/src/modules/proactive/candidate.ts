import { DOMAINS, type DomainKey } from './domain-registry.js';
import { isKindKey, KINDS, type KindKey, type SensitivityTag, type SupportClass, type ToneClass } from './proactive-kinds.js';

/** One thing a candidate rests on: a reference only, never a value (M14.4 D19, PRO-052). */
export type SupportType = 'FINDING' | 'RECORD' | 'SYMPTOM' | 'CYCLE_RECORD' | 'MEDICATION' | 'STAGE' | 'PREDICTION' | 'DOCUMENT' | 'EVENT' | 'APPOINTMENT' | 'GOAL' | 'PREFERENCE' | 'SCHEDULE' | 'READINESS' | 'BEHAVIOUR_SIGNAL';
export interface SupportRef {
  type: SupportType;
  id: string;
  /** The revision of a record when the candidate was made: a changed revision means the record no longer says what it did. */
  revision?: number;
}

export const refKey = (ref: Pick<SupportRef, 'type' | 'id'>): string => `${ref.type}:${ref.id}`;

/** The only things a template may be filled with: whole numbers, dates, and short codes. No text of hers, no health value. */
export type ParamValue = number | string;
export type Params = Readonly<Record<string, ParamValue>>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_RE = /^[A-Z][A-Z0-9_]{0,31}$/;
const PARAM_NAME_RE = /^[a-z][a-zA-Z]{0,15}$/;

export type EstimateBand = 'LOW' | 'MEDIUM' | 'HIGH';

/** The signals a ranking may use, each a whole number 0 to 100 (D20). */
export interface RankSignals {
  /** How well the support stands: the finding's own data quality and uncertainty (or 60 for a record). */
  strength: number;
  /** How new it is compared with what she was last shown about the same subject. */
  novelty: number;
  /** Whether she can do something useful with it right now. */
  actionability: number;
  /** Days since the support was last updated. */
  ageDays: number;
}

export interface Candidate {
  kind: KindKey;
  domain: DomainKey;
  tone: ToneClass;
  subjectKey: string;
  threadKey: string;
  supportClass: SupportClass;
  support: readonly SupportRef[];
  validFrom: Date;
  validUntil: Date;
  sensitivity: readonly SensitivityTag[];
  whyCode: string;
  params: Params;
  signals: RankSignals;
  dedupeKey: string;
  estimate: EstimateBand | null;
  /** Domains the candidate depends on besides its own (each needs its consent and freshness). */
  needsDomains: readonly DomainKey[];
}

export interface CandidateInput {
  kind: string;
  subjectKey: string;
  threadKey?: string;
  supportClass: string;
  support: readonly SupportRef[];
  validFrom: Date;
  validUntil: Date;
  sensitivity?: readonly SensitivityTag[];
  whyCode: string;
  params?: Params;
  signals: RankSignals;
  /** What makes this input different from the last one about the same subject (for a finding, the start of its input hash). */
  inputKey: string;
  estimate?: EstimateBand | null;
  needsDomains?: readonly DomainKey[];
}

export class CandidateError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

const whole = (value: number, name: string): void => {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new CandidateError('SIGNAL_RANGE', `${name} must be 0 to 100`);
};

/**
 * The one way to make a candidate. **A candidate without support cannot be made** (PRO-043, PRO-046): the list must not be empty, every
 * reference must name something, the support class must be one the kind allows, an estimate must say how sure it is, and what fills the
 * template may only be numbers, dates and short codes.
 */
export function buildCandidate(input: CandidateInput): Candidate {
  if (!isKindKey(input.kind)) throw new CandidateError('UNKNOWN_KIND', input.kind);
  const spec = KINDS[input.kind];
  if (input.support.length === 0) throw new CandidateError('NO_SUPPORT', 'a candidate must rest on at least one reference');
  for (const ref of input.support) if (!ref.id || ref.id.length > 64) throw new CandidateError('BAD_SUPPORT', 'a reference needs an id');
  if (!(spec.supportClasses as readonly string[]).includes(input.supportClass)) throw new CandidateError('SUPPORT_CLASS', `${input.kind} cannot rest on ${input.supportClass}`);
  const supportClass = input.supportClass as SupportClass;
  if (supportClass === 'FINDING_RESULT' && !input.support.some((ref) => ref.type === 'FINDING')) throw new CandidateError('NO_FINDING', 'a finding result needs a finding reference');
  if (spec.estimate && !input.estimate) throw new CandidateError('NO_ESTIMATE_BAND', 'an estimate must say how sure it is');
  if (!spec.estimate && input.estimate) throw new CandidateError('NOT_AN_ESTIMATE', `${input.kind} is not an estimate`);
  if (!(input.validUntil.getTime() > input.validFrom.getTime())) throw new CandidateError('WINDOW', 'validUntil must be after validFrom');
  for (const tag of input.sensitivity ?? []) if (!spec.mayBeSensitive.includes(tag)) throw new CandidateError('SENSITIVITY', `${input.kind} cannot carry ${tag}`);
  whole(input.signals.strength, 'strength');
  whole(input.signals.novelty, 'novelty');
  whole(input.signals.actionability, 'actionability');
  if (!Number.isFinite(input.signals.ageDays) || input.signals.ageDays < 0) throw new CandidateError('SIGNAL_RANGE', 'ageDays');
  for (const [name, value] of Object.entries(input.params ?? {})) {
    if (!PARAM_NAME_RE.test(name)) throw new CandidateError('PARAM_NAME', name);
    const ok = typeof value === 'number' ? Number.isInteger(value) && value >= 0 && value < 100_000 : DATE_RE.test(value) || CODE_RE.test(value);
    if (!ok) throw new CandidateError('PARAM_VALUE', `${name} may only be a whole number, a date or a short code`);
  }
  if (!input.subjectKey || input.subjectKey.length > 120) throw new CandidateError('SUBJECT', 'subjectKey');
  if (!input.inputKey) throw new CandidateError('INPUT_KEY', 'inputKey');
  const dedupeKey = `${input.kind}|${input.subjectKey}|${input.inputKey}`.slice(0, 160);
  return {
    kind: input.kind,
    domain: spec.domain,
    tone: spec.tone,
    subjectKey: input.subjectKey,
    threadKey: (input.threadKey ?? input.subjectKey).slice(0, 120),
    supportClass,
    support: [...input.support],
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    sensitivity: [...new Set(input.sensitivity ?? [])],
    whyCode: input.whyCode,
    params: { ...input.params },
    signals: { ...input.signals },
    dedupeKey,
    estimate: input.estimate ?? null,
    needsDomains: [...new Set(input.needsDomains ?? [])],
  };
}

/** Whether every domain a candidate needs is one the engine knows. */
export const unknownDomains = (candidate: Candidate): string[] => candidate.needsDomains.filter((key) => !(key in DOMAINS));
