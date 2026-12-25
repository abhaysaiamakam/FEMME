import type { Candidate, SupportRef } from './candidate.js';
import type { PolicyConfig } from './policy/config.js';
import { DOMAINS, type DomainKey } from './domain-registry.js';
import { KINDS, type KindKey } from './proactive-kinds.js';
import type { RefState } from './policy/support.js';

/** What a provider may look at for one woman and one pass. Permissions were decided before it is called. */
export interface ProviderContext {
  userId: string;
  now: Date;
  timeZone: string;
  language: string;
  cfg: PolicyConfig;
  /** The kinds she switched on: a provider returns nothing for the rest. */
  kinds: ReadonlySet<KindKey>;
}

/** What a provider says when an item it made is asked about again (D4, D26). */
export type Revalidation = { valid: true } | { valid: false; reason: string };

/**
 * One source of proactive candidates (M14.4 D16, PRO-050): the way FEMME AI contributors work for the assistant. A provider **reads only
 * through services that already guard the records** (never a table of its own: a conformance test reads the source), declares the one
 * domain it reads and the kinds it may emit, and gives back candidates that rest on typed references. A new source (behaviour, wearables,
 * environment) joins by registering a provider on its row of the domain registry, not by changing the engine.
 */
export interface ProactiveProvider {
  readonly id: string;
  readonly domain: DomainKey;
  readonly kinds: readonly KindKey[];
  detect(context: ProviderContext): Promise<Candidate[]>;
  /** Says what is true now about each reference an item of this provider rests on. */
  states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>>;
}

export const PROACTIVE_PROVIDERS = Symbol('PROACTIVE_PROVIDERS');

/**
 * The contract every provider is held to. Returns the problems found, none for a sound provider. A hook domain (behaviour, wearables,
 * environment, dependents, pregnancy tools) may have a provider only once its row names a consent purpose; its kinds must be of the tones its
 * row allows; a domain that may not carry health kinds (behaviour, BEH-034) refuses any health-tagged kind; and a provider emits only kinds of
 * its own domain.
 */
export function validateProvider(provider: Pick<ProactiveProvider, 'id' | 'domain' | 'kinds'>): string[] {
  const problems: string[] = [];
  const domain = DOMAINS[provider.domain];
  if (!domain) return [`${provider.id}: domain ${provider.domain} is not registered`];
  if (provider.kinds.length === 0) problems.push(`${provider.id}: names no kind`);
  if (domain.status === 'HOOK' && domain.consentPurpose === null) problems.push(`${provider.id}: ${provider.domain} has no consent purpose yet, so no provider may be registered`);
  for (const key of provider.kinds) {
    const spec = KINDS[key];
    if (!spec) { problems.push(`${provider.id}: unknown kind ${String(key)}`); continue; }
    if (spec.domain !== provider.domain) problems.push(`${provider.id}: kind ${key} belongs to ${spec.domain}, not ${provider.domain}`);
    if (!domain.tones.includes(spec.tone)) problems.push(`${provider.id}: ${provider.domain} does not allow the tone ${spec.tone} of ${key}`);
    if (spec.healthTagged && !domain.healthKindsAllowed) problems.push(`${provider.id}: ${provider.domain} may not carry the health kind ${key}`);
  }
  return problems;
}

/** Providers must have unique ids and no two may claim the same kind. */
export function validateProviders(providers: ReadonlyArray<Pick<ProactiveProvider, 'id' | 'domain' | 'kinds'>>): string[] {
  const problems = providers.flatMap(validateProvider);
  const ids = new Set<string>();
  const claimed = new Map<string, string>();
  for (const provider of providers) {
    if (ids.has(provider.id)) problems.push(`${provider.id}: registered twice`);
    ids.add(provider.id);
    for (const key of provider.kinds) {
      const other = claimed.get(key);
      if (other && other !== provider.id) problems.push(`${key}: claimed by ${other} and ${provider.id}`);
      claimed.set(key, provider.id);
    }
  }
  return problems;
}
