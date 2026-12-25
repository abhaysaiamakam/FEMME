/**
 * `condition-pack/1` (M10.2): the file a module's governance pack is drafted in, with the GOV-040 sections and the official
 * source of every statement. Only drafts can be written this way: signing a pack is M3.5, so a file that claims to be
 * signed or approved is refused.
 */
export const CONDITION_PACK_FORMAT = 'condition-pack/1';

export interface PackSource {
  title: string;
  publisher: string;
  url?: string;
  accessedOn?: string;
}

export interface PackStatement {
  text: string;
  source: PackSource;
}

export interface ConditionPack {
  format: typeof CONDITION_PACK_FORMAT;
  moduleKey: string;
  version: number;
  status: 'DRAFT';
  signOff: null;
  scope: PackStatement[];
  terminology: PackStatement[];
  trackingCategories: PackStatement[];
  education: PackStatement[];
  calculations: PackStatement[];
  /** Keys of rules in the rule registry; the registry, not this file, says whether they are approved. */
  safetyRules: string[];
}

const STATEMENT_SECTIONS = ['scope', 'terminology', 'trackingCategories', 'education', 'calculations'] as const;
const PACK_KEYS = ['format', 'moduleKey', 'version', 'status', 'signOff', 'safetyRules', ...STATEMENT_SECTIONS];
const KEY = /^[a-z][a-z0-9-]{1,63}$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;
const extraKeys = (value: Record<string, unknown>, allowed: readonly string[]) => Object.keys(value).filter((key) => !allowed.includes(key));

function statementProblems(value: unknown, where: string): string[] {
  if (!isObject(value) || extraKeys(value, ['text', 'source']).length || !isText(value.text) || !isObject(value.source)) return [`${where}: needs text and source only`];
  const source = value.source;
  const problems = extraKeys(source, ['title', 'publisher', 'url', 'accessedOn']).map((key) => `${where}.source: unknown field ${key}`);
  if (!isText(source.title) || !isText(source.publisher)) problems.push(`${where}.source: needs a title and a publisher`);
  if (source.url !== undefined && !(typeof source.url === 'string' && source.url.startsWith('https://'))) problems.push(`${where}.source: url must be https`);
  if (source.accessedOn !== undefined && !(typeof source.accessedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(source.accessedOn))) problems.push(`${where}.source: accessedOn must be YYYY-MM-DD`);
  return problems;
}

export function parseConditionPack(value: unknown): { ok: true; pack: ConditionPack } | { ok: false; problems: string[] } {
  if (!isObject(value)) return { ok: false, problems: ['not an object'] };
  const problems = extraKeys(value, PACK_KEYS).map((key) => `unknown field ${key}`);
  if (value.format !== CONDITION_PACK_FORMAT) problems.push('unknown format');
  if (typeof value.moduleKey !== 'string' || !KEY.test(value.moduleKey)) problems.push('moduleKey is missing or malformed');
  if (!Number.isInteger(value.version) || (value.version as number) < 1) problems.push('version must be a positive integer');
  if (value.status !== 'DRAFT') problems.push('only a DRAFT can be read');
  if (value.signOff !== null) problems.push('signOff must be null: packs are signed in M3.5');
  if (!Array.isArray(value.safetyRules) || !value.safetyRules.every((key) => typeof key === 'string' && KEY.test(key))) problems.push('safetyRules must be a list of rule keys');
  for (const section of STATEMENT_SECTIONS) {
    const list = value[section];
    if (!Array.isArray(list)) problems.push(`${section} must be a list`);
    else list.forEach((item, index) => problems.push(...statementProblems(item, `${section}[${index}]`)));
  }
  return problems.length ? { ok: false, problems } : { ok: true, pack: value as unknown as ConditionPack };
}
