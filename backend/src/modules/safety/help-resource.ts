/**
 * `help-resource/1` (M10.8, H1 to H11): what a help resource must say to be published under a `safety-help-<region>-…` key,
 * and when it still counts as verified. Verifying a real number is a person's act; this only holds what they recorded.
 */
export const HELP_RESOURCE_FORMAT = 'help-resource/1';
export const HELP_KEY_PREFIX = 'safety-help-';
export const MAX_CHECK_MONTHS = 6;

export interface HelpResource {
  format: typeof HELP_RESOURCE_FORMAT;
  region: string;
  language: string;
  /** The service's name only, without its number, so it can be shown when the number must not be. */
  service: string;
  contact: string;
  hours?: string;
  officialPage: string;
  checkedBy: string;
  checkedOn: string;
  expiresOn: string;
}

const KEYS = ['format', 'region', 'language', 'service', 'contact', 'hours', 'officialPage', 'checkedBy', 'checkedOn', 'expiresOn'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/** The latest day a check made on `checkedOn` may still count: six months on, kept to the end of a shorter month. */
export function latestExpiry(checkedOn: string): string {
  const [year, month, day] = checkedOn.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + MAX_CHECK_MONTHS, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
}

export function parseHelpResource(key: string, body: string, today: string): { ok: true; resource: HelpResource } | { ok: false; problems: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { ok: false, problems: ['not JSON'] };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problems: ['not an object'] };
  const item = value as Record<string, unknown>;
  const problems = Object.keys(item).filter((name) => !KEYS.includes(name)).map((name) => `unknown field ${name}`);
  if (item.format !== HELP_RESOURCE_FORMAT) problems.push('unknown format');
  if (typeof item.region !== 'string' || !/^[a-z]{2}$/.test(item.region)) problems.push('region');
  else if (!key.startsWith(`${HELP_KEY_PREFIX}${item.region}-`)) problems.push('region does not match the key');
  if (!isText(item.language, 16)) problems.push('language');
  if (!isText(item.service, 80)) problems.push('service');
  else if (/\d{3}/.test(item.service.replace(/[\s-]/g, ''))) problems.push('service must not hold a number');
  if (!isText(item.contact, 200)) problems.push('contact');
  if (item.hours !== undefined && !isText(item.hours, 120)) problems.push('hours');
  if (!(typeof item.officialPage === 'string' && item.officialPage.startsWith('https://') && item.officialPage.length <= 500)) problems.push('officialPage must be an https address');
  if (!isText(item.checkedBy, 120)) problems.push('checkedBy');
  if (!isDay(item.checkedOn) || !isDay(item.expiresOn)) problems.push('checkedOn and expiresOn must be calendar days');
  else {
    if (item.checkedOn > today) problems.push('checkedOn is in the future');
    if (item.expiresOn < item.checkedOn) problems.push('expiresOn is before checkedOn');
    if (item.expiresOn > latestExpiry(item.checkedOn)) problems.push('a check lasts at most six months');
  }
  return problems.length ? { ok: false, problems } : { ok: true, resource: item as unknown as HelpResource };
}

/** A resource counts as verified up to and including its expiry day. */
export const isCurrent = (resource: HelpResource, today: string) => today <= resource.expiresOn;
